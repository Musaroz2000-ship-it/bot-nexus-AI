import { NexusCore } from './core/nexus-core.js';
import { startBot, stopBot } from './bot/index.js';
import { startApi, stopApi } from './api/server.js';
import { startTaskWorker, stopTaskWorker } from './workers/task-worker.js';
import { isConfigured } from './config/env.js';
import { childLogger } from './utils/logger.js';
const log = childLogger('main');
async function main() {
    const core = new NexusCore();
    await core.start();
    const configured = isConfigured(core.env);
    if (!configured.telegram) {
        log.warn('TELEGRAM_BOT_TOKEN is not set; starting in API/worker-only mode');
    }
    let bot = null;
    let api = null;
    const worker = await startTaskWorker(core);
    if (configured.telegram) {
        bot = await startBot(core);
    }
    api = await startApi(core);
    const shutdown = async (signal) => {
        log.info({ signal }, 'shutting down');
        await stopBot(bot);
        await stopTaskWorker(worker);
        await stopApi(api);
        await core.shutdown();
        process.exit(0);
    };
    process.on('SIGINT', () => void shutdown('SIGINT'));
    process.on('SIGTERM', () => void shutdown('SIGTERM'));
    process.on('unhandledRejection', (reason) => {
        log.error({ err: reason }, 'unhandled rejection');
    });
}
main().catch((error) => {
    log.error({ err: error }, 'fatal startup error');
    process.exit(1);
});
//# sourceMappingURL=index.js.map