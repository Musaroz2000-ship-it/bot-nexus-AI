import { ValidationError } from '../../utils/errors.js';
import { CyberService } from './cyber-service.js';
import { checkTargetPolicy, normalizeTarget } from './target-policy.js';
import { scanCode, formatFindings } from './code-scanner.js';
import { cyberAllowedTargets } from '../../config/env.js';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
export class CyberModule {
    core;
    name = 'cyber';
    description = 'Cybersecurity: DNS/TLS/HTTP analysis, static code scanning, vulnerability recommendations';
    dangerousOperations = ['active network scan of unconfirmed target'];
    service = null;
    constructor(core) {
        this.core = core;
    }
    getService() {
        if (!this.service)
            this.service = new CyberService(this.core);
        return this.service;
    }
    async handleTask(ctx) {
        const payload = ctx.payload;
        await ctx.reportProgress(10, 'cyber: start');
        if (payload.action === 'code_scan') {
            return this.handleCodeScan(ctx, payload);
        }
        if (!payload.target)
            throw new ValidationError('target is required for scan');
        const target = normalizeTarget(payload.target);
        const active = payload.active ?? false;
        checkTargetPolicy({
            target,
            allowedTargets: cyberAllowedTargets(this.core.env),
            confirmed: ctx.confirmed,
            active,
        });
        await this.core.audit.record({
            userId: ctx.userId,
            action: active ? 'cyber.active_scan' : 'cyber.passive_scan',
            target,
            severity: 'info',
        });
        await ctx.reportProgress(30, 'cyber: scanning');
        const report = await this.getService().scanTarget({ target, confirmed: ctx.confirmed, active });
        await ctx.reportProgress(90, 'cyber: formatting');
        const text = [
            `🛡 NEXUS CYBER отчёт по ${report.target} (риск: ${report.riskLevel})`,
            '',
            ...report.sections.map((s) => `── ${s.title} ──\n${s.content}`),
            '',
            'Рекомендации:',
            ...report.recommendations.map((r) => `• ${r}`),
        ].join('\n');
        return { summary: text.slice(0, 3500) };
    }
    async handleCodeScan(ctx, payload) {
        let root = payload.projectPath ?? '';
        if (payload.code && !root) {
            root = await mkdtemp(path.join('/tmp', 'nexus-codescan-'));
            const file = path.join(root, 'input.txt');
            await writeFile(file, payload.code, 'utf8');
        }
        if (!root)
            throw new ValidationError('projectPath or code is required for code_scan');
        await mkdir(root, { recursive: true });
        const result = await scanCode(root);
        return {
            summary: [
                `Просканировано файлов: ${result.filesScanned}`,
                `Критично: ${result.summary['critical'] ?? 0}, Высокий: ${result.summary['high'] ?? 0}, Средний: ${result.summary['medium'] ?? 0}, Низкий: ${result.summary['low'] ?? 0}`,
                '',
                formatFindings(result.findings),
            ].join('\n'),
            data: { summary: result.summary, filesScanned: result.filesScanned },
        };
    }
}
//# sourceMappingURL=index.js.map