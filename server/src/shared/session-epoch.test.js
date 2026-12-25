import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenEpoch, userEpoch, sessionEpochValid } from './session-epoch.js';

test('a token with no epoch matches a user that has never signed out others', () => {
  assert.equal(sessionEpochValid({ sub: 1 }, { sessionEpoch: 0 }), true);
  assert.equal(sessionEpochValid({ sub: 1 }, {}), true); // column not read yet reads as 0
});

test('a token minted before a sign-out-others is refused', () => {
  assert.equal(sessionEpochValid({ sub: 1 }, { sessionEpoch: 1 }), false);
  assert.equal(sessionEpochValid({ sub: 1, ep: 1 }, { sessionEpoch: 2 }), false);
});

test('a token stamped with the current epoch is accepted', () => {
  assert.equal(sessionEpochValid({ sub: 1, ep: 3 }, { sessionEpoch: 3 }), true);
  assert.equal(sessionEpochValid({ sub: 1, ep: '3' }, { sessionEpoch: '3' }), true);
});

test('it fails closed when the user row is missing', () => {
  assert.equal(sessionEpochValid({ sub: 1, ep: 0 }, null), false);
  assert.equal(sessionEpochValid({ sub: 1, ep: 0 }, undefined), false);
});

test('it fails closed when either side is not a sane number', () => {
  assert.equal(Number.isNaN(tokenEpoch({ ep: 'abc' })), true);
  assert.equal(Number.isNaN(tokenEpoch({ ep: -1 })), true);
  assert.equal(Number.isNaN(tokenEpoch({ ep: 1.5 })), true);
  assert.equal(Number.isNaN(userEpoch({ sessionEpoch: 'abc' })), true);
  assert.equal(sessionEpochValid({ ep: 'abc' }, { sessionEpoch: 0 }), false);
  assert.equal(sessionEpochValid({ ep: 0 }, { sessionEpoch: 'abc' }), false);
  assert.equal(sessionEpochValid({ ep: NaN }, { sessionEpoch: NaN }), false);
});
