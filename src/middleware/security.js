import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';
import { AppError } from '../lib/errors.js';

export const headers = helmet({
  contentSecurityPolicy: {
    directives: {
      // Forcing HTTPS would break testing over plain http on a local network.
      upgradeInsecureRequests: config.baseUrl.startsWith('https:') ? [] : null,
    },
  },
  strictTransportSecurity: config.baseUrl.startsWith('https:'),
  // Ticket URLs carry a signature, so never send them on as a referrer.
  referrerPolicy: { policy: 'no-referrer' },
});

// Cross-site request forgery: cookies are SameSite=Lax, and any state-changing
// request that a browser marks as coming from elsewhere is refused.
export function sameOrigin(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const site = req.get('sec-fetch-site');
  if (site) return site === 'same-origin' || site === 'none' ? next() : next(new AppError('Cross-site request refused.', 403));
  const origin = req.get('origin');
  if (origin && URL.parse(origin)?.host !== req.get('host'))
    return next(new AppError('Cross-site request refused.', 403));
  next();
}

export function limiter({ minutes, max, onlyFailures = false }) {
  return rateLimit({
    windowMs: minutes * 60_000,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: onlyFailures,
    skip: () => !config.rateLimits,
    handler: (req, res, next) => next(new AppError('Too many attempts. Wait a minute and try again.', 429)),
  });
}
