import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';
import { logger } from '../config/logger.js';

export function notFoundHandler(req, res) {
  res.status(404).json({ error: { code: 'not_found', message: 'Route not found' } });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(error, req, res, next) {
  if (res.headersSent) return;

  if (error instanceof ZodError) {
    res.status(400).json({
      error: { code: 'validation_error', message: 'Invalid request', details: error.issues },
    });
    return;
  }

  if (error instanceof AppError) {
    logger.warn({ code: error.code, path: req.path }, error.message);
    res.status(error.status).json({
      error: {
        code: error.code,
        message: error.expose ? error.message : 'Internal error',
        ...(error.details ? { details: error.details } : {}),
      },
    });
    return;
  }

  logger.error({ err: error.message, stack: error.stack, path: req.path }, 'Unhandled error');
  res.status(500).json({ error: { code: 'internal_error', message: 'Internal error' } });
}

export function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}
