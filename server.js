require('dotenv').config();

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const multer = require('multer');
const { rateLimit } = require('express-rate-limit');
// Resolve the app root from either the repository root or a nested src/ folder.
// This prevents relative imports/static paths from breaking when a host starts
// server.js from the src directory by mistake.
const ROOT_CANDIDATES = [...new Set([__dirname, path.resolve(__dirname, '..'), process.cwd()])];
const ROOT = ROOT_CANDIDATES.find((candidate) =>
  fs.existsSync(path.join(candidate, 'public', 'index.html'))
) || __dirname;

function loadProjectModule(name) {
  const candidates = [
    path.join(ROOT, 'src', `${name}.js`),
    path.join(ROOT, `${name}.js`),
    path.join(__dirname, 'src', `${name}.js`),
    path.join(__dirname, `${name}.js`)
  ];
  const modulePath = candidates.find((candidate) => fs.existsSync(candidate));
  if (!modulePath) {
    throw new Error(
      `KATHA cannot find ${name}.js. Expected ${name}.js or src/${name}.js inside the project root (${ROOT}). ` +
      'Upload the complete project structure to GitHub, including the src folder.'
    );
  }
  return require(modulePath);
}

const { createDatabase } = loadProjectModule('database');
const { SQLiteSessionStore } = loadProjectModule('session-store');

const app = express();
const db = createDatabase();
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(DATA_DIR, 'uploads');
const PORT = Number(process.env.PORT) || 3000;
const MAX_VIDEO_MB = Math.max(25, Number(process.env.MAX_VIDEO_MB) || 512);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
function loadAdminUsers() {
  const users = [];
  for (let slot = 1; slot <= 3; slot += 1) {
    let email = (process.env[`ADMIN_${slot}_EMAIL`] || '').trim().toLowerCase();
    let password = process.env[`ADMIN_${slot}_PASSWORD`] || '';

    // Backwards compatibility: the original single-admin variables become seat 1.
    if (slot === 1 && !email && !password) {
      email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
      password = process.env.ADMIN_PASSWORD || '';
    }

    if (!email && !password) continue;
    if (!email || !password || password.length < 16) {
      throw new Error(`Admin seat ${slot} must have both an email and a password of at least 16 characters.`);
    }
    if (users.some((user) => user.email === email)) {
      throw new Error(`Admin email addresses must be unique. Duplicate: ${email}`);
    }
    users.push({ email, password, seat: slot });
  }
  if (users.length && !users.some((user) => user.seat === 1)) {
    throw new Error('ADMIN_1_EMAIL and ADMIN_1_PASSWORD are required before enabling additional admin seats.');
  }
  return users;
}

const ADMIN_USERS = loadAdminUsers();

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
app.set('trust proxy', 1);
app.disable('x-powered-by');
if (IS_PRODUCTION && !process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET must be set in production.');
}

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      fontSrc: ["'self'", 'data:'],
      imgSrc: ["'self'", 'data:', 'blob:'],
      mediaSrc: ["'self'", 'blob:'],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      styleSrcAttr: ["'unsafe-inline'"],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"]
    }
  },
  crossOriginEmbedderPolicy: false
}));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

const sessionStore = new SQLiteSessionStore(db);
app.use(session({
  name: 'katha.admin.sid',
  secret: process.env.SESSION_SECRET || (IS_PRODUCTION ? '' : 'local-development-only-change-this-secret'),
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
}));

setInterval(() => sessionStore.cleanup(), 15 * 60 * 1000).unref();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please try again in 15 minutes.' }
});

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'बहुत अधिक प्रयास हुए हैं। कुछ देर बाद फिर कोशिश करें।' }
});

const videoExtensions = new Map([['.mp4', new Set(['video/mp4'])], ['.webm', new Set(['video/webm'])], ['.mov', new Set(['video/quicktime'])], ['.m4v', new Set(['video/x-m4v', 'video/mp4'])]]);
const imageExtensions = new Map([['.jpg', new Set(['image/jpeg'])], ['.jpeg', new Set(['image/jpeg'])], ['.png', new Set(['image/png'])], ['.webp', new Set(['image/webp'])]]);
const storage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, UPLOAD_DIR),
  filename: (_req, file, callback) => {
    const ext = path.extname(file.originalname).toLowerCase();
    callback(null, `${crypto.randomUUID()}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: {
    fileSize: MAX_VIDEO_MB * 1024 * 1024,
    files: 2,
    fields: 12,
    fieldSize: 20 * 1024
  },
  fileFilter: (_req, file, callback) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = file.fieldname === 'video' ? videoExtensions.get(ext) : file.fieldname === 'poster' ? imageExtensions.get(ext) : null;
    if (allowed && allowed.has(file.mimetype)) return callback(null, true);
    return callback(new Error(file.fieldname === 'video'
      ? 'Upload an MP4, WebM, or MOV video.'
      : 'Poster must be a JPG, PNG, or WebP image.'));
  }
});

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

function verifyPassword(password, stored) {
  try {
    const [scheme, saltHex, hashHex] = String(stored || '').split('$');
    if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
    return expected.length > 0 && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function establishSession(req, res, next, account) {
  const regenerate = promisify(req.session.regenerate).bind(req.session);
  regenerate().then(() => {
    req.session[account.role] = account.data;
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    req.session.save((error) => {
      if (error) return next(error);
      res.json({ ok: true, role: account.role, ...account.publicData, csrfToken: req.session.csrfToken });
    });
  }).catch(next);
}

function requireSignedIn(req, res, next) {
  if (req.session?.admin?.email || req.session?.user?.id) return next();
  return res.status(401).json({ error: 'कृपया पहले प्रवेश करें।' });
}

function requireAdmin(req, res, next) {
  if (req.session?.admin?.email && ADMIN_USERS.some((user) => user.email === req.session.admin.email)) return next();
  return res.status(401).json({ error: 'Admin sign-in required.' });
}

function requireCsrf(req, res, next) {
  const supplied = req.get('x-csrf-token') || '';
  const expected = req.session?.csrfToken || '';
  if (expected && safeEqual(supplied, expected)) return next();
  return res.status(403).json({ error: 'Security token expired. Refresh the admin page and try again.' });
}

function cleanText(value, maxLength) {
  return String(value ?? '').trim().slice(0, maxLength);
}

function toBoolean(value) {
  return value === true || value === 'true' || value === '1' || value === 1 || value === 'on';
}

function safeUnlink(filename) {
  if (!filename) return;
  const resolved = path.resolve(UPLOAD_DIR, filename);
  if (!resolved.startsWith(`${path.resolve(UPLOAD_DIR)}${path.sep}`)) return;
  fs.promises.unlink(resolved).catch(() => {});
}

function storyRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    categoryId: row.category_id,
    categoryHindi: row.category_hi,
    categoryEnglish: row.category_en,
    videoUrl: `/media/${encodeURIComponent(row.video_file)}`,
    posterUrl: row.poster_file ? `/media/${encodeURIComponent(row.poster_file)}` : null,
    published: Boolean(row.published),
    featured: Boolean(row.featured),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

const storySelect = `
  SELECT s.*, c.name_hi AS category_hi, c.name_en AS category_en
  FROM stories s JOIN categories c ON c.id = s.category_id
`;

app.get('/healthz', (_req, res) => res.json({ ok: true, service: 'katha' }));
app.get('/api/public/config', (_req, res) => res.json({ maxVideoMb: MAX_VIDEO_MB }));

app.get('/api/public/catalog', (_req, res) => {
  const categories = db.prepare(`
    SELECT c.id, c.name_hi AS nameHi, c.name_en AS nameEn,
      COUNT(s.id) AS storyCount
    FROM categories c
    LEFT JOIN stories s ON s.category_id = c.id AND s.published = 1
    GROUP BY c.id ORDER BY c.is_system DESC, c.name_en COLLATE NOCASE
  `).all();
  const stories = db.prepare(`${storySelect} WHERE s.published = 1 ORDER BY s.featured DESC, s.created_at DESC`)
    .all().map(storyRow);
  res.json({ categories, stories });
});

app.post('/api/admin/login', loginLimiter, (req, res, next) => {
  if (!ADMIN_USERS.length) {
    return res.status(503).json({ error: 'Admin access is not configured. Add at least ADMIN_1_EMAIL and ADMIN_1_PASSWORD in your environment settings.' });
  }
  const email = cleanText(req.body?.email, 254).toLowerCase();
  const password = String(req.body?.password || '');
  let authenticatedAdmin = null;

  // Check all configured seats; never expose whether the email or password was wrong.
  for (const admin of ADMIN_USERS) {
    const emailOK = safeEqual(email, admin.email);
    const passwordOK = safeEqual(password, admin.password);
    if (emailOK && passwordOK) authenticatedAdmin = admin;
  }
  if (!authenticatedAdmin) return res.status(401).json({ error: 'Email or password is incorrect.' });

  const regenerate = promisify(req.session.regenerate).bind(req.session);
  regenerate().then(() => {
    req.session.admin = { email: authenticatedAdmin.email, seat: authenticatedAdmin.seat };
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    req.session.save((error) => {
      if (error) return next(error);
      res.json({ ok: true, email: authenticatedAdmin.email, csrfToken: req.session.csrfToken });
    });
  }).catch(next);
});

// One shared sign-in: configured administrators are recognised first; all other
// registered accounts are treated as regular viewers.
app.post('/api/auth/register', registerLimiter, (req, res, next) => {
  const displayName = cleanText(req.body?.displayName, 60);
  const email = cleanText(req.body?.email, 254).toLowerCase();
  const password = String(req.body?.password || '');
  if (displayName.length < 2) return res.status(400).json({ error: 'कृपया अपना नाम लिखें।' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'कृपया सही ईमेल पता लिखें।' });
  if (password.length < 10 || password.length > 128) return res.status(400).json({ error: 'पासवर्ड कम से कम १० अक्षरों का होना चाहिए।' });
  if (ADMIN_USERS.some((admin) => admin.email === email) || db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
    return res.status(409).json({ error: 'इस ईमेल से पहले ही खाता मौजूद है। प्रवेश करें।' });
  }
  const user = { id: crypto.randomUUID(), displayName, email, passwordHash: hashPassword(password), createdAt: new Date().toISOString() };
  try {
    db.prepare('INSERT INTO users (id, display_name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(user.id, user.displayName, user.email, user.passwordHash, user.createdAt);
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'इस ईमेल से पहले ही खाता मौजूद है। प्रवेश करें।' });
    return next(error);
  }
  establishSession(req, res, next, {
    role: 'user', data: { id: user.id, email: user.email, displayName: user.displayName },
    publicData: { email: user.email, displayName: user.displayName }
  });
});

app.post('/api/auth/login', loginLimiter, (req, res, next) => {
  const email = cleanText(req.body?.email, 254).toLowerCase();
  const password = String(req.body?.password || '');
  const admin = ADMIN_USERS.find((item) => safeEqual(email, item.email) && safeEqual(password, item.password));
  if (admin) {
    return establishSession(req, res, next, {
      role: 'admin', data: { email: admin.email, seat: admin.seat },
      publicData: { email: admin.email, seat: admin.seat }
    });
  }
  const user = db.prepare('SELECT id, display_name AS displayName, email, password_hash AS passwordHash FROM users WHERE email = ?').get(email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return res.status(401).json({ error: 'ईमेल या पासवर्ड सही नहीं है।' });
  }
  establishSession(req, res, next, {
    role: 'user', data: { id: user.id, email: user.email, displayName: user.displayName },
    publicData: { email: user.email, displayName: user.displayName }
  });
});

app.get('/api/auth/me', (req, res) => {
  if (req.session?.admin?.email && ADMIN_USERS.some((item) => item.email === req.session.admin.email)) {
    return res.json({ role: 'admin', email: req.session.admin.email, seat: req.session.admin.seat, csrfToken: req.session.csrfToken });
  }
  if (req.session?.user?.id) {
    return res.json({ role: 'user', email: req.session.user.email, displayName: req.session.user.displayName, csrfToken: req.session.csrfToken });
  }
  return res.status(401).json({ error: 'प्रवेश नहीं हुआ है।' });
});

app.post('/api/auth/logout', requireSignedIn, requireCsrf, (req, res) => {
  req.session.destroy((error) => {
    if (error) return res.status(500).json({ error: 'अभी बाहर नहीं निकल सके।' });
    res.clearCookie('katha.admin.sid', { httpOnly: true, sameSite: 'lax', secure: IS_PRODUCTION });
    res.json({ ok: true });
  });
});

app.get('/api/admin/me', requireAdmin, (req, res) => {
  res.json({ email: req.session.admin.email, csrfToken: req.session.csrfToken });
});

app.post('/api/admin/logout', requireAdmin, requireCsrf, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('katha.admin.sid', { httpOnly: true, sameSite: 'lax', secure: IS_PRODUCTION });
    res.json({ ok: true });
  });
});

app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
  const counts = db.prepare(`
    SELECT COUNT(*) AS total,
      SUM(CASE WHEN published = 1 THEN 1 ELSE 0 END) AS published,
      SUM(CASE WHEN published = 0 THEN 1 ELSE 0 END) AS drafts,
      SUM(CASE WHEN featured = 1 THEN 1 ELSE 0 END) AS featured
    FROM stories
  `).get();
  res.json({
    stats: {
      total: counts.total || 0,
      published: counts.published || 0,
      drafts: counts.drafts || 0,
      featured: counts.featured || 0
    }
  });
});

app.get('/api/admin/catalog', requireAdmin, (req, res) => {
  const categories = db.prepare('SELECT id, name_hi AS nameHi, name_en AS nameEn, is_system AS isSystem FROM categories ORDER BY is_system DESC, name_en COLLATE NOCASE').all()
    .map(item => ({ ...item, isSystem: Boolean(item.isSystem) }));
  const stories = db.prepare(`${storySelect} ORDER BY s.updated_at DESC`).all().map(storyRow);
  res.json({ categories, stories });
});

const parseStoryUpload = upload.fields([{ name: 'video', maxCount: 1 }, { name: 'poster', maxCount: 1 }]);

app.post('/api/admin/stories', requireAdmin, requireCsrf, (req, res, next) => {
  parseStoryUpload(req, res, (uploadError) => {
    if (uploadError) return next(uploadError);
    try {
      const title = cleanText(req.body.title, 120);
      const description = cleanText(req.body.description, 1200);
      const categoryId = cleanText(req.body.categoryId, 80);
      const video = req.files?.video?.[0];
      const poster = req.files?.poster?.[0];
      const category = db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId);
      if (poster && poster.size > 15 * 1024 * 1024) {
        safeUnlink(video?.filename);
        safeUnlink(poster.filename);
        return res.status(400).json({ error: 'Poster images must be 15 MB or smaller.' });
      }
      if (!title || !category || !video) {
        safeUnlink(video?.filename);
        safeUnlink(poster?.filename);
        return res.status(400).json({ error: 'Add a title, choose a category, and upload a video.' });
      }
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO stories (id, title, description, category_id, video_file, poster_file, published, featured, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, title, description, categoryId, video.filename, poster?.filename || null,
        toBoolean(req.body.published) ? 1 : 0, toBoolean(req.body.featured) ? 1 : 0, now, now);
      const row = db.prepare(`${storySelect} WHERE s.id = ?`).get(id);
      res.status(201).json({ story: storyRow(row) });
    } catch (error) {
      safeUnlink(req.files?.video?.[0]?.filename);
      safeUnlink(req.files?.poster?.[0]?.filename);
      next(error);
    }
  });
});

app.put('/api/admin/stories/:id', requireAdmin, requireCsrf, (req, res, next) => {
  parseStoryUpload(req, res, (uploadError) => {
    if (uploadError) return next(uploadError);
    try {
      const existing = db.prepare('SELECT * FROM stories WHERE id = ?').get(req.params.id);
      if (!existing) {
        safeUnlink(req.files?.video?.[0]?.filename);
        safeUnlink(req.files?.poster?.[0]?.filename);
        return res.status(404).json({ error: 'Story not found.' });
      }
      const title = cleanText(req.body.title, 120);
      const description = cleanText(req.body.description, 1200);
      const categoryId = cleanText(req.body.categoryId, 80);
      const category = db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId);
      if (!title || !category) {
        safeUnlink(req.files?.video?.[0]?.filename);
        safeUnlink(req.files?.poster?.[0]?.filename);
        return res.status(400).json({ error: 'Add a title and choose a valid category.' });
      }
      const video = req.files?.video?.[0];
      const poster = req.files?.poster?.[0];
      if (poster && poster.size > 15 * 1024 * 1024) {
        safeUnlink(video?.filename);
        safeUnlink(poster.filename);
        return res.status(400).json({ error: 'Poster images must be 15 MB or smaller.' });
      }
      const removePoster = req.body.removePoster === 'true';
      const nextVideo = video?.filename || existing.video_file;
      const nextPoster = poster?.filename || (removePoster ? null : existing.poster_file);
      db.prepare(`
        UPDATE stories SET title = ?, description = ?, category_id = ?, video_file = ?, poster_file = ?,
          published = ?, featured = ?, updated_at = ? WHERE id = ?
      `).run(title, description, categoryId, nextVideo, nextPoster,
        toBoolean(req.body.published) ? 1 : 0, toBoolean(req.body.featured) ? 1 : 0,
        new Date().toISOString(), req.params.id);
      if (video && video.filename !== existing.video_file) safeUnlink(existing.video_file);
      if ((poster || removePoster) && existing.poster_file && existing.poster_file !== nextPoster) safeUnlink(existing.poster_file);
      const row = db.prepare(`${storySelect} WHERE s.id = ?`).get(req.params.id);
      res.json({ story: storyRow(row) });
    } catch (error) {
      safeUnlink(req.files?.video?.[0]?.filename);
      safeUnlink(req.files?.poster?.[0]?.filename);
      next(error);
    }
  });
});

app.delete('/api/admin/stories/:id', requireAdmin, requireCsrf, (req, res) => {
  const existing = db.prepare('SELECT video_file, poster_file FROM stories WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Story not found.' });
  db.prepare('DELETE FROM stories WHERE id = ?').run(req.params.id);
  safeUnlink(existing.video_file);
  safeUnlink(existing.poster_file);
  res.json({ ok: true });
});

app.post('/api/admin/categories', requireAdmin, requireCsrf, (req, res) => {
  const nameHi = cleanText(req.body.nameHi, 48);
  const nameEn = cleanText(req.body.nameEn, 48);
  if (!nameHi || !nameEn) return res.status(400).json({ error: 'Add both the Hindi and English category names.' });
  const id = `custom-${crypto.randomUUID()}`;
  try {
    db.prepare('INSERT INTO categories (id, name_hi, name_en, is_system, created_at) VALUES (?, ?, ?, 0, ?)')
      .run(id, nameHi, nameEn, new Date().toISOString());
    res.status(201).json({ category: { id, nameHi, nameEn, isSystem: false } });
  } catch {
    res.status(409).json({ error: 'That category could not be added. Try a different name.' });
  }
});

app.delete('/api/admin/categories/:id', requireAdmin, requireCsrf, (req, res) => {
  const category = db.prepare('SELECT id, is_system FROM categories WHERE id = ?').get(req.params.id);
  if (!category) return res.status(404).json({ error: 'Category not found.' });
  if (category.is_system) return res.status(403).json({ error: 'Built-in categories cannot be removed.' });
  const usage = db.prepare('SELECT COUNT(*) AS count FROM stories WHERE category_id = ?').get(req.params.id).count;
  if (usage > 0) return res.status(409).json({ error: 'Move or delete the stories in this category before removing it.' });
  db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// Uploaded files are only served when their story is published, or the requester is signed in as admin.
app.get('/media/:filename', (req, res, next) => {
  const filename = path.basename(req.params.filename);
  const row = db.prepare('SELECT published FROM stories WHERE video_file = ? OR poster_file = ?').get(filename, filename);
  if (!row || (!row.published && !req.session?.admin?.email)) return res.sendStatus(404);
  res.sendFile(filename, { root: UPLOAD_DIR, dotfiles: 'deny' }, (error) => {
    if (error && !res.headersSent) next(error);
  });
});

app.get(['/login', '/register'], (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'auth.html')));
app.get('/admin', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin.html')));
app.get('/admin/', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin.html')));
app.use(express.static(PUBLIC_DIR, { index: 'index.html', maxAge: IS_PRODUCTION ? '1h' : 0 }));

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_SIZE'
      ? `Video is too large. The current upload limit is ${MAX_VIDEO_MB} MB.`
      : error.message;
    return res.status(400).json({ error: message });
  }
  if (error.message?.startsWith('Upload an MP4') || error.message?.startsWith('Poster must')) {
    return res.status(400).json({ error: error.message });
  }
  console.error(error);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

if (!ADMIN_USERS.length) {
  console.warn('Admin is not ready: configure ADMIN_1_EMAIL and ADMIN_1_PASSWORD (16+ characters). Up to three admin accounts are supported.');
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`कथालोक is running on port ${PORT}`);
  if (!ADMIN_USERS.length) console.warn('Set ADMIN_1_EMAIL and ADMIN_1_PASSWORD to enable the admin studio. Up to three separate admin accounts are supported.');
  else console.log(`कथालोक admin seats configured: ${ADMIN_USERS.length}/3`);
});
