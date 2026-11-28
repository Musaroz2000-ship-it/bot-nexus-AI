import { sanitizeUntrusted } from '../security/prompt-injection.js';
const SYSTEM_PROMPT = `You are NEXUS AI — a helpful assistant inside a Telegram platform with modules:
CYBER (security), AGENT (autonomous tasks), DEV (software development), MEMORY (long-term memory).
Answer in the user's language. Be concise and factual.`;
export class ChatService {
    core;
    constructor(core) {
        this.core = core;
    }
    async reply(userId, message, history = []) {
        const { client, model } = await this.core.aiForUser(userId, 'chat');
        const messages = [
            { role: 'system', content: SYSTEM_PROMPT },
            ...history.slice(-8),
            { role: 'user', content: message },
        ];
        const response = await client.chat({
            model,
            messages,
            userId,
            module: 'chat',
            maxTokens: 2048,
        });
        return response.content;
    }
    async summarizeForMemory(message) {
        return sanitizeUntrusted(message).length > 0 && /запомни|remember/i.test(message);
    }
}
//# sourceMappingURL=chat-service.js.map