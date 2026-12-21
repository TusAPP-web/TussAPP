const test = require('node:test');
const assert = require('node:assert/strict');
const { PRO_ACCOUNT_LIMIT, countReservedSeats, proCapacityExceeded } = require('../plan-capacity');

test('counts active accounts plus only unexpired pending invitations', () => {
  const now = 1_800_000_000_000;
  const invitations = [
    { expiresAt: { toMillis: () => now + 60_000 } },
    { expiresAt: { toMillis: () => now - 60_000 } },
    { expiresAt: { toMillis: () => now } },
    {},
  ];
  assert.equal(countReservedSeats(2, invitations, now), 3);
});

test('blocks a Gold or Free transition to Pro when reserved accounts exceed the limit', () => {
  assert.equal(PRO_ACCOUNT_LIMIT, 3);
  assert.equal(proCapacityExceeded('gold', 'pro', 4), true);
  assert.equal(proCapacityExceeded('free', 'pro', 4), true);
  assert.equal(proCapacityExceeded('gold', 'pro', 3), false);
});

test('does not block unrelated plan changes or an already-Pro plan', () => {
  assert.equal(proCapacityExceeded('gold', 'gold', 20), false);
  assert.equal(proCapacityExceeded('pro', 'pro', 20), false);
  assert.equal(proCapacityExceeded('gold', 'free', 20), false);
});
