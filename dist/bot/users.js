export async function ensureUser(prisma, from) {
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
//# sourceMappingURL=users.js.map