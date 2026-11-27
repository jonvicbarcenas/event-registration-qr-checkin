import { randomBytes } from 'node:crypto';

const env = process.env;
const production = env.NODE_ENV === 'production';
const port = Number(env.PORT) || 3000;

function required(name, devFallback) {
  if (env[name]) return env[name];
  if (production) throw new Error(`Missing required environment variable ${name}`);
  return devFallback;
}

export const config = Object.freeze({
  production,
  port,
  baseUrl: (env.BASE_URL || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : `http://localhost:${port}`)).replace(/\/$/, ''),
  // Empty means "use the embedded Postgres (PGlite)".
  databaseUrl: env.DATABASE_URL || '',
  dataDir: env.DATA_DIR || '.data/pg',
  // Signs ticket links. A random development value means links expire on restart.
  appSecret: required('APP_SECRET', randomBytes(32).toString('hex')),
  trustProxy: Number(env.TRUST_PROXY) || 0,
  demoMode: env.DEMO_MODE !== 'false',
  rateLimits: env.RATE_LIMITS !== 'off',
  seed: {
    organizerPassword: env.SEED_ORGANIZER_PASSWORD || 'organizer-demo-2026',
    doorPassword: env.SEED_DOOR_PASSWORD || 'door-demo-2026',
  },
  mail: {
    from: env.MAIL_FROM || 'Event Check-in <tickets@example.com>',
    smtpUrl: env.SMTP_URL || '',
    mailtrapToken: env.MAILTRAP_API_TOKEN || '',
    mailtrapInboxId: env.MAILTRAP_INBOX_ID || '',
    outboxDir: env.MAIL_OUTBOX_DIR || '.data/outbox',
  },
});
