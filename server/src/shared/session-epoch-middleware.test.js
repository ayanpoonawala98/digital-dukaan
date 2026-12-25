// The session-epoch check must fail closed: if the user row cannot be read, nobody authenticates.
// A control that lets everyone through when its data source is down is worse than no control.
process.env.DATABASE_URL ||= 'postgres://local:local@localhost:5432/test';
process.env.JWT_SECRET ||= 'test-secret-that-is-long-enough-for-hs256-signing';

import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

const { User } = await import('../models/index.js');
const { auth } = await import('./middleware/auth.js');

const token = (payload) => jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '1h', algorithm: 'HS256' });

function call(req) {
  return new Promise(resolve => {
    const res = { status: () => res, json: () => res };
    auth(req, res, (err) => resolve(err));
  });
}

test('a database failure while reading the user rejects the request', async () => {
  const original = User.findByPk;
  User.findByPk = async () => { throw new Error('database is down'); };
  try {
    const err = await call({ headers: { authorization: `Bearer ${token({ sub: 1, ep: 0 })}` } });
    assert.ok(err, 'the request must not pass through');
    assert.equal(err.status, undefined, 'it surfaces as a server error, not a pass');
  } finally { User.findByPk = original; }
});

test('a missing user row rejects the request', async () => {
  const original = User.findByPk;
  User.findByPk = async () => null;
  try {
    const err = await call({ headers: { authorization: `Bearer ${token({ sub: 1, ep: 0 })}` } });
    assert.equal(err?.status, 403);
  } finally { User.findByPk = original; }
});

test('a stale epoch rejects the request and a current one passes', async () => {
  const original = User.findByPk;
  const user = { id: 1, active: true, role: 'owner', passwordHash: 'h', sessionEpoch: 2 };
  User.findByPk = async () => user;
  const { passwordStamp } = await import('./password-security.js');
  const current = { sub: 1, pwd: passwordStamp('h'), ep: 2 };
  try {
    const stale = await call({ headers: { authorization: `Bearer ${token({ sub: 1, pwd: passwordStamp('h'), ep: 1 })}` } });
    assert.equal(stale?.status, 401);
    const ok = await call({ headers: { authorization: `Bearer ${token(current)}` } });
    assert.equal(ok, undefined, 'the current epoch passes with no error');
  } finally { User.findByPk = original; }
});
