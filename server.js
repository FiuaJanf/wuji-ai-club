// 无界 AI 黑客松展示站：静态站点 + 作品上传接口（Node.js 20，无第三方依赖）
// 环境变量：PORT（监听端口，默认 8000）、ADMIN_PASSWORD（管理页密码，未设置则关闭管理功能）、
//          UPLOAD_DIR（提交内容存放目录，默认使用系统临时目录）
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 8000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const STORE_DIR = process.env.UPLOAD_DIR || path.join(process.env.TMPDIR || os.tmpdir(), 'wuji-hackathon-uploads');
const SUBS_DIR = path.join(STORE_DIR, 'submissions');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const SHOWCASE_PASSWORD = process.env.SHOWCASE_PASSWORD || '';
const MAX_BODY = 30 * 1024 * 1024;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_IMAGES = 8;
const RATE = { submitPerIpHour: 30, submitPerHour: 300, loginPerIpMinute: 8 };
const STATUSES = ['pending', 'published', 'rejected'];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

fs.mkdirSync(SUBS_DIR, { recursive: true });

// ---------- 工具 ----------
const TOKEN_SECRET = crypto.randomBytes(32);
const ADMIN_TOKEN = crypto.createHmac('sha256', TOKEN_SECRET).update('admin').digest('hex');
const VIEW_TOKEN = crypto.createHmac('sha256', TOKEN_SECRET).update('showcase-view').digest('hex');
const IMAGE_TYPES = { jpeg: ['jpg', [0xff, 0xd8, 0xff]], png: ['png', [0x89, 0x50, 0x4e, 0x47]], webp: ['webp', 'RIFF'] };

function send(res, status, data, extraHeaders) {
  const body = typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data);
  res.writeHead(status, Object.assign({
    'Content-Type': typeof body === 'string' && !Buffer.isBuffer(body) && body.trim().startsWith('<') ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN',
  }, extraHeaders || {}));
  res.end(body);
}
const ok = (res, data) => send(res, 200, Object.assign({ ok: true }, data || {}));
const fail = (res, status, message) => send(res, status, { ok: false, message });
const clean = (value, max) => (typeof value === 'string' ? value.replace(/\u0000/g, '').trim().slice(0, max) : '');
const cleanList = (value, maxItems, maxLen) => (Array.isArray(value) ? value : []).map((v) => clean(v, maxLen)).filter(Boolean).slice(0, maxItems);
const clientIp = (req) => (String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '');
const safeEqual = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
function allow(map, key, limit, windowMs) {
  const now = Date.now();
  const hits = (map.get(key) || []).filter((t) => now - t < windowMs);
  map.set(key, hits);
  if (hits.length >= limit) return false;
  hits.push(now);
  map.set(key, hits);
  return true;
}
const submitHits = new Map(), loginHits = new Map(), globalHits = [];

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0, tooLarge = false;
    // 超过上限后继续读完请求再回应，避免直接断开连接导致客户端收不到提示
    const timer = setTimeout(() => { req.destroy(); reject(Object.assign(new Error('timeout'), { status: 408 })); }, 60000);
    req.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY) { tooLarge = true; chunks.length = 0; return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      clearTimeout(timer);
      if (tooLarge) reject(Object.assign(new Error('too large'), { status: 413 }));
      else resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

function subDir(id) { return path.join(SUBS_DIR, id); }
function isId(value) { return /^[A-Za-z0-9_-]{6,32}$/.test(String(value || '')); }
function readMeta(id) {
  try { return JSON.parse(fs.readFileSync(path.join(subDir(id), 'meta.json'), 'utf8')); } catch (e) { return null; }
}
function writeMeta(meta) {
  const file = path.join(subDir(meta.id), 'meta.json');
  fs.writeFileSync(file + '.tmp', JSON.stringify(meta, null, 2));
  fs.renameSync(file + '.tmp', file);
}
function listMetas() {
  const out = [];
  for (const id of fs.readdirSync(SUBS_DIR)) {
    if (!isId(id)) continue;
    const meta = readMeta(id);
    if (meta && meta.id === id) out.push(meta);
  }
  return out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

// 把 base64 图片写入磁盘；只接受 JPEG / PNG / WebP，并校验文件头
function saveImages(dir, images) {
  const saved = [];
  images.slice(0, MAX_IMAGES).forEach((img, index) => {
    const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(typeof img === 'object' && img ? String(img.dataUrl || '') : '');
    if (!match) return;
    const buf = Buffer.from(match[2], 'base64');
    if (!buf.length || buf.length > MAX_IMAGE_BYTES) return;
    const [ext, magic] = IMAGE_TYPES[match[1]];
    const head = buf.subarray(0, 4).toString('latin1');
    const valid = ext === 'webp' ? head === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP' : magic.every((b, i) => buf[i] === b);
    if (!valid) return;
    const file = 'img-' + (saved.length + 1) + '.' + ext;
    fs.writeFileSync(path.join(dir, file), buf);
    saved.push({ file, width: Number(img.width) || 0, height: Number(img.height) || 0 });
  });
  return saved;
}

// ---------- 展示页访问密码 ----------
// 仅当部署时设置了 SHOWCASE_PASSWORD 时启用：主页（index.html）与 /api/works 需要密码，
// 上传页 /upload.html 与管理页 /admin.html 仍保持公开（各自有独立鉴权）。
function hasViewCookie(req) {
  const match = /(?:^|;\s*)wuji_view=([^;]+)/.exec(String(req.headers.cookie || ''));
  return Boolean(match && safeEqual(match[1], VIEW_TOKEN));
}

function showcaseGate(res) {
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>作品展示 · 请输入访问密码</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:radial-gradient(1200px 600px at 50% -10%,#1b2a4a 0%,#0a0e1a 60%);color:#e8edf7}
.card{width:min(420px,90vw);padding:40px 32px;border-radius:16px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);backdrop-filter:blur(8px);box-shadow:0 20px 60px rgba(0,0,0,.4)}
h1{font-size:20px;margin:0 0 6px}p{margin:0 0 22px;color:#9aa6bd;font-size:14px;line-height:1.6}
input{width:100%;padding:12px 14px;border-radius:10px;border:1px solid rgba(255,255,255,.15);background:rgba(0,0,0,.25);color:#e8edf7;font-size:15px;outline:none}
input:focus{border-color:#6eaaff}button{width:100%;margin-top:14px;padding:12px;border:0;border-radius:10px;background:linear-gradient(135deg,#6eaaff,#5fe3a8);color:#06121f;font-weight:700;font-size:15px;cursor:pointer}
.err{color:#ff8a8a;font-size:13px;margin-top:10px;min-height:16px}.foot{margin-top:22px;text-align:center;font-size:13px;color:#6c7891}.foot a{color:#8ab4ff;text-decoration:none}
</style>
</head>
<body>
<div class="card">
  <h1>作品展示</h1>
  <p>该页面需访问密码。请输入密码后查看黑客松作品展示。</p>
  <form id="f" autocomplete="off">
    <input id="pw" type="password" placeholder="访问密码" autofocus>
    <button type="submit">进入展示页</button>
    <div class="err" id="err"></div>
  </form>
  <div class="foot">参赛队伍上传作品材料？<a href="/upload.html">前往上传页 →</a></div>
</div>
<script>
const f=document.getElementById('f'),pw=document.getElementById('pw'),err=document.getElementById('err');
f.addEventListener('submit',async e=>{e.preventDefault();err.textContent='';try{const r=await fetch('/api/view/unlock',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:pw.value})});const j=await r.json();if(j&&j.ok){location.href='/';}else{err.textContent=(j&&j.message)||'密码不正确';}}catch(_){err.textContent='网络异常，请重试';}});
</script>
</body>
</html>`;
  send(res, 200, html);
}

// ---------- 接口 ----------
async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const method = req.method;

  if (url.pathname === '/api/health' && method === 'GET') return ok(res, { api: true, admin: Boolean(ADMIN_PASSWORD) });

  if (url.pathname === '/api/view/unlock' && method === 'POST') {
    if (!SHOWCASE_PASSWORD) return fail(res, 403, '展示页未启用访问密码。');
    if (!allow(loginHits, 'view:' + clientIp(req), RATE.loginPerIpMinute, 60000)) return fail(res, 429, '尝试次数过多，请一分钟后再试。');
    let body = {};
    try { body = JSON.parse(await readBody(req)); } catch (e) { body = {}; }
    if (!safeEqual(body && body.password, SHOWCASE_PASSWORD)) return fail(res, 401, '访问密码不正确。');
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': 'wuji_view=' + VIEW_TOKEN + '; Path=/; SameSite=Lax; HttpOnly; Max-Age=86400',
    });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (url.pathname === '/api/submit' && method === 'POST') {
    const ip = clientIp(req);
    if (!allow(submitHits, 'global', RATE.submitPerHour, 3600000)) return fail(res, 429, '当前提交人数较多，请稍后再试。');
    if (!allow(submitHits, ip, RATE.submitPerIpHour, 3600000)) return fail(res, 429, '提交太频繁了，请一小时后再试。');
    let payload;
    try { payload = JSON.parse(await readBody(req)); } catch (e) { return fail(res, e.status || 400, e.status === 413 ? '提交内容过大，请减少截图数量后再试。' : e.status === 408 ? '提交超时，请重试。' : '提交数据格式有误。'); }
    if (!payload || typeof payload !== 'object') return fail(res, 400, '提交数据格式有误。');
    const title = clean(payload.title, 60);
    if (!title) return fail(res, 400, '请填写作品名称。');
    const teamId = clean(payload.teamId, 64);
    if (!teamId) return fail(res, 400, '请选择队伍。');
    const images = Array.isArray(payload.images) ? payload.images : [];
    if (images.length > MAX_IMAGES) return fail(res, 400, '截图最多上传 ' + MAX_IMAGES + ' 张。');
    const links = (Array.isArray(payload.links) ? payload.links : []).map((l) => ({
      type: l && typeof l === 'object' && ['demo', 'repo', 'video'].includes(l.type) ? l.type : 'demo',
      url: l && typeof l === 'object' ? clean(l.url, 300) : clean(l, 300),
    })).filter((l) => /^https?:\/\//.test(l.url)).slice(0, 6);
    const id = Date.now().toString(36) + '-' + crypto.randomBytes(5).toString('hex');
    const dir = subDir(id);
    fs.mkdirSync(dir, { recursive: true });
    const meta = {
      id, createdAt: new Date().toISOString(), status: 'pending', ip,
      teamId, teamName: clean(payload.teamName, 80), updateOf: clean(payload.updateOf, 64),
      title, tagline: clean(payload.tagline, 100), summary: clean(payload.summary, 1500),
      highlights: cleanList(payload.highlights, 8, 120), stack: cleanList(payload.stack, 12, 30), members: cleanList(payload.members, 8, 30),
      links,
      accessNote: clean(payload.accessNote, 100),
      images: [],
    };
    try { meta.images = saveImages(dir, images); } catch (e) { meta.images = []; }
    writeMeta(meta);
    return ok(res, { id });
  }

  if (url.pathname === '/api/works' && method === 'GET') {
    if (SHOWCASE_PASSWORD && !hasViewCookie(req)) return fail(res, 401, '请先输入展示页访问密码。');
    const works = listMetas().filter((m) => m.status === 'published').map((m) => ({
      id: m.id, teamId: m.teamId, updateOf: m.updateOf || '', title: m.title, tagline: m.tagline, summary: m.summary,
      highlights: m.highlights, stack: m.stack, links: m.links, accessNote: m.accessNote,
      images: m.images.map((img) => 'uploads/' + m.id + '/' + img.file), createdAt: m.createdAt,
    }));
    return ok(res, { works });
  }

  if (url.pathname === '/api/admin/login' && method === 'POST') {
    if (!ADMIN_PASSWORD) return fail(res, 403, '管理功能未开启：部署时未设置管理密码。');
    if (!allow(loginHits, 'login:' + clientIp(req), RATE.loginPerIpMinute, 60000)) return fail(res, 429, '尝试次数过多，请一分钟后再试。');
    let body = {};
    try { body = JSON.parse(await readBody(req)); } catch (e) { body = {}; }
    if (!safeEqual(body && body.password, ADMIN_PASSWORD)) return fail(res, 401, '密码不正确。');
    return ok(res, { token: ADMIN_TOKEN });
  }

  const admin = /^\/api\/admin\/(submissions|export|import)(?:\/([A-Za-z0-9_-]+)(?:\/status)?)?$/.exec(url.pathname);
  if (admin) {
    if (!ADMIN_PASSWORD) return fail(res, 403, '管理功能未开启：部署时未设置管理密码。');
    if (req.headers.authorization !== 'Bearer ' + ADMIN_TOKEN) return fail(res, 401, '请先登录管理页。');
    const [, route, id] = admin;

    if (route === 'submissions' && !id && method === 'GET') return ok(res, { submissions: listMetas().map((m) => Object.assign(m, { ip: undefined, images: m.images.map((img) => 'uploads/' + m.id + '/' + img.file) })) });
    if (route === 'submissions' && id && url.pathname.endsWith('/status') && method === 'POST') {
      const meta = isId(id) && readMeta(id);
      if (!meta) return fail(res, 404, '提交不存在。');
      let body = {};
      try { body = JSON.parse(await readBody(req)); } catch (e) { body = {}; }
      if (!STATUSES.includes(body.status)) return fail(res, 400, '状态不正确。');
      meta.status = body.status;
      writeMeta(meta);
      return ok(res, { status: meta.status });
    }
    if (route === 'submissions' && id && method === 'DELETE') {
      if (!isId(id) || !readMeta(id)) return fail(res, 404, '提交不存在。');
      fs.rmSync(subDir(id), { recursive: true, force: true });
      return ok(res, {});
    }
    if (route === 'export' && method === 'GET') {
      const submissions = listMetas().map((m) => Object.assign({}, m, { ip: undefined, images: m.images.map((img) => Object.assign({}, img, { dataUrl: 'data:image/' + (img.file.endsWith('.png') ? 'png' : img.file.endsWith('.webp') ? 'webp' : 'jpeg') + ';base64,' + fs.readFileSync(path.join(subDir(m.id), img.file)).toString('base64') })) }));
      return send(res, 200, JSON.stringify({ ok: true, exportedAt: new Date().toISOString(), submissions }), { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="wuji-submissions.json"' });
    }
    if (route === 'import' && method === 'POST') {
      let data;
      try { data = JSON.parse(await readBody(req)); } catch (e) { return fail(res, 400, '备份文件格式有误。'); }
      let imported = 0;
      for (const item of Array.isArray(data && data.submissions) ? data.submissions : []) {
        if (!item || !isId(item.id) || readMeta(item.id)) continue;
        const dir = subDir(item.id);
        fs.mkdirSync(dir, { recursive: true });
        const meta = Object.assign({}, item, { status: STATUSES.includes(item.status) ? item.status : 'pending', ip: undefined });
        meta.images = saveImages(dir, Array.isArray(item.images) ? item.images : []);
        writeMeta(meta);
        imported++;
      }
      return ok(res, { imported });
    }
  }

  return fail(res, 404, '接口不存在。');
}

// ---------- 静态文件 ----------
function serveFile(req, res, file, cache) {
  let stat;
  try { stat = fs.statSync(file); } catch (e) { return false; }
  if (!stat.isFile()) return false;
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
  if (range) {
    let start = range[1] ? Number(range[1]) : 0;
    let end = range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
    if (!range[1]) { start = Math.max(0, stat.size - Number(range[2])); end = stat.size - 1; }
    if (start > end || start >= stat.size) { res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size }); res.end(); return true; }
    res.writeHead(206, Object.assign(base, { 'Content-Range': 'bytes ' + start + '-' + end + '/' + stat.size, 'Content-Length': end - start + 1 }));
    fs.createReadStream(file, { start, end }).pipe(res);
    return true;
  }
  res.writeHead(200, Object.assign(base, { 'Content-Length': stat.size, 'Cache-Control': cache || 'no-cache' }));
  if (req.method === 'HEAD') { res.end(); return true; }
  fs.createReadStream(file).pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch (e) { return fail(res, 400, '请求无效。'); }
  try {
    if (url.pathname === '/api/health' || url.pathname.startsWith('/api/')) return await handleApi(req, res, url);

    const upload = /^\/uploads\/([A-Za-z0-9_-]+)\/(img-\d+\.(?:jpg|png|webp))$/.exec(url.pathname);
    if (upload) {
      if (!isId(upload[1])) return fail(res, 404, '文件不存在。');
      return serveFile(req, res, path.join(subDir(upload[1]), upload[2]), 'public, max-age=86400') || fail(res, 404, '文件不存在。');
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, '不支持的请求方法。');
    const pretty = { '/': 'index.html', '/upload': 'upload.html', '/admin': 'admin.html' };
    const target = pretty[url.pathname] || decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (SHOWCASE_PASSWORD && target === 'index.html' && !hasViewCookie(req)) return showcaseGate(res);
    const file = path.resolve(PUBLIC_DIR, target);
    if (!file.startsWith(PUBLIC_DIR + path.sep) && file !== PUBLIC_DIR) return fail(res, 403, '禁止访问。');
    // 脚本、样式和数据每次都重新校验，重新部署后访问者能及时拿到新版本；图片和视频可缓存一小时
    const isMedia = /^assets\/(img|video)\//.test(target);
    if (!serveFile(req, res, file, isMedia ? 'public, max-age=3600' : 'no-cache')) return fail(res, 404, '页面不存在。');
  } catch (e) {
    fail(res, 500, '服务器开小差了，请稍后重试。');
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('hackathon site listening on 0.0.0.0:' + PORT + (ADMIN_PASSWORD ? '' : ' (admin disabled: ADMIN_PASSWORD not set)'));
});
server.on('error', (e) => { console.error('server error:', e.message); process.exit(1); });
const shutdown = () => server.close(() => process.exit(0));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
