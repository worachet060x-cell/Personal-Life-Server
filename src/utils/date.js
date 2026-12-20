const APP_TIMEZONE = 'Asia/Bangkok';

const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** วันที่ตามปฏิทินไทยในรูปแบบ YYYY-MM-DD ไม่ขึ้นกับ timezone ของเครื่อง server */
function bangkokDate(instant = new Date()) {
  return formatter.format(instant);
}

/** true เมื่อเป็น 'YYYY-MM-DD' ที่มีจริงในปฏิทิน */
function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** เลื่อนวันที่ 'YYYY-MM-DD' ไปข้างหน้า (หรือถอยหลังถ้าติดลบ) */
function addDays(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

module.exports = { APP_TIMEZONE, bangkokDate, isCalendarDate, addDays };
