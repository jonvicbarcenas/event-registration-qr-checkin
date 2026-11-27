import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import * as staff from '../repositories/staff.js';

export const SESSION_HOURS = 12;
export const hashPassword = (password) => bcrypt.hash(password, 11);
const hashToken = (token) => createHash('sha256').update(token).digest('hex');

// Compared against when the username does not exist, so response time does not
// reveal which usernames are real.
const decoy = await hashPassword(randomBytes(16).toString('hex'));

export async function signIn(db, username, password) {
  const user = await staff.findByUsername(db, String(username ?? '').trim().toLowerCase());
  const ok = await bcrypt.compare(String(password ?? ''), user?.password_hash ?? decoy);
  if (!ok || !user?.active) return null;
  const token = randomBytes(32).toString('base64url');
  // Only the hash is stored, so a leaked table cannot be replayed as cookies.
  await staff.createSession(db, hashToken(token), user.id, new Date(Date.now() + SESSION_HOURS * 3_600_000));
  return { token, user };
}

export const userForToken = async (db, token) => (token ? staff.findBySession(db, hashToken(token)) : null);
export const signOut = async (db, token) => (token ? staff.deleteSession(db, hashToken(token)) : null);
