// Running: กิจกรรมวิ่งและสถิติ
// เรียกหลัง requireAuth แล้ว ทุก route จึงต้อง login โดยอัตโนมัติ
const analytics = require('./controllers/analyticsController');

module.exports = function registerRunning(router) {
  router.get('/running/dashboard', analytics.dashboard);
};
