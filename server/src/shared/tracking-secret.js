// Order-tracking links are signed with their own key so that rotating JWT_SECRET no longer silently
// invalidates every link a customer already holds.
//
// TRACKING_SECRET signs new links. Verification accepts TRACKING_SECRET and JWT_SECRET, because links
// minted before the split (and before the key was set) were signed with JWT_SECRET and live for 30 days.
// Dropping the JWT_SECRET fallback is a separate, deliberate change once those links have aged out.
//
// BEFORE TRACKING_SECRET IS SET ON THE SERVER, two things must be true:
//   1. the variable is added to the API environment (any 32+ character random string), and
//   2. one real, already-sent order-tracking link has been opened and confirmed working on the live site.
// Until both are done the code falls back to JWT_SECRET and behaves exactly as it did before, which is the
// safe state. Setting the variable is what puts every live 30-day link on the dual-key path, so it is a
// deliberate step, not a tidy-up.
import jwt from 'jsonwebtoken';

export const signKey = () => process.env.TRACKING_SECRET || process.env.JWT_SECRET || '';
export const verifyKeys = () => [...new Set([process.env.TRACKING_SECRET, process.env.JWT_SECRET].filter(Boolean))];

export function verifyTrackingToken(token, options = {}) {
  let lastError;
  for (const key of verifyKeys()) {
    try { return jwt.verify(token || '', key, options); } catch (err) { lastError = err; }
  }
  throw lastError || Object.assign(new Error('Order tracking link is invalid or expired'), { name: 'JsonWebTokenError' });
}
