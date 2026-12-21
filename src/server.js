const app = require('./app');
const env = require('./config/env');
const pool = require('./config/database');

const server = app.listen(env.port, env.host, (error) => {
  if (error) {
    console.error(`เปิด server ไม่ได้: ${error.code || error.message}`);
    process.exit(1);
  }
  console.log(`Personal Life Server ทำงานที่ http://${env.host}:${env.port}`);
});

function shutdown() {
  server.close(() => pool.end().finally(() => process.exit(0)));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
