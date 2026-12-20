// เก็บ session ใน MySQL เพื่อให้ restart server แล้วยัง login อยู่
const { Store } = require('express-session');
const pool = require('../config/database');

const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

function expiryOf(session) {
  const expires = session.cookie?.expires;
  return expires ? new Date(expires).getTime() : Date.now() + 24 * 60 * 60 * 1000;
}

// แปลง promise ให้เป็น callback ตามสัญญาของ express-session
function settle(promise, callback = () => {}) {
  promise.then((value) => callback(null, value), (error) => callback(error));
}

class MysqlSessionStore extends Store {
  constructor() {
    super();
    this.cleanup = setInterval(() => {
      pool.execute('DELETE FROM sessions WHERE expires_at < ?', [Date.now()])
        .catch((error) => console.error('Session cleanup:', error.code || error.message));
    }, CLEANUP_INTERVAL_MS);
    this.cleanup.unref();
  }

  get(sid, callback) {
    settle(pool.execute('SELECT data FROM sessions WHERE sid = ? AND expires_at > ?', [sid, Date.now()])
      .then(([rows]) => (rows.length ? JSON.parse(rows[0].data) : null)), callback);
  }

  set(sid, session, callback) {
    settle(pool.execute(
      `INSERT INTO sessions (sid, user_id, data, expires_at) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), data = VALUES(data), expires_at = VALUES(expires_at)`,
      [sid, session.userId ?? null, JSON.stringify(session), expiryOf(session)],
    ), callback);
  }

  touch(sid, session, callback) {
    settle(pool.execute('UPDATE sessions SET expires_at = ? WHERE sid = ?', [expiryOf(session), sid]), callback);
  }

  destroy(sid, callback) {
    settle(pool.execute('DELETE FROM sessions WHERE sid = ?', [sid]), callback);
  }
}

module.exports = MysqlSessionStore;
