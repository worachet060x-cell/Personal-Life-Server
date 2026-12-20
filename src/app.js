const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const env = require('./config/env');
const routes = require('./routes');
const { apiLimiter } = require('./middleware/rateLimits');
const { apiNotFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

// cloudflared รันบนเครื่องเดียวกันแล้วส่งต่อเข้ามา: เชื่อ X-Forwarded-* เฉพาะจาก loopback
// เพื่อให้รู้ว่าเป็น https และได้ IP จริงของผู้ใช้สำหรับ rate limit
app.set('trust proxy', 'loopback');

app.use(helmet({
  // ตอนพัฒนาใช้ http (รวมถึงเปิดจากมือถือในวง LAN) จึงห้ามบังคับอัปเกรดเป็น https
  contentSecurityPolicy: {
    directives: { upgradeInsecureRequests: env.isProduction ? [] : null },
  },
  strictTransportSecurity: env.isProduction,
}));

app.use('/api', apiLimiter);
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store'); // ข้อมูลส่วนตัวห้ามถูก cache
  next();
});
app.use('/api', express.json({ limit: '100kb' }));
app.use('/api', routes);
app.use('/api', apiNotFound);

app.get('/vendor/lucide.js', (req, res) => {
  res.sendFile(path.join(__dirname, '../node_modules/lucide/dist/umd/lucide.min.js'), { maxAge: '1d' });
});
app.get('/vendor/chart.js', (req, res) => {
  res.sendFile(path.join(__dirname, '../node_modules/chart.js/dist/chart.umd.min.js'), { maxAge: '1d' });
});
app.use(express.static(path.join(__dirname, '../public')));

app.use(errorHandler);

module.exports = app;
