import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { headers, sameOrigin } from './middleware/security.js';
import { loadUser } from './middleware/auth.js';
import { publicRoutes } from './routes/public.js';
import { staffRoutes } from './routes/staff.js';
import { organizerRoutes } from './routes/organizer.js';
import { errorPage } from './views/layout.js';
import { NotFoundError } from './lib/errors.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fromModules = (file) => path.join(root, 'node_modules', file);

export function createApp(db) {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.use(headers);

  app.use(express.static(path.join(root, 'public')));
  app.get('/vendor/jsQR.js', (req, res) => res.sendFile(fromModules('jsqr/dist/jsQR.js')));
  app.use('/fonts', express.static(fromModules('@fontsource/atkinson-hyperlegible-next/files'), { maxAge: '30d' }));

  app.get('/health', async (req, res) => {
    await db.query('SELECT 1');
    res.json({ ok: true });
  });

  app.use(express.urlencoded({ extended: false, limit: '20kb' }));
  app.use(express.json({ limit: '20kb' }));
  app.use((req, res, next) => {
    req.body ??= {};
    next();
  });
  app.use(sameOrigin);
  app.use(loadUser(db));

  app.use(publicRoutes(db));
  app.use(staffRoutes(db));
  app.use(organizerRoutes(db));

  app.use(() => {
    throw new NotFoundError();
  });

  // Express 5 forwards rejected promises here, so routes need no try/catch for
  // unexpected failures.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status ?? err.statusCode ?? 500;
    if (status >= 500) console.error(err);
    const message = status >= 500 ? 'Something went wrong on our side. Please try again.' : err.message;
    if (req.accepts(['html', 'json']) === 'json') return res.status(status).json({ error: message });
    res.status(status).send(errorPage({ status, message, user: req.user }));
  });

  return app;
}
