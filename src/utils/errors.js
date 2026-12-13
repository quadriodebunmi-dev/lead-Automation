export class AppError extends Error {
  constructor(message, { status = 500, code = 'internal_error', details } = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.expose = status < 500;
  }
}

export class ValidationError extends AppError {
  constructor(message, details) {
    super(message, { status: 400, code: 'validation_error', details });
    this.name = 'ValidationError';
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Not authorized') {
    super(message, { status: 403, code: 'unauthorized' });
    this.name = 'UnauthorizedError';
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found') {
    super(message, { status: 404, code: 'not_found' });
    this.name = 'NotFoundError';
  }
}

export class ProviderError extends AppError {
  constructor(message, { code = 'provider_error', status = 502, details } = {}) {
    super(message, { status, code, details });
    this.name = 'ProviderError';
    this.retryable = status === 429 || status >= 500;
  }
}

export class ConfigMissingError extends AppError {
  constructor(message) {
    super(message, { status: 503, code: 'provider_not_configured' });
    this.name = 'ConfigMissingError';
  }
}
