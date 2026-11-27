// Entry point on Vercel. Local and single-server hosting use src/server.js.
import express from 'express';
import { bootstrap } from './src/bootstrap.js';
import { createApp } from './src/create-app.js';
import { config } from './src/config.js';

const { db, keepDemoCurrent } = await bootstrap();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);
app.use(async (req, res, next) => {
  await keepDemoCurrent();
  next();
});
app.use(createApp(db));

export default app;
