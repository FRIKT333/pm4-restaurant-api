import express from 'express';
import { handleError, missingRoute } from './middleware/errors.js';
import { createApiRouter } from './routes/api.js';

export function createApp(database, jwtSecret) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use('/api', createApiRouter(database, jwtSecret));
  app.use(missingRoute);
  app.use(handleError);
  return app;
}
