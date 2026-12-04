import express from 'express';
import { fileURLToPath } from 'node:url';
import { handleError, missingRoute } from './middleware/errors.js';
import { createApiRouter } from './routes/api.js';

const publicDirectory = fileURLToPath(new URL('../public/', import.meta.url));

export function createApp(database, jwtSecret) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use('/api', createApiRouter(database, jwtSecret));
  app.use(express.static(publicDirectory));
  app.use(missingRoute);
  app.use(handleError);
  return app;
}
