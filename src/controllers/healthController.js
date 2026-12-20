const healthService = require('../services/healthService');
const { APP_TIMEZONE, bangkokDate } = require('../utils/date');

// endpoint สาธารณะ: บอกแค่สถานะ ไม่เปิดเผยรายละเอียดฐานข้อมูล
async function getHealth(req, res) {
  let database = 'up';
  try {
    await healthService.pingDatabase();
  } catch (error) {
    database = 'down';
    console.error('Health check: database error', error.code || error.message);
  }

  res.status(database === 'up' ? 200 : 503).json({
    status: database === 'up' ? 'ok' : 'degraded',
    database,
    date: bangkokDate(),
    timezone: APP_TIMEZONE,
  });
}

module.exports = { getHealth };
