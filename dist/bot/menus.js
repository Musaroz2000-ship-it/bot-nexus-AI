import { InlineKeyboard } from 'grammy';
export function mainMenu() {
    return new InlineKeyboard()
        .text('💬 AI Chat', 'menu:chat')
        .text('🤖 AI Agent', 'menu:agent')
        .row()
        .text('🛡 Cyber Lab', 'menu:cyber')
        .text('👨‍💻 Developer', 'menu:dev')
        .row()
        .text('🧠 Memory', 'menu:memory')
        .text('📁 Projects', 'menu:projects')
        .row()
        .text('🌐 Web Search', 'menu:search')
        .text('⚙️ Settings', 'menu:settings')
        .row()
        .text('📊 Status', 'menu:status');
}
export function chatMenu() {
    return new InlineKeyboard()
        .text('🧹 Очистить контекст', 'chat:clear')
        .row()
        .text('⬅️ Главное меню', 'menu:main');
}
export function agentMenu() {
    return new InlineKeyboard()
        .text('▶️ Новая задача', 'agent:new')
        .text('📋 Активные', 'agent:list')
        .row()
        .text('🔄 Возобновить', 'agent:resume')
        .row()
        .text('⬅️ Главное меню', 'menu:main');
}
export function cyberMenu() {
    return new InlineKeyboard()
        .text('🔎 Сканировать цель', 'cyber:scan')
        .text('🧪 Скан кода', 'cyber:code')
        .row()
        .text('⬅️ Главное меню', 'menu:main');
}
export function devMenu() {
    return new InlineKeyboard()
        .text('✨ Сгенерировать код', 'dev:generate')
        .text('🏗 Создать проект', 'dev:create')
        .row()
        .text('📊 Строки кода (LOC)', 'dev:loc')
        .text('🔍 Ревью кода', 'dev:review')
        .row()
        .text('📚 Документация', 'dev:docs')
        .text('🗜 ZIP проекта', 'dev:zip')
        .row()
        .text('⬅️ Главное меню', 'menu:main');
}
export function memoryMenu() {
    return new InlineKeyboard()
        .text('➕ Сохранить заметку', 'memory:save')
        .text('🔎 Найти в памяти', 'memory:search')
        .row()
        .text('📋 Список памяти', 'memory:list')
        .row()
        .text('⬅️ Главное меню', 'menu:main');
}
export function projectsMenu() {
    return new InlineKeyboard()
        .text('🏗 Новый проект', 'dev:create')
        .text('📂 Анализ проекта', 'dev:analyze')
        .row()
        .text('✅ Коммит (git)', 'dev:commit')
        .row()
        .text('⬅️ Главное меню', 'menu:main');
}
export function settingsMenu() {
    return new InlineKeyboard()
        .text('🧠 Модель чата', 'settings:model:chat')
        .text('🤖 Модель агента', 'settings:model:agent')
        .row()
        .text('👨‍💻 Модель DEV', 'settings:model:dev')
        .row()
        .text('🔑 Мой API-ключ', 'settings:key')
        .text('💳 Подписка', 'settings:sub')
        .row()
        .text('📈 Расходы за месяц', 'settings:usage')
        .row()
        .text('⬅️ Главное меню', 'menu:main');
}
export function apiKeyMenu(hasKey) {
    const keyboard = new InlineKeyboard();
    if (hasKey) {
        keyboard.text('🗑 Удалить ключ', 'settings:key_del').row();
    }
    else {
        keyboard.text('➕ Добавить ключ', 'settings:key_add').row();
    }
    keyboard.text('⬅️ Настройки', 'menu:settings');
    return keyboard;
}
export function confirmKeyboard(taskId, kind) {
    return new InlineKeyboard()
        .text('✅ Подтверждаю', `confirm:${taskId}`)
        .text('❌ Отмена', `cancel:${taskId}`)
        .row()
        .text(`ℹ️ ${kind}`, 'noop');
}
export function modelListKeyboard(models, kind) {
    const keyboard = new InlineKeyboard();
    for (const model of models) {
        keyboard.text(model.label, `setmodel:${kind}:${model.id}`).row();
    }
    keyboard.text('⬅️ Настройки', 'menu:settings');
    return keyboard;
}
//# sourceMappingURL=menus.js.map