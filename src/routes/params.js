import { NotFoundError } from '../lib/errors.js';

// Rejects anything that is not a positive integer before it reaches SQL.
export function id(value) {
  if (!/^[1-9]\d{0,8}$/.test(String(value))) throw new NotFoundError();
  return Number(value);
}
