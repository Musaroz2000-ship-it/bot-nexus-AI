import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
const LANGUAGE_MAP = {
    '.js': 'JavaScript',
    '.mjs': 'JavaScript',
    '.cjs': 'JavaScript',
    '.jsx': 'JavaScript',
    '.ts': 'TypeScript',
    '.tsx': 'TypeScript',
    '.py': 'Python',
    '.gd': 'GDScript',
    '.sql': 'SQL',
    '.html': 'HTML',
    '.css': 'CSS',
    '.json': 'JSON',
    '.yml': 'YAML',
    '.yaml': 'YAML',
    '.sh': 'Shell',
    '.md': 'Markdown',
};
const LINE_COMMENT = {
    JavaScript: /^\s*(\/\/|$)/,
    TypeScript: /^\s*(\/\/|$)/,
    Python: /^\s*(#|$)/,
    GDScript: /^\s*(#|$)/,
    Shell: /^\s*(#|$)/,
    SQL: /^\s*(--|$)/,
};
const SKIP_DIRS = new Set([
    'node_modules',
    '.git',
    'dist',
    'build',
    '__pycache__',
    '.venv',
    'venv',
    'coverage',
]);
const MAX_FILES = 5000;
export async function countLines(root) {
    const files = await collectFiles(root, MAX_FILES);
    const perLanguage = new Map();
    let totalFiles = 0;
    let totalLines = 0;
    let totalCode = 0;
    for (const file of files) {
        const ext = path.extname(file).toLowerCase();
        const language = LANGUAGE_MAP[ext];
        if (!language)
            continue;
        let content;
        try {
            const info = await stat(file);
            if (info.size > 1024 * 1024)
                continue;
            content = await readFile(file, 'utf8');
        }
        catch {
            continue;
        }
        const stats = perLanguage.get(language) ?? {
            language,
            files: 0,
            code: 0,
            comments: 0,
            blanks: 0,
            lines: 0,
        };
        stats.files += 1;
        const commentRe = LINE_COMMENT[language];
        for (const rawLine of content.split('\n')) {
            const line = rawLine.trimEnd();
            stats.lines += 1;
            if (line.trim().length === 0) {
                stats.blanks += 1;
            }
            else if (commentRe && commentRe.test(line)) {
                stats.comments += 1;
            }
            else {
                stats.code += 1;
            }
        }
        perLanguage.set(language, stats);
        totalFiles += 1;
        totalLines += stats.lines;
        totalCode += stats.code;
    }
    return {
        root,
        totalFiles,
        totalLines,
        totalCode,
        byLanguage: [...perLanguage.values()].sort((a, b) => b.code - a.code),
    };
}
async function collectFiles(root, maxFiles) {
    const files = [];
    const queue = [root];
    while (queue.length > 0 && files.length < maxFiles) {
        const current = queue.shift();
        let entries;
        try {
            entries = await readdir(current, { withFileTypes: true });
        }
        catch {
            continue;
        }
        for (const entry of entries) {
            if (files.length >= maxFiles)
                break;
            if (entry.name.startsWith('.'))
                continue;
            const full = path.join(current, entry.name);
            if (entry.isDirectory()) {
                if (!SKIP_DIRS.has(entry.name))
                    queue.push(full);
            }
            else if (LANGUAGE_MAP[path.extname(entry.name).toLowerCase()]) {
                files.push(full);
            }
        }
    }
    return files;
}
export function formatLocReport(report) {
    const lines = [
        `Проект: ${report.root}`,
        `Файлов: ${report.totalFiles}, всего строк: ${report.totalLines}, кода: ${report.totalCode}`,
        '',
        'По языкам:',
    ];
    for (const lang of report.byLanguage) {
        lines.push(`  ${lang.language}: ${lang.files} файл(ов), код ${lang.code}, комментарии ${lang.comments}, пустые ${lang.blanks}`);
    }
    return lines.join('\n');
}
//# sourceMappingURL=loc-counter.js.map