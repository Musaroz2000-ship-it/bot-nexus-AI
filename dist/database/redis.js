import { Redis } from 'ioredis';
import { childLogger } from '../utils/logger.js';
const log = childLogger('redis');
let redisInstance = null;
let available = false;
export async function connectRedis(url) {
    if (redisInstance)
        return redisInstance;
    try {
        const instance = new Redis(url, {
            maxRetriesPerRequest: 2,
            retryStrategy: (times) => (times > 3 ? null : Math.min(times * 500, 2000)),
            lazyConnect: true,
            enableOfflineQueue: false,
        });
        instance.on('error', (error) => {
            available = false;
            log.warn({ err: error.message }, 'redis error');
        });
        await instance.connect();
        redisInstance = instance;
        available = true;
        log.info('redis connected');
        return instance;
    }
    catch (error) {
        available = false;
        log.warn({ err: error }, 'redis unavailable, running with in-memory fallback');
        return null;
    }
}
export function getRedis() {
    return available ? redisInstance : null;
}
export async function disconnectRedis() {
    if (redisInstance) {
        await redisInstance.quit().catch(() => redisInstance?.disconnect());
        redisInstance = null;
        available = false;
    }
}
//# sourceMappingURL=redis.js.map