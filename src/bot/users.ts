import type { PrismaClient, User } from '../../generated/prisma/index.js';

export async function ensureUser(
  prisma: PrismaClient,
  from: { id: number; username?: string; first_name?: string; language_code?: string },
): Promise<User> {
  const telegramId = String(from.id);
  const user = await prisma.user.upsert({
    where: { telegramId },
    create: {
      telegramId,
      username: from.username ?? null,
      firstName: from.first_name ?? null,
      languageCode: from.language_code ?? null,
      settings: { create: {} },
    },
    update: {
      username: from.username ?? null,
      firstName: from.first_name ?? null,
    },
    include: { settings: true },
  });
  return user;
}
