const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const defaultCategories = [
  ['inspiration', 'प्रेरणा', 'Inspiration'],
  ['history', 'इतिहास', 'History'],
  ['science', 'विज्ञान', 'Science'],
  ['society', 'समाज', 'Society'],
  ['culture', 'संस्कृति', 'Culture'],
  ['money', 'अर्थव्यवस्था', 'Money & Economy'],
  ['environment', 'पर्यावरण', 'Environment'],
  ['life-skills', 'जीवन कौशल', 'Life Skills'],
  ['wellbeing', 'स्वस्थ जीवन', 'Wellbeing'],
  ['civic', 'नागरिक ज्ञान', 'Civic Knowledge']
];

function createDatabase() {
  const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = process.env.DATABASE_PATH || path.join(dataDir, 'katha.sqlite');
  const db = new Database(dbPath);

  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  db.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name_hi TEXT NOT NULL,
      name_en TEXT NOT NULL,
      is_system INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stories (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category_id TEXT NOT NULL,
      video_file TEXT NOT NULL,
      poster_file TEXT,
      published INTEGER NOT NULL DEFAULT 0,
      featured INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_stories_public ON stories(published, featured, created_at);
    CREATE INDEX IF NOT EXISTS idx_stories_category ON stories(category_id);

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email COLLATE NOCASE);

    CREATE TABLE IF NOT EXISTS sessions (
      sid TEXT PRIMARY KEY,
      session_json TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
  `);

  const insertCategory = db.prepare(`
    INSERT OR IGNORE INTO categories (id, name_hi, name_en, is_system, created_at)
    VALUES (?, ?, ?, 1, ?)
  `);
  const now = new Date().toISOString();
  const seed = db.transaction(() => {
    for (const category of defaultCategories) {
      insertCategory.run(category[0], category[1], category[2], now);
    }
  });
  seed();

  return db;
}

module.exports = { createDatabase };
