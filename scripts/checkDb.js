// ตรวจการเชื่อมต่อและยืนยันว่าตารางครบ
const pool = require('../src/config/database');
const env = require('../src/config/env');
const { explain } = require('./dbErrors');

const TABLES = [
  'users', 'user_profiles', 'nutrition_goals', 'food_items',
  'food_favorites', 'food_logs', 'water_logs', 'body_metrics', 'sessions',
];

async function main() {
  const [[info]] = await pool.query(
    'SELECT VERSION() AS version, @@session.time_zone AS tz, @@character_set_connection AS charset',
  );
  console.log(`เชื่อมต่อสำเร็จ: ${env.db.host}:${env.db.port} (server ${info.version})`);
  console.log(`charset=${info.charset} session time_zone=${info.tz}`);

  const [rows] = await pool.query(
    'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ?',
    [env.db.database],
  );
  const found = new Set(rows.map((row) => row.name.toLowerCase()));
  const missing = TABLES.filter((table) => !found.has(table));

  if (missing.length) {
    console.error(`ตารางที่ยังขาด: ${missing.join(', ')} (รัน npm run db:init)`);
    process.exitCode = 1;
  } else {
    console.log(`ตารางครบ ${TABLES.length}/${TABLES.length}`);
  }
}

main()
  .catch((error) => {
    console.error(explain(error));
    process.exitCode = 1;
  })
  .finally(() => pool.end());
