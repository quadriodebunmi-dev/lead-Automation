import express from 'express';
import pinoHttp from 'pino-http';
import { logger } from './config/logger.js';
import { securityHeaders, requestId } from './middleware/security.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { healthRouter } from './routes/health.js';
import { apiRouter } from './routes/api.js';
import { telegramRouter } from './routes/telegram.js';

export function createApp({ bot = null, enableApi = true, checkReadiness } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(securityHeaders());
  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === '/health' },
      customProps: (req) => ({ requestId: req.id }),
      redact: ['req.headers.authorization', 'req.headers.cookie'],
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.use(healthRouter(checkReadiness ? { checkReadiness } : {}));
  if (enableApi) app.use('/api/v1', apiRouter());
  if (bot) app.use(telegramRouter(bot));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
