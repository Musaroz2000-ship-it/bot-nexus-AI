export class NexusError extends Error {
    code;
    userMessage;
    constructor(code, message, userMessage) {
        super(message);
        this.name = 'NexusError';
        this.code = code;
        this.userMessage = userMessage ?? message;
    }
}
export class ConfigurationError extends NexusError {
    constructor(message, userMessage) {
        super('CONFIGURATION_ERROR', message, userMessage ?? 'Модуль не настроен: отсутствуют ключи или сервисы.');
    }
}
export class AccessDeniedError extends NexusError {
    constructor(message, userMessage) {
        super('ACCESS_DENIED', message, userMessage ?? 'Доступ запрещён.');
    }
}
export class ValidationError extends NexusError {
    constructor(message, userMessage) {
        super('VALIDATION_ERROR', message, userMessage ?? 'Некорректные входные данные.');
    }
}
export class ConfirmationRequiredError extends NexusError {
    constructor(message) {
        super('CONFIRMATION_REQUIRED', message, 'Требуется подтверждение опасной операции.');
    }
}
export class UpstreamError extends NexusError {
    constructor(message, userMessage) {
        super('UPSTREAM_ERROR', message, userMessage ?? 'Ошибка внешнего сервиса. Попробуйте позже.');
    }
}
//# sourceMappingURL=errors.js.map