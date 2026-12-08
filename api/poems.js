// Vercel serverless-функция. Хранилище: Upstash Redis (через REST, без зависимостей).
const crypto = require('crypto');

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const KEY = 'poems';

async function redis(cmd) {
  const r = await fetch(REDIS_URL, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + REDIS_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd)
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

function same(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const pw = process.env.APP_PASSWORD;
  if (!pw || !REDIS_URL || !REDIS_TOKEN) {
    return res.status(500).json({ error: 'Не настроены APP_PASSWORD или база Redis' });
  }
  if (!same(req.headers['x-password'], pw)) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  try {
    if (req.method === 'GET') {
      const raw = await redis(['HGETALL', KEY]);
      const poems = [];
      if (Array.isArray(raw)) {
        for (let i = 1; i < raw.length; i += 2) { try { poems.push(JSON.parse(raw[i])); } catch (e) {} }
      } else if (raw && typeof raw === 'object') {
        Object.values(raw).forEach(v => { try { poems.push(typeof v === 'string' ? JSON.parse(v) : v); } catch (e) {} });
      }
      return res.status(200).json({ poems });
    }
    if (req.method === 'POST') {
      const b = req.body || {};
      const id = String(b.id || '').slice(0, 64);
      const title = String(b.title || '').trim().slice(0, 200);
      const author = String(b.author || '').trim().slice(0, 200);
      const text = String(b.text || '').slice(0, 100000);
      if (!id || !title || !text.trim()) return res.status(400).json({ error: 'Нужны id, название и текст' });
      const poem = { id, title, author, text, added: Number(b.added) || Date.now() };
      await redis(['HSET', KEY, id, JSON.stringify(poem)]);
      return res.status(200).json({ ok: true });
    }
    if (req.method === 'DELETE') {
      const id = String((req.query && req.query.id) || '').slice(0, 64);
      if (!id) return res.status(400).json({ error: 'Нужен id' });
      await redis(['HDEL', KEY, id]);
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: 'Ошибка хранилища' });
  }
};
