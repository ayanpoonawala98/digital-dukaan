// Order-tracking links are signed with their own key so that rotating JWT_SECRET no longer silently
// invalidates every link a customer already holds.
//
// TRACKING_SECRET signs new links. Verification accepts TRACKING_SECRET and JWT_SECRET, because links
// minted before the split (and before the key was set) were signed with JWT_SECRET and live for 30 days.
// Dropping the JWT_SECRET fallback is a separate, deliberate change once those links have aged out.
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
