'use strict';
// Run with: node --test telegram/webapp.test.js   (or make telegram-test)

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { handleAppEvent, validateInitData } = require('./webapp');
const { leaderboardText } = require('./leaderboard');
const { statsText } = require('./stats');
const { createMemoryStore } = require('./store');

// Public test vector (from the @telegram-apps/init-data-node docs), signed by Telegram
const VECTOR_TOKEN = '5768337691:AAH5YkoiEuPk8-FZa32hStHTqXiLPtAEhx8';
const VECTOR = 'query_id=AAHdF6IQAAAAAN0XohDhrOrc&user=%7B%22id%22%3A279058397%2C%22first_name%22%3A%22Vladislav%22%2C%22last_name%22%3A%22Kibenko%22%2C%22username%22%3A%22vdkfrost%22%2C%22language_code%22%3A%22ru%22%2C%22is_premium%22%3Atrue%7D&auth_date=1662771648&hash=c501b71e775f74ce10e377dea85a7ea24ecd640b223ea86dfe453e0eaed2e2b2';
const VECTOR_TIME = new Date(1662771648 * 1000);

const TOKEN = '123:test-token';
const NOW = new Date(Date.UTC(2026, 10, 10, 12));

function sign(fields, token = TOKEN) {
  const check = Object.keys(fields).sort().map(k => `${k}=${fields[k]}`).join('\n');
  const key = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = crypto.createHmac('sha256', key).update(check).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

const initData = (user = { id: 7, first_name: 'Ann' }, authDate = Math.floor(NOW / 1000) - 60) =>
  sign({ auth_date: String(authDate), query_id: 'AAA', user: JSON.stringify(user) });

test('validateInitData accepts data signed by Telegram', () => {
  const user = validateInitData(VECTOR, VECTOR_TOKEN, VECTOR_TIME);
  assert.equal(user.id, 279058397);
  assert.equal(user.first_name, 'Vladislav');
});

test('validateInitData rejects tampered, foreign, expired or malformed data', () => {
  assert.equal(validateInitData(VECTOR, TOKEN, VECTOR_TIME), null); // another bot's token
  assert.equal(validateInitData(VECTOR.replace('279058397', '279058398'), VECTOR_TOKEN, VECTOR_TIME), null);
  assert.equal(validateInitData(VECTOR, VECTOR_TOKEN, new Date(VECTOR_TIME.getTime() + 25 * 3600e3)), null);
  assert.equal(validateInitData(VECTOR.replace(/&hash=.*/, ''), VECTOR_TOKEN, VECTOR_TIME), null);
  assert.equal(validateInitData('', VECTOR_TOKEN, VECTOR_TIME), null);
  assert.equal(validateInitData(undefined, VECTOR_TOKEN, VECTOR_TIME), null);
  assert.equal(validateInitData(VECTOR, '', VECTOR_TIME), null);
  // Signed, but no user or no auth_date
  assert.equal(validateInitData(sign({ auth_date: String(NOW / 1000) }), TOKEN, NOW), null);
  assert.equal(validateInitData(sign({ user: '{"id":7}' }), TOKEN, NOW), null);
  assert.equal(validateInitData(initData(), TOKEN, NOW).id, 7);
});

test('Mini App solves count for the streak, the leaderboard and /stats', async () => {
  const store = createMemoryStore();
  const ctx = { token: TOKEN, store, now: NOW };
  assert.deepEqual(await handleAppEvent({ initData: initData(), e: 's', d: 20261110 }, ctx), [200, {}]);
  const [status, rec] = await handleAppEvent({ initData: initData(), e: 'w', d: 20261110, m: 9 }, ctx);
  assert.equal(status, 200);
  assert.deepEqual(rec, { s: 1, b: 1, l: 20261110 });
  assert.equal(await store.get('gg:tg:7'), JSON.stringify(rec));

  const day2 = new Date(NOW.getTime() + 86400e3);
  const [, rec2] = await handleAppEvent({ initData: initData(undefined, day2 / 1000 - 60), e: 'w', d: 20261111, m: 5 },
    { ...ctx, now: day2 });
  assert.deepEqual(rec2, { s: 2, b: 2, l: 20261111 });

  const board = await leaderboardText(store, { id: 7, first_name: 'Ann' }, rec, 'current', NOW);
  assert.match(board, /Ann/);
  assert.match(await statsText(store, 20261110), /1/);
});

test('handleAppEvent rejects bad auth and bad events', async () => {
  const ctx = { token: TOKEN, store: createMemoryStore(), now: NOW };
  assert.equal((await handleAppEvent({ initData: 'x', e: 'w', d: 20261110, m: 9 }, ctx))[0], 401);
  assert.equal((await handleAppEvent({}, ctx))[0], 401);
  for (const body of [
    { e: 'w', d: 20261110 },              // no moves
    { e: 'w', d: 20261110, m: 0 },
    { e: 'w', d: 20261110, m: 1.5 },
    { e: 'w', d: '20261110', m: 9 },      // not a number
    { e: 'w', d: 20260231, m: 9 },        // not a date
    { e: 'w', d: 20261101, m: 9 },        // too far from today
    { e: 's', d: 2026111 },
    { e: 'x', d: 20261110 },
  ]) {
    const [status] = await handleAppEvent({ initData: initData(), ...body }, ctx);
    assert.equal(status, 400, JSON.stringify(body));
  }
  assert.equal(await ctx.store.get('gg:tg:7'), null);
});
