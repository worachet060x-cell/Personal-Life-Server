// สร้างฐานข้อมูลและตารางจาก database/schema.sql (รันซ้ำได้ ไม่ลบข้อมูลเดิม)
const fs = require('node:fs/promises');
const path = require('node:path');
const mysql = require('mysql2/promise');
const env = require('../src/config/env');
const { explain } = require('./dbErrors');

async function main() {
  const file = path.join(__dirname, '../database/schema.sql');
  const sql = (await fs.readFile(file, 'utf8')).replaceAll('`personal_life_server`', `\`${env.db.database}\``);

  // ยังไม่เลือก database เพราะอาจยังไม่ถูกสร้าง
  const { database, ...server } = env.db;
  const connection = await mysql.createConnection({ ...server, charset: 'utf8mb4', multipleStatements: true });
  try {
    await connection.query(sql);

    // migration ทุกไฟล์เขียนให้รันซ้ำได้ จึงรันทุกครั้งตามลำดับชื่อ
    const folder = path.join(__dirname, '../database/migrations');
    for (const name of (await fs.readdir(folder)).filter((f) => f.endsWith('.sql')).sort()) {
      await connection.query(`USE \`${database}\`;\n${await fs.readFile(path.join(folder, name), 'utf8')}`);
    }
    console.log(`สร้าง schema ในฐานข้อมูล "${database}" เรียบร้อย`);
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(explain(error));
  process.exitCode = 1;
});
