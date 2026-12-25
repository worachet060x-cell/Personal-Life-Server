const HttpError = require('../../../utils/httpError');
const { isCalendarDate, addDays } = require('../../../utils/date');

const DEFAULT_DAYS = 90;
const MAX_DAYS = 366;

/** ไม่ส่ง to = วันนี้, ไม่ส่ง from = 90 วันล่าสุด */
function parseRange(query, today) {
  const date = (value, fallback) => {
    if (value === undefined || value === '') return fallback;
    if (!isCalendarDate(value) || value < '2000-01-01' || value > today) {
      throw new HttpError(400, 'วันที่ไม่ถูกต้อง');
    }
    return value;
  };
  const to = date(query.to, today);
  const from = date(query.from, addDays(to, -(DEFAULT_DAYS - 1)));
  if (from > to || from < addDays(to, -(MAX_DAYS - 1))) {
    throw new HttpError(400, `ช่วงวันที่ต้องเรียงจากเก่าไปใหม่ และไม่เกิน ${MAX_DAYS} วัน`);
  }
  return { from, to };
}

module.exports = { parseRange, DEFAULT_DAYS, MAX_DAYS };
