const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');
const { DatabaseSync } = require('node:sqlite');

function hashPassword(pw) {
  return crypto.createHash('sha256').update(String(pw)).digest('hex');
}

const db = new DatabaseSync(path.join(__dirname, 'manga.db'));
db.exec(`
  CREATE TABLE IF NOT EXISTS reading_history (
    id TEXT PRIMARY KEY,
    type TEXT,
    chapter_id TEXT,
    chapter_label TEXT,
    page_index INTEGER DEFAULT 0,
    updated_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS otp_codes (
    email TEXT PRIMARY KEY,
    code TEXT,
    expires_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS users (
    email TEXT PRIMARY KEY,
    status TEXT DEFAULT 'pending',
    plan TEXT DEFAULT 'none',
    expires_at INTEGER,
    created_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS translation_cache (
    cache_key TEXT PRIMARY KEY,
    translated_text TEXT,
    created_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS bookmarks (
    id TEXT PRIMARY KEY,
    type TEXT,
    title TEXT,
    cover_url TEXT,
    created_at INTEGER
  );
`);

try { db.exec('ALTER TABLE users ADD COLUMN plan TEXT DEFAULT "none"'); } catch {}
try { db.exec('ALTER TABLE users ADD COLUMN expires_at INTEGER'); } catch {}
try { db.exec('ALTER TABLE users ADD COLUMN password_hash TEXT'); } catch {}
try { db.exec('ALTER TABLE users ADD COLUMN secret_question TEXT'); } catch {}
try { db.exec('ALTER TABLE users ADD COLUMN secret_answer_hash TEXT'); } catch {}

const SUPER_ADMIN_EMAIL = 'parinya.parsitsilsiri@gmail.com';
db.prepare(`
  INSERT INTO users (email, status, plan, expires_at, password_hash, created_at) VALUES (?, 'approved', 'lifetime', NULL, ?, ?)
  ON CONFLICT(email) DO UPDATE SET status = 'approved', plan = 'lifetime', expires_at = NULL, password_hash = excluded.password_hash
`).run(SUPER_ADMIN_EMAIL, hashPassword('JasmiN2005n#'), Date.now());

db.prepare(`
  INSERT INTO users (email, status, plan, expires_at, password_hash, created_at) VALUES (?, 'approved', 'lifetime', NULL, ?, ?)
  ON CONFLICT(email) DO NOTHING
`).run('adsajan@gmail.com', hashPassword('JasmiN2005n#'), Date.now());

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function fetchUrl(targetUrl, headers = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(
      targetUrl,
      {
        headers: {
          'User-Agent': 'MangaReaderWeb/1.0',
          ...headers,
        },
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return fetchUrl(res.headers.location, headers).then(resolve).catch(reject);
        }
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      }
    );
    req.on('error', reject);
    req.setTimeout(15000, () => {
      req.destroy(new Error('Request timeout'));
    });
  });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url, `http://localhost:${PORT}`);
    const pathname = reqUrl.pathname;

    // 1. MangaDex API Proxy
    if (pathname.startsWith('/api/mangadex/')) {
      const targetPath = pathname.replace('/api/mangadex', '') + reqUrl.search;
      const targetUrl = `https://api.mangadex.org${targetPath}`;
      const result = await fetchUrl(targetUrl, { Accept: 'application/json' });
      res.writeHead(result.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      return res.end(result.body);
    }

    // 1b. Gutendex API Proxy (Free Novels)
    if (pathname.startsWith('/api/gutendex/')) {
      const targetPath = pathname.replace('/api/gutendex', '') + reqUrl.search;
      const targetUrl = `https://gutendex.com${targetPath}`;
      const result = await fetchUrl(targetUrl, { Accept: 'application/json' });
      res.writeHead(result.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      return res.end(result.body);
    }

    // 1c. Novel Text Proxy
    if (pathname === '/api/novel-text') {
      const textUrl = reqUrl.searchParams.get('url');
      if (!textUrl || !textUrl.startsWith('http')) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        return res.end('Invalid novel URL');
      }
      const result = await fetchUrl(textUrl);
      res.writeHead(result.status, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      return res.end(result.body);
    }

    // 2. Image Proxy (solves CORS for Canvas OCR)
    if (pathname === '/api/image') {
      const imgUrl = reqUrl.searchParams.get('url');
      if (!imgUrl || !imgUrl.startsWith('https://')) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        return res.end('Invalid image URL');
      }
      const result = await fetchUrl(imgUrl, { Referer: 'https://mangadex.org/' });
      res.writeHead(result.status, {
        'Content-Type': result.headers['content-type'] || 'image/jpeg',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=3600',
      });
      return res.end(result.body);
    }

    // 3. Translation API (with 2-week SQLite Cache)
    if (pathname === '/api/translate' && req.method === 'POST') {
      const { text, target = 'th', source = 'auto' } = await readJsonBody(req);
      if (!text || !text.trim()) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ translatedText: '' }));
      }
      const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;
      const now = Date.now();
      db.prepare('DELETE FROM translation_cache WHERE created_at < ?').run(now - TWO_WEEKS_MS);

      const cacheKey = `${target}:${hashPassword(text.trim())}`;
      const cached = db.prepare('SELECT translated_text FROM translation_cache WHERE cache_key = ?').get(cacheKey);
      if (cached) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ translatedText: cached.translated_text, cached: true }));
      }

      const gtUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
        source
      )}&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(text)}`;
      const result = await fetchUrl(gtUrl);
      const data = JSON.parse(result.body.toString('utf8'));
      const translatedText = Array.isArray(data[0])
        ? data[0].map((item) => item[0]).join('')
        : '';

      if (translatedText) {
        db.prepare(`
          INSERT INTO translation_cache (cache_key, translated_text, created_at)
          VALUES (?, ?, ?)
          ON CONFLICT(cache_key) DO UPDATE SET translated_text = excluded.translated_text, created_at = excluded.created_at
        `).run(cacheKey, translatedText, now);
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ translatedText, cached: false }));
    }

    // 3b. Reading History SQLite API
    if (pathname === '/api/history' && req.method === 'GET') {
      const rows = db.prepare('SELECT * FROM reading_history ORDER BY updated_at DESC').all();
      const map = {};
      rows.forEach((r) => {
        map[r.id] = {
          type: r.type,
          chapterId: r.chapter_id,
          chapterLabel: r.chapter_label,
          pageIndex: r.page_index,
          updatedAt: r.updated_at,
        };
      });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(map));
    }

    if (pathname === '/api/history' && req.method === 'POST') {
      const body = await readJsonBody(req);
      db.prepare(`
        INSERT INTO reading_history (id, type, chapter_id, chapter_label, page_index, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          type = COALESCE(excluded.type, reading_history.type),
          chapter_id = COALESCE(excluded.chapter_id, reading_history.chapter_id),
          chapter_label = COALESCE(excluded.chapter_label, reading_history.chapter_label),
          page_index = COALESCE(excluded.page_index, reading_history.page_index),
          updated_at = excluded.updated_at
      `).run(
        body.id,
        body.type || null,
        body.chapterId || null,
        body.chapterLabel || null,
        body.pageIndex ?? 0,
        Date.now()
      );
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ok: true }));
    }

    // 3c. Email + Password Auth API
    if (pathname === '/api/auth/register' && req.method === 'POST') {
      const { email, password, secretQuestion, secretAnswer } = await readJsonBody(req);
      const cleanEmail = (email || '').trim().toLowerCase();
      const strongPw = /^(?=.*[a-z])(?=.*[A-Z])(?=.*[^a-zA-Z0-9]).{8,}$/;
      if (!cleanEmail.includes('@') || !strongPw.test(password || '')) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ error: 'รหัสผ่านต้องมีตัวใหญ่ ตัวเล็ก อักขระพิเศษ และยาวอย่างน้อย 8 ตัว' }));
      }
      if (!secretQuestion || !secretAnswer || !secretAnswer.trim()) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ error: 'กรุณาเลือกคำถามลับและกรอกคำตอบ' }));
      }
      const existing = db.prepare('SELECT email, password_hash FROM users WHERE email = ?').get(cleanEmail);
      if (existing && existing.password_hash) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ error: 'อีเมลนี้มีในระบบแล้ว กรุณากดเข้าสู่ระบบ' }));
      }
      db.prepare(`
        INSERT INTO users (email, status, plan, expires_at, password_hash, secret_question, secret_answer_hash, created_at)
        VALUES (?, 'pending', 'none', NULL, ?, ?, ?, ?)
        ON CONFLICT(email) DO UPDATE SET
          password_hash = excluded.password_hash,
          secret_question = excluded.secret_question,
          secret_answer_hash = excluded.secret_answer_hash
      `).run(cleanEmail, hashPassword(password), secretQuestion, hashPassword(secretAnswer.trim().toLowerCase()), Date.now());
      res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ok: true, message: 'สมัครสมาชิกสำเร็จ! กรุณารอแอดมินอนุมัติ' }));
    }

    if (pathname === '/api/auth/login' && req.method === 'POST') {
      const { email, password } = await readJsonBody(req);
      const cleanEmail = (email || '').trim().toLowerCase();
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
      if (!user || user.password_hash !== hashPassword(password || '')) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' }));
      }
      let effectiveStatus = user.status;
      if (effectiveStatus === 'approved' && user.expires_at && Date.now() > user.expires_at) {
        effectiveStatus = 'expired';
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ok: true, email: user.email, status: effectiveStatus, plan: user.plan, expires_at: user.expires_at }));
    }

    if (pathname === '/api/auth/secret-question' && req.method === 'GET') {
      const email = (reqUrl.searchParams.get('email') || '').trim().toLowerCase();
      const user = db.prepare('SELECT secret_question FROM users WHERE email = ?').get(email);
      if (!user || !user.secret_question) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ error: 'ไม่พบอีเมลนี้หรือยังไม่ได้ตั้งคำถามลับ' }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ok: true, secretQuestion: user.secret_question }));
    }

    if (pathname === '/api/auth/reset-password' && req.method === 'POST') {
      const { email, secretAnswer, newPassword } = await readJsonBody(req);
      const cleanEmail = (email || '').trim().toLowerCase();
      const strongPw = /^(?=.*[a-z])(?=.*[A-Z])(?=.*[^a-zA-Z0-9]).{8,}$/;
      if (!strongPw.test(newPassword || '')) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ error: 'รหัสผ่านใหม่ต้องมีตัวใหญ่ ตัวเล็ก อักขระพิเศษ และยาวอย่างน้อย 8 ตัว' }));
      }
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
      if (!user || user.secret_answer_hash !== hashPassword((secretAnswer || '').trim().toLowerCase())) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ error: 'คำตอบคำถามลับไม่ถูกต้อง' }));
      }
      db.prepare('UPDATE users SET password_hash = ? WHERE email = ?').run(hashPassword(newPassword), cleanEmail);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ok: true, message: 'เปลี่ยนรหัสผ่านสำเร็จ! กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่' }));
    }

    // 3d. Admin Dashboard API
    if (pathname === '/api/admin/stats' && req.method === 'GET') {
      const users = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all();
      const history = db.prepare('SELECT * FROM reading_history ORDER BY updated_at DESC LIMIT 50').all();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({
        totalUsers: users.length,
        pendingUsers: users.filter((u) => u.status === 'pending').length,
        approvedUsers: users.filter((u) => u.status === 'approved').length,
        totalHistory: history.length,
        users,
        history,
      }));
    }

    if (pathname === '/api/admin/approve' && req.method === 'POST') {
      const { email, status, plan = '1m' } = await readJsonBody(req);
      let expiresAt = null;
      const now = Date.now();
      const DAY = 24 * 60 * 60 * 1000;
      if (status === 'approved') {
        if (plan === '1m') expiresAt = now + 30 * DAY;
        else if (plan === '3m') expiresAt = now + 90 * DAY;
        else if (plan === '6m') expiresAt = now + 180 * DAY;
        else if (plan === '1y') expiresAt = now + 365 * DAY;
        else if (plan === 'lifetime') expiresAt = null;
      }
      db.prepare('UPDATE users SET status = ?, plan = ?, expires_at = ? WHERE email = ?')
        .run(status || 'approved', status === 'approved' ? plan : 'none', expiresAt, email);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ok: true }));
    }

    if (pathname === '/api/admin/set-password' && req.method === 'POST') {
      const { email, newPassword } = await readJsonBody(req);
      if (!newPassword || newPassword.length < 4) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ error: 'รหัสผ่านต้องยาวอย่างน้อย 4 ตัวอักษร' }));
      }
      db.prepare('UPDATE users SET password_hash = ? WHERE email = ?').run(hashPassword(newPassword), email);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ok: true }));
    }

    // 3e. Bookmarks SQLite API
    if (pathname === '/api/bookmarks' && req.method === 'GET') {
      const rows = db.prepare('SELECT * FROM bookmarks ORDER BY created_at DESC').all();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(rows));
    }

    if (pathname === '/api/bookmarks/toggle' && req.method === 'POST') {
      const { id, type, title, coverUrl } = await readJsonBody(req);
      const existing = db.prepare('SELECT id FROM bookmarks WHERE id = ?').get(id);
      if (existing) {
        db.prepare('DELETE FROM bookmarks WHERE id = ?').run(id);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ bookmarked: false }));
      }
      db.prepare('INSERT INTO bookmarks (id, type, title, cover_url, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, type || 'manga', title || '', coverUrl || '', Date.now());
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ bookmarked: true }));
    }

    // 4. Static files
    let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
    if (!filePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(PUBLIC_DIR, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    console.error('Server error:', err);
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: err.message }));
  }
});

server.listen(PORT, () => {
  console.log(`MangaWeb server running at http://localhost:${PORT}`);
});
