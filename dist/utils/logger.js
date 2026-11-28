import pino from 'pino';
import { loadEnv } from '../config/env.js';
const env = loadEnv();
export const logger = pino({
    level: env.LOG_LEVEL,
    redact: {
        paths: [
            'OPENROUTER_API_KEY',
            'TELEGRAM_BOT_TOKEN',
            'GITHUB_TOKEN',
            'apiKey',
            'token',
            'password',
            'authorization',
            'req.headers.authorization',
        ],
        censor: '[REDACTED]',
    },
});
export function childLogger(scope) {
    return logger.child({ scope });
}
//# sourceMappingURL=logger.js.map