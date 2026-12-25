import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { signKey, verifyKeys, verifyTrackingToken } from './tracking-secret.js';

const OPTS = { audience: 'restaurant-tracking', issuer: 'digital-dukaan', algorithms: ['HS256'] };
const SIGN_OPTS = { audience: 'restaurant-tracking', issuer: 'digital-dukaan' };
const claims = { orderId: 77, businessId: 12, kind: 'restaurant' };

function withEnv(vars, fn) {
  const before = {};
  for (const [k, v] of Object.entries(vars)) { before[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return fn(); } finally {
    for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

test('without TRACKING_SECRET, links are signed and verified with JWT_SECRET as before', () => {
  withEnv({ JWT_SECRET: 'a'.repeat(64), TRACKING_SECRET: undefined }, () => {
    assert.equal(signKey(), 'a'.repeat(64));
    const token = jwt.sign(claims, 'a'.repeat(64), { ...SIGN_OPTS, expiresIn: '30d' });
    assert.equal(verifyTrackingToken(token, OPTS).orderId, 77);
  });
});

test('with TRACKING_SECRET, new links use it', () => {
  withEnv({ JWT_SECRET: 'a'.repeat(64), TRACKING_SECRET: 'b'.repeat(64) }, () => {
    assert.equal(signKey(), 'b'.repeat(64));
    const token = jwt.sign(claims, 'b'.repeat(64), { ...SIGN_OPTS, expiresIn: '30d' });
    assert.equal(verifyTrackingToken(token, OPTS).businessId, 12);
  });
});

test('a link minted before the split, signed with JWT_SECRET, still verifies once TRACKING_SECRET is set', () => {
  withEnv({ JWT_SECRET: 'a'.repeat(64), TRACKING_SECRET: 'b'.repeat(64) }, () => {
    assert.deepEqual(verifyKeys(), ['b'.repeat(64), 'a'.repeat(64)]);
    const legacy = jwt.sign(claims, 'a'.repeat(64), { ...SIGN_OPTS, expiresIn: '30d' });
    assert.equal(verifyTrackingToken(legacy, OPTS).orderId, 77);
  });
});

test('an expired legacy link still verifies where the caller ignores expiry', () => {
  withEnv({ JWT_SECRET: 'a'.repeat(64), TRACKING_SECRET: 'b'.repeat(64) }, () => {
    const expired = jwt.sign(claims, 'a'.repeat(64), { ...SIGN_OPTS, expiresIn: '-1h' });
    assert.throws(() => verifyTrackingToken(expired, OPTS));
    assert.equal(verifyTrackingToken(expired, { ...OPTS, ignoreExpiration: true }).orderId, 77);
  });
});

test('a link signed with an unrelated key is rejected', () => {
  withEnv({ JWT_SECRET: 'a'.repeat(64), TRACKING_SECRET: 'b'.repeat(64) }, () => {
    const foreign = jwt.sign(claims, 'c'.repeat(64), { ...SIGN_OPTS, expiresIn: '30d' });
    assert.throws(() => verifyTrackingToken(foreign, OPTS));
  });
});

// The token a customer already holds was minted by the code that is live today (fff3bfe, routes/public.js:179).
// This is that call, copied verbatim, so the test proves the new verifier opens a live-shaped link rather than
// a link this branch invented. The only substitution is the secret value, which stays the same one both sides use.
const liveSignTracking = (kind, orderId, businessId, scope, secret) =>
  jwt.sign({ orderId, businessId, kind, ...(scope ? { scope } : {}) }, secret, { audience: 'restaurant-tracking', issuer: 'digital-dukaan', expiresIn: '30d' });

test('a live-shaped link minted by the deployed code opens under the new verifier', () => {
  const jwtSecret = 'legacy-jwt-secret-' + 'x'.repeat(48);
  withEnv({ JWT_SECRET: jwtSecret, TRACKING_SECRET: 'new-tracking-secret-' + 'y'.repeat(48) }, () => {
    const plain = liveSignTracking('restaurant', 412, 9, undefined, jwtSecret);
    const scoped = liveSignTracking('lead', 88, 9, 'history', jwtSecret);
    assert.equal(verifyTrackingToken(plain, OPTS).orderId, 412);
    assert.equal(verifyTrackingToken(scoped, OPTS).scope, 'history');
    assert.equal(verifyTrackingToken(scoped, { ...OPTS, ignoreExpiration: true }).businessId, 9);
  });
});

test('a link minted under the new secret opens, and one signed with neither secret is rejected', () => {
  const jwtSecret = 'legacy-jwt-secret-' + 'x'.repeat(48);
  const trackingSecret = 'new-tracking-secret-' + 'y'.repeat(48);
  withEnv({ JWT_SECRET: jwtSecret, TRACKING_SECRET: trackingSecret }, () => {
    const fresh = liveSignTracking('restaurant', 5, 1, undefined, trackingSecret);
    assert.equal(verifyTrackingToken(fresh, OPTS).orderId, 5);
    const stranger = liveSignTracking('restaurant', 5, 1, undefined, 'z'.repeat(64));
    assert.throws(() => verifyTrackingToken(stranger, OPTS), /invalid|signature/i);
  });
});

test('the issuer and audience the live code stamps are still enforced', () => {
  const secret = 'legacy-jwt-secret-' + 'x'.repeat(48);
  withEnv({ JWT_SECRET: secret, TRACKING_SECRET: undefined }, () => {
    const wrongIssuer = jwt.sign(claims, secret, { audience: 'restaurant-tracking', issuer: 'someone-else', expiresIn: '30d' });
    assert.throws(() => verifyTrackingToken(wrongIssuer, OPTS), /issuer/i);
    const wrongAudience = jwt.sign(claims, secret, { audience: 'something-else', issuer: 'digital-dukaan', expiresIn: '30d' });
    assert.throws(() => verifyTrackingToken(wrongAudience, OPTS), /audience/i);
  });
});
