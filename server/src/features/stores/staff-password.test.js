// Owner resets a staff member's password: scoped to their own store, validated, and the staff member is signed out.
process.env.DATABASE_URL ||= 'postgres://local:local@localhost:5432/test';
process.env.JWT_SECRET ||= 'test-secret-that-is-long-enough-for-hs256-signing';

import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const { default: app } = await import('../../app.js');
const { User, Business } = await import('../../models/index.js');

test('owner sets a staff password inside their own store, and the staff member is signed out', async () => {
  const owner = { id: 7, role: 'owner', active: true };
  const staff = { id: 31, role: 'staff', name: 'Counter', email: 'staff@example.invalid', active: true, managerId: 7, staffBusinessId: 3, passwordHash: await bcrypt.hash('oldstaffpassword', 4), sessionEpoch: 4, update: async function (values) { Object.assign(this, values); return this; } };
  const originals = [User.findByPk, User.unscoped, Business.findOne];
  User.findByPk = async id => (Number(id) === 7 ? owner : null);
  Business.findOne = async ({ where }) => (where.id === 3 && where.ownerId === 7 ? { id: 3, ownerId: 7 } : null);
  let asked = null;
  User.unscoped = () => ({ findOne: async ({ where }) => { asked = where; return where.id === 31 && where.managerId === 7 && where.staffBusinessId === 3 && where.role === 'staff' ? staff : null; } });

  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/owner/3/staff/31/password`;
  const token = jwt.sign({ sub: 7 }, process.env.JWT_SECRET);
  const post = (body, bearer = token) => fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) }, body: JSON.stringify(body) });
  const good = { newPassword: 'brandnewstaffpass', confirmPassword: 'brandnewstaffpass' };
  try {
    assert.equal((await post(good, null)).status, 401, 'no session, no reset');
    assert.equal((await post({ ...good, newPassword: 'short', confirmPassword: 'short' })).status, 400, 'too short');
    assert.equal((await post({ ...good, confirmPassword: 'mismatchmismatch' })).status, 400, 'mismatch');
    assert.equal(staff.sessionEpoch, 4, 'nothing changed on a rejected request');

    const ok = await post(good);
    assert.equal(ok.status, 200);
    assert.equal(await bcrypt.compare('brandnewstaffpass', staff.passwordHash), true, 'the stored hash is the new password');
    assert.ok(staff.passwordChangedAt instanceof Date, 'the password stamp moves');
    assert.equal(staff.sessionEpoch, 5, 'every existing staff session is signed out');
    assert.equal(asked.managerId, 7, 'the lookup is scoped to this owner');
    assert.equal(asked.staffBusinessId, 3, 'and to this store');
  } finally {
    [User.findByPk, User.unscoped, Business.findOne] = originals;
    await new Promise(r => server.close(r));
  }
});

test('a staff member from another owner or store is not found', async () => {
  const owner = { id: 7, role: 'owner', active: true };
  const originals = [User.findByPk, User.unscoped, Business.findOne];
  User.findByPk = async id => (Number(id) === 7 ? owner : null);
  Business.findOne = async () => ({ id: 3, ownerId: 7 });
  User.unscoped = () => ({ findOne: async () => null });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/owner/3/staff/99/password`;
  try {
    const res = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ sub: 7 }, process.env.JWT_SECRET)}` }, body: JSON.stringify({ newPassword: 'brandnewstaffpass', confirmPassword: 'brandnewstaffpass' }) });
    assert.equal(res.status, 404);
  } finally {
    [User.findByPk, User.unscoped, Business.findOne] = originals;
    await new Promise(r => server.close(r));
  }
});
