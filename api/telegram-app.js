'use strict';
// Telegram Mini App events (POST /api/telegram-app): game starts and solves
// from the website opened inside Telegram, authenticated by the Mini App's
// signed initData. Env: TELEGRAM_BOT_TOKEN and Upstash Redis, like the bot.
// See telegram/webapp.js.

const { createStore } = require('../telegram/store');
const { handleAppEvent } = require('../telegram/webapp');

const store = createStore();

module.exports = async function telegramApp(req, res) {
  res.setHeader('cache-control', 'no-store');
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return res.status(503).json({ error: 'bot not configured' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const [status, json] = await handleAppEvent(req.body || {}, { token, store });
    res.status(status).json(json);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'store unavailable' });
  }
};
