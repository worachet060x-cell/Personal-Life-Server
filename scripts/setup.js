// สร้าง .env (ถ้ายังไม่มี) และเติม SESSION_SECRET แบบสุ่ม โดยไม่เขียนทับค่าที่ตั้งไว้แล้ว
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
const target = path.join(root, '.env');

if (!fs.existsSync(target)) {
  fs.copyFileSync(path.join(root, '.env.example'), target);
  console.log('สร้างไฟล์ .env แล้ว');
}

let content = fs.readFileSync(target, 'utf8');
if (/^SESSION_SECRET=[^\r\n]+/m.test(content)) {
  console.log('มี SESSION_SECRET อยู่แล้ว ไม่ได้เปลี่ยน');
} else {
  const line = `SESSION_SECRET=${crypto.randomBytes(48).toString('hex')}`;
  content = /^SESSION_SECRET=/m.test(content)
    ? content.replace(/^SESSION_SECRET=/m, line)
    : `${content.replace(/\s*$/, '')}\n\n${line}\n`;
  fs.writeFileSync(target, content);
  console.log('สร้าง SESSION_SECRET ใน .env แล้ว');
}
