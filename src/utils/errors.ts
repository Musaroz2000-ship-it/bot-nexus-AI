export class NexusError extends Error {
  public readonly code: string;
  public readonly userMessage: string;

  constructor(code: string, message: string, userMessage?: string) {
    super(message);
    this.name = 'NexusError';
    this.code = code;
    this.userMessage = userMessage ?? message;
  }
}

export class ConfigurationError extends NexusError {
  constructor(message: string, userMessage?: string) {
    super(
      'CONFIGURATION_ERROR',
      message,
      userMessage ?? 'Модуль не настроен: отсутствуют ключи или сервисы.',
    );
  }
}

export class AccessDeniedError extends NexusError {
  constructor(message: string, userMessage?: string) {
    super('ACCESS_DENIED', message, userMessage ?? 'Доступ запрещён.');
  }
}

export class ValidationError extends NexusError {
  constructor(message: string, userMessage?: string) {
    super('VALIDATION_ERROR', message, userMessage ?? 'Некорректные входные данные.');
  }
}

export class ConfirmationRequiredError extends NexusError {
  constructor(message: string) {
    super('CONFIRMATION_REQUIRED', message, 'Требуется подтверждение опасной операции.');
  }
}

export class UpstreamError extends NexusError {
  constructor(message: string, userMessage?: string) {
    super('UPSTREAM_ERROR', message, userMessage ?? 'Ошибка внешнего сервиса. Попробуйте позже.');
  }
}
