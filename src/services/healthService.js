const pool = require('../config/database');

async function pingDatabase() {
  await pool.query('SELECT 1');
}

module.exports = { pingDatabase };
