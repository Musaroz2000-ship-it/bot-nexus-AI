import { ValidationError } from '../../utils/errors.js';
import { sandboxUnavailableError } from './sandbox.js';
import { DevService, SUPPORTED_LANGUAGES, sanitizeFileName, } from './dev-service.js';
import { createProject, resolveProjectPath, userProjectDir, projectsRoot, } from './project-manager.js';
import { countLines, formatLocReport } from './loc-counter.js';
import { readProjectFiles, listProjectTree } from './project-files.js';
import { runInSandbox, assertDockerAvailable } from './sandbox.js';
import { gitAddCommit, gitInit, gitLog, gitStatus } from './git-tools.js';
import { zipDirectory } from './zip-tools.js';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { childLogger } from '../../utils/logger.js';
const log = childLogger('dev');
export class DevModule {
    core;
    name = 'dev';
    description = 'AI developer: code generation, project scaffolding, analysis, refactoring, docs, git, zip, sandboxed execution';
    dangerousOperations = ['git commit', 'run user code in sandbox'];
    service = null;
    constructor(core) {
        this.core = core;
    }
    getService() {
        if (!this.service)
            this.service = new DevService(this.core);
        return this.service;
    }
    async handleTask(ctx) {
        const payload = ctx.payload;
        const service = this.getService();
        switch (payload.action) {
            case 'generate': {
                if (!payload.task)
                    throw new ValidationError('task is required');
                await ctx.reportProgress(20, 'dev: generating');
                const generated = await service.generateCode({
                    userId: ctx.userId,
                    task: payload.task,
                    language: this.toLanguage(payload.language),
                });
                await ctx.reportProgress(90, 'dev: done');
                return {
                    summary: `${generated.explanation}\n\nФайлы:\n` +
                        generated.files
                            .map((f) => `• ${f.name} (${f.content.split('\n').length} строк)`)
                            .join('\n'),
                    data: { files: generated.files },
                    artifacts: generated.files.map((f) => ({
                        kind: 'text',
                        name: f.name,
                        content: f.content,
                    })),
                };
            }
            case 'create_project': {
                if (!payload.projectName)
                    throw new ValidationError('projectName is required');
                const language = this.toLanguage(payload.language);
                await ctx.reportProgress(20, 'dev: scaffolding');
                const project = await createProject(ctx.userId, payload.projectName, language, payload.files ?? []);
                if (payload.task && this.core.ai.configured) {
                    await ctx.reportProgress(50, 'dev: generating code');
                    const generated = await service.generateCode({
                        userId: ctx.userId,
                        task: payload.task,
                        language,
                    });
                    for (const file of generated.files) {
                        const target = path.join(project.root, sanitizeFileName(file.name));
                        await mkdir(path.dirname(target), { recursive: true });
                        await writeFile(target, file.content, 'utf8');
                    }
                }
                await gitInit(project.root).catch(() => undefined);
                await this.core.audit.record({
                    userId: ctx.userId,
                    action: 'dev.create_project',
                    target: project.name,
                });
                return {
                    summary: `Проект «${project.name}» (${language}) создан:\n${(await listProjectTree(project.root, 2)).join('\n')}`,
                    data: { root: project.root },
                };
            }
            case 'analyze': {
                const root = await this.projectRoot(ctx, payload);
                const tree = await listProjectTree(root, 3);
                const loc = await countLines(root);
                return { summary: [formatLocReport(loc), '', 'Структура:', ...tree].join('\n') };
            }
            case 'loc': {
                const root = await this.projectRoot(ctx, payload);
                const loc = await countLines(root);
                return { summary: formatLocReport(loc), data: { totalCode: loc.totalCode } };
            }
            case 'review':
            case 'refactor': {
                const root = await this.projectRoot(ctx, payload);
                const files = await readProjectFiles(root);
                if (files.length === 0)
                    throw new ValidationError('Проект пуст — нечего анализировать.');
                await ctx.reportProgress(40, 'dev: analyzing with AI');
                const review = await service.reviewCode(ctx.userId, files, payload.action === 'refactor'
                    ? 'Suggest concrete refactoring steps'
                    : (payload.task ?? 'Find bugs and security issues'));
                return {
                    summary: [review.summary, '', ...review.issues.map((i) => `• ${i}`)].join('\n'),
                    data: { issues: review.issues },
                };
            }
            case 'docs': {
                const root = await this.projectRoot(ctx, payload);
                const files = await readProjectFiles(root);
                const projectName = payload.projectName ?? path.basename(root);
                const readme = await service.generateDocumentation(ctx.userId, files, projectName);
                const target = path.join(root, 'README.md');
                await writeFile(target, readme, 'utf8');
                return {
                    summary: `README.md сгенерирован (${readme.split('\n').length} строк).`,
                    artifacts: [{ kind: 'text', name: 'README.md', content: readme }],
                };
            }
            case 'git_commit': {
                if (!ctx.confirmed) {
                    throw new ValidationError('git commit requires confirmation', 'Коммит в git требует подтверждения операции.');
                }
                const root = await this.projectRoot(ctx, payload);
                const message = payload.commitMessage ?? 'update: nexus dev changes';
                const commitResult = await gitAddCommit(root, message);
                const status = await gitStatus(root);
                const history = await gitLog(root, 5);
                return {
                    summary: [commitResult, `Ветка: ${status.branch}`, '', 'История:', history].join('\n'),
                };
            }
            case 'zip': {
                const root = await this.projectRoot(ctx, payload);
                const name = payload.projectName ?? path.basename(root);
                await mkdir(projectsRoot(ctx.userId), { recursive: true });
                const outputFile = path.join(projectsRoot(ctx.userId), `${name}.zip`);
                const bytes = await zipDirectory(root, outputFile);
                return {
                    summary: `Архив готов: ${path.basename(outputFile)} (${Math.round(bytes / 1024)} КБ).`,
                    data: { zipPath: outputFile, bytes },
                };
            }
            case 'run_tests': {
                if (!ctx.confirmed) {
                    throw new ValidationError('running code requires confirmation', 'Запуск кода требует подтверждения (изолированная песочница).');
                }
                if (!(await assertDockerAvailable()))
                    throw sandboxUnavailableError();
                const sandboxLanguage = this.toSandboxLanguage(payload.language);
                const code = payload.code ?? '';
                if (!code)
                    throw new ValidationError('code is required for run_tests');
                await ctx.reportProgress(30, 'dev: sandbox run');
                const result = await runInSandbox({ language: sandboxLanguage, code });
                return {
                    summary: [
                        `Код выполнен в изолированном контейнере (${result.timedOut ? 'таймаут' : `код выхода ${result.exitCode ?? '?'}`}):`,
                        '',
                        result.stdout.slice(0, 2000),
                        result.stderr ? `STDERR:\n${result.stderr.slice(0, 1000)}` : '',
                    ].join('\n'),
                    data: { exitCode: result.exitCode, timedOut: result.timedOut },
                };
            }
            default:
                throw new ValidationError(`Unknown dev action: ${String(payload.action)}`);
        }
    }
    async projectRoot(ctx, payload) {
        if (payload.projectName) {
            return resolveProjectPath(ctx.userId, payload.projectName);
        }
        return userProjectDir(ctx.userId, 'default');
    }
    toSandboxLanguage(value) {
        const normalized = (value ?? 'typescript').toLowerCase();
        if (normalized === 'javascript' || normalized === 'typescript' || normalized === 'python') {
            return normalized;
        }
        throw new ValidationError(`Sandbox does not support language: ${normalized}`, 'Песочница поддерживает JavaScript, TypeScript и Python.');
    }
    toLanguage(value) {
        if (!value)
            return 'typescript';
        const normalized = value.toLowerCase();
        if (SUPPORTED_LANGUAGES.includes(normalized)) {
            return normalized;
        }
        log.warn({ value }, 'unsupported language requested, falling back to typescript');
        return 'typescript';
    }
}
//# sourceMappingURL=index.js.map