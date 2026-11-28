import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
const RULES = [
    {
        id: 'hardcoded-secret',
        pattern: /(?:api[_-]?key|secret|password|token|passwd)\s*[:=]\s*["'][A-Za-z0-9_\-./+]{12,}["']/i,
        severity: 'critical',
        recommendation: 'Вынесите секрет в переменные окружения (.env) и замените в коде на process.env.*.',
    },
    {
        id: 'aws-key',
        pattern: /AKIA[0-9A-Z]{16}/,
        severity: 'critical',
        recommendation: 'Найден AWS Access Key — отзовите ключ и используйте роли/секрет-хранилище.',
    },
    {
        id: 'private-key',
        pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
        severity: 'critical',
        recommendation: 'Приватный ключ в репозитории — срочно перевыпустите и удалите из истории git.',
    },
    {
        id: 'sql-concat',
        pattern: /(?:SELECT|INSERT|UPDATE|DELETE)\s.+\+\s*(?:req|params|query|body|user)/i,
        severity: 'high',
        recommendation: 'Используйте параметризованные запросы / ORM вместо конкатенации SQL.',
    },
    {
        id: 'eval-usage',
        pattern: /\beval\s*\(|new\s+Function\s*\(/,
        severity: 'high',
        recommendation: 'Избегайте eval/new Function — используйте безопасный парсинг (JSON.parse и т.п.).',
    },
    {
        id: 'shell-exec',
        pattern: /child_process|\bexec\s*\(|execSync\s*\(|\bos\.system\b|subprocess\.(?:call|run|Popen)/,
        severity: 'medium',
        recommendation: 'Проверьте, что исполняемые команды не формируются из пользовательского ввода.',
    },
    {
        id: 'dangerous-html',
        pattern: /innerHTML\s*=/,
        severity: 'medium',
        recommendation: 'Используйте textContent или санитайзер, чтобы избежать XSS.',
    },
    {
        id: 'weak-crypto',
        pattern: /\b(?:md5|sha1)\b|createHash\(["'](md5|sha1)["']\)/i,
        severity: 'medium',
        recommendation: 'Используйте SHA-256+ или bcrypt/argon2 для паролей.',
    },
    {
        id: 'tls-disabled',
        pattern: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/,
        severity: 'high',
        recommendation: 'Не отключайте проверку TLS-сертификатов.',
    },
    {
        id: 'cors-wildcard',
        pattern: /(?:Access-Control-Allow-Origin|cors)\s*[:(=]\s*["']\*["']/,
        severity: 'medium',
        recommendation: 'Ограничьте CORS конкретными origin вместо *.',
    },
    {
        id: 'debug-enabled',
        pattern: /DEBUG\s*[:=]\s*["']\*["']|app\.run\(.*debug\s*=\s*True/,
        severity: 'low',
        recommendation: 'Не включайте debug-режим в production.',
    },
];
const SKIP_DIRS = new Set([
    'node_modules',
    '.git',
    'dist',
    'build',
    '__pycache__',
    '.venv',
    'venv',
]);
const TEXT_EXTENSIONS = new Set([
    '.js',
    '.mjs',
    '.cjs',
    '.ts',
    '.tsx',
    '.jsx',
    '.py',
    '.gd',
    '.sql',
    '.html',
    '.css',
    '.json',
    '.yml',
    '.yaml',
    '.env',
    '.sh',
    '.php',
    '.rb',
    '.go',
    '.rs',
    '.java',
]);
const MAX_FILE_SIZE = 512 * 1024;
const MAX_FILES = 2000;
export async function scanCode(root, options) {
    const maxFiles = options?.maxFiles ?? MAX_FILES;
    const files = await collectFiles(root, maxFiles);
    const findings = [];
    for (const file of files) {
        try {
            const info = await stat(file);
            if (info.size > MAX_FILE_SIZE)
                continue;
            const content = await readFile(file, 'utf8');
            const relative = path.relative(root, file);
            for (const rule of RULES) {
                const lines = content.split('\n');
                for (let i = 0; i < lines.length; i += 1) {
                    const line = lines[i] ?? '';
                    if (rule.pattern.test(line)) {
                        findings.push({
                            rule: rule.id,
                            severity: rule.severity,
                            file: relative,
                            line: i + 1,
                            excerpt: line.trim().slice(0, 160),
                            recommendation: rule.recommendation,
                        });
                    }
                }
            }
        }
        catch {
            continue;
        }
    }
    const summary = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const finding of findings) {
        summary[finding.severity] = (summary[finding.severity] ?? 0) + 1;
    }
    return { root, filesScanned: files.length, findings, summary };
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
            if (entry.name.startsWith('.') && entry.name !== '.env.example')
                continue;
            const full = path.join(current, entry.name);
            if (entry.isDirectory()) {
                if (!SKIP_DIRS.has(entry.name))
                    queue.push(full);
                continue;
            }
            const ext = path.extname(entry.name).toLowerCase();
            if (TEXT_EXTENSIONS.has(ext) || entry.name === '.env') {
                files.push(full);
            }
        }
    }
    return files;
}
export function formatFindings(findings, limit = 15) {
    if (findings.length === 0)
        return 'Проблем не найдено.';
    const ordered = [...findings].sort((a, b) => severityWeight(b.severity) - severityWeight(a.severity));
    return ordered
        .slice(0, limit)
        .map((f) => `• [${f.severity.toUpperCase()}] ${f.file}:${f.line} — ${f.rule}\n  ${f.excerpt}\n  → ${f.recommendation}`)
        .join('\n');
}
function severityWeight(severity) {
    switch (severity) {
        case 'critical':
            return 4;
        case 'high':
            return 3;
        case 'medium':
            return 2;
        default:
            return 1;
    }
}
//# sourceMappingURL=code-scanner.js.map