const { addDays } = require('../../../utils/date');

const pad = (value) => String(value).padStart(2, '0');
const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate(); // month: 1-12

/**
 * วันครบรอบถัดจาก date
 * - weekly: +7 วัน
 * - monthly/yearly: ยึด anchorDay เสมอ ถ้าเดือนนั้นสั้นกว่าให้เป็นวันสุดท้ายของเดือน
 *   (31 ม.ค. -> 28 ก.พ. -> 31 มี.ค. ไม่ใช่ลื่นไปเป็น 28 ทุกเดือนหลังจากนั้น)
 */
function nextOccurrence(date, frequency, anchorDay) {
  if (frequency === 'weekly') return addDays(date, 7);
  let [year, month] = date.split('-').map(Number);
  if (frequency === 'monthly') {
    month += 1;
    if (month > 12) { month = 1; year += 1; }
  } else {
    year += 1;
  }
  return `${year}-${pad(month)}-${pad(Math.min(anchorDay, daysInMonth(year, month)))}`;
}

/** ค่าเฉลี่ยต่อเดือนของยอดที่เกิดซ้ำ (ใช้สรุปว่าภาระประจำเดือนละเท่าไร) */
function monthlyEquivalent(amount, frequency) {
  const factor = { weekly: 52 / 12, monthly: 1, yearly: 1 / 12 }[frequency];
  return Math.round(amount * factor * 100) / 100;
}

module.exports = { nextOccurrence, monthlyEquivalent };
