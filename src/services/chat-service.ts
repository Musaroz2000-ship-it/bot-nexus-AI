import type { NexusCore } from '../core/nexus-core.js';
import type { ChatMessage } from '../ai/openrouter-client.js';
import { sanitizeUntrusted } from '../security/prompt-injection.js';

const SYSTEM_PROMPT = `You are NEXUS AI — a helpful assistant inside a Telegram platform with modules:
CYBER (security), AGENT (autonomous tasks), DEV (software development), MEMORY (long-term memory).
Answer in the user's language. Be concise and factual.`;

export class ChatService {
  constructor(private readonly core: NexusCore) {}

  public async reply(
    userId: bigint,
    message: string,
    history: ChatMessage[] = [],
  ): Promise<string> {
    const settings = await this.core.prisma.userSettings.findUnique({ where: { userId } });
    const model = settings?.chatModel ?? this.core.env.OPENROUTER_CHAT_MODEL;

    const messages: ChatMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...history.slice(-8),
      { role: 'user', content: message },
    ];

    const response = await this.core.ai.chat({
      model,
      messages,
      userId,
      module: 'chat',
      maxTokens: 2048,
    });
    return response.content;
  }

  public async summarizeForMemory(message: string): Promise<boolean> {
    return sanitizeUntrusted(message).length > 0 && /запомни|remember/i.test(message);
  }
}
