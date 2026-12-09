'use strict';
// Telegram Mini App: the website (index.html) opened inside Telegram from the
// bot's "Play" buttons and menu button. The page posts game starts and solves
// of today's puzzle to POST /api/telegram-app with its signed launch data
// (Telegram.WebApp.initData), and they count for the bot's streaks,
// leaderboards and /stats exactly like widget requests ("s…" / "w…").
// See docs/telegram-widget.md.

const crypto = require('crypto');
const { parseSolve, recordGameStart, recordPlayerSolve } = require('./bot');
const { parseStart } = require('./stats');

// Launch data stays valid this long: a Mini App can stay open for a while, and
// the bot trusts the client's solve anyway (like widget requests).
const MAX_AGE_S = 24 * 3600;

// Checks initData as Telegram documents it: HMAC-SHA256 of the sorted
// "key=value" lines (all fields but hash), keyed with HMAC-SHA256("WebAppData",
// bot token). Returns the Telegram user ({id, first_name, …}) or null.
function validateInitData(initData, token, now = new Date(), maxAge = MAX_AGE_S) {
  if (!token || typeof initData !== 'string' || !initData || initData.length > 4096) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!/^[0-9a-f]{64}$/.test(hash || '')) return null;
  const check = [...params].filter(([k]) => k !== 'hash')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`).join('\n');
  const key = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const expected = crypto.createHmac('sha256', key).update(check).digest();
  if (!crypto.timingSafeEqual(expected, Buffer.from(hash, 'hex'))) return null;
  const age = now / 1000 - Number(params.get('auth_date'));
  if (!(age <= maxAge && age >= -300)) return null; // also rejects a missing auth_date
  let user;
  try { user = JSON.parse(params.get('user')); } catch { return null; }
  return user && Number.isSafeInteger(user.id) ? user : null;
}

// Body: {initData, e: 's', d: YYYYMMDD} for a game start,
//       {initData, e: 'w', d: YYYYMMDD, m: moves} for a solve.
// Returns [status, json]: the streak record {s, b, l} after a solve.
async function handleAppEvent(body, { token, store, now = new Date() }) {
  const user = validateInitData(body && body.initData, token, now);
  if (!user) return [401, { error: 'bad initData' }];
  const d = Number.isInteger(body.d) ? body.d : NaN;
  if (body.e === 's') {
    const ymd = parseStart(`s${d}`);
    if (!ymd) return [400, { error: 'bad event' }];
    await recordGameStart(store, user.id, ymd, now);
    return [200, {}];
  }
  if (body.e === 'w') {
    const solve = Number.isInteger(body.m) && body.m > 0 ? parseSolve(`w${d}${body.m}`) : null;
    if (!solve) return [400, { error: 'bad event' }];
    const rec = await recordPlayerSolve(store, user, solve, now);
    return rec ? [200, rec] : [400, { error: 'day out of range' }];
  }
  return [400, { error: 'bad event' }];
}

module.exports = { MAX_AGE_S, handleAppEvent, validateInitData };
