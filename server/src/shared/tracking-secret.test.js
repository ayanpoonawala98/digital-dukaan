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
