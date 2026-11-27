import { config } from '../config.js';
import { userForToken, SESSION_HOURS } from '../services/auth.js';
import { AppError } from '../lib/errors.js';

const COOKIE = 'sid';
const options = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: config.baseUrl.startsWith('https:'),
  path: '/',
});

export const readToken = (req) =>
  (req.headers.cookie ?? '').split(';').map((p) => p.trim()).find((p) => p.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);

export const setSession = (res, token) => res.cookie(COOKIE, token, { ...options(), maxAge: SESSION_HOURS * 3_600_000 });
export const clearSession = (res) => res.clearCookie(COOKIE, options());

export const loadUser = (db) => async (req, res, next) => {
  req.user = (await userForToken(db, readToken(req))) ?? null;
  next();
};

const wantsJson = (req) => req.accepts(['html', 'json']) === 'json';

export function requireStaff(req, res, next) {
  // Staff pages must not come back from the browser cache after sign-out.
  res.set('Cache-Control', 'no-store');
  if (req.user) return next();
  if (wantsJson(req)) return res.status(401).json({ error: 'Sign in again.' });
  const target = req.method === 'GET' ? `?next=${encodeURIComponent(req.originalUrl)}` : '';
  res.redirect(303, `/staff/login${target}`);
}

export function requireOrganizer(req, res, next) {
  requireStaff(req, res, () => {
    if (req.user.role !== 'organizer') return next(new AppError('Only organizers can open that page.', 403));
    next();
  });
}
