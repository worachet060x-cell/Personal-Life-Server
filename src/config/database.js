const mysql = require('mysql2/promise');
const env = require('./env');

const pool = mysql.createPool({
  ...env.db,
  charset: 'utf8mb4',
  timezone: 'Z',              // ตีความ TIMESTAMP ที่อ่านมาเป็น UTC
  dateStrings: ['DATE'],      // คืน DATE เป็น 'YYYY-MM-DD' กันวันเลื่อนจากการแปลง timezone
  waitForConnections: true,
  connectionLimit: 10,
  connectTimeout: 5000,
});

// ทุก connection ใหม่ต้องคุยกับฐานข้อมูลเป็น UTC ให้ตรงกับ timezone: 'Z' ด้านบน
pool.pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+00:00'", (error) => {
    if (error) connection.destroy();
  });
});

module.exports = pool;
