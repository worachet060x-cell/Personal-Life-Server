const HttpError = require('./httpError');
const { bangkokDate } = require('./date');

const GENDERS = ['male', 'female'];
const ACTIVITY_LEVELS = ['sedentary', 'light', 'moderate', 'active', 'very_active'];
const FITNESS_GOALS = ['lose_weight', 'maintain_weight', 'gain_weight', 'build_muscle'];

const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_BYTES = 72; // bcrypt อ่านแค่ 72 byte แรก (ภาษาไทย 1 ตัว = 3 byte)

/** id จาก URL: ไม่ใช่เลขจำนวนเต็มบวก = 404 */
function parseId(value) {
  if (!/^[1-9]\d{0,9}$/.test(value)) throw new HttpError(404, 'ไม่พบข้อมูล');
  return Number(value);
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');

function throwIfInvalid(fields) {
  if (Object.keys(fields).length) throw new HttpError(400, 'ข้อมูลไม่ถูกต้อง', fields);
}

function passwordProblem(password) {
  if (typeof password !== 'string' || [...password].length < MIN_PASSWORD_LENGTH) {
    return `รหัสผ่านต้องมีอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัวอักษร`;
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) return 'รหัสผ่านยาวเกินไป';
  return null;
}

function parseRegistration(body) {
  const username = text(body.username);
  const email = text(body.email).toLowerCase();
  const fields = {};

  // ห้ามมี @ ใน username เพื่อไม่ให้สับสนกับ email ตอน login
  if (!/^[A-Za-z0-9_.]{3,30}$/.test(username)) {
    fields.username = 'ใช้ a-z, 0-9, _ หรือ . ความยาว 3-30 ตัว';
  }
  if (email.length > 191 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fields.email = 'อีเมลไม่ถูกต้อง';
  const problem = passwordProblem(body.password);
  if (problem) fields.password = problem;

  throwIfInvalid(fields);
  return { username, email, password: body.password };
}

function parseLogin(body) {
  const identifier = text(body.identifier);
  const { password } = body;
  if (!identifier || identifier.length > 191 || typeof password !== 'string' || !password || password.length > 200) {
    throw new HttpError(400, 'กรุณากรอกชื่อผู้ใช้หรืออีเมล และรหัสผ่าน');
  }
  return { identifier, password };
}

function parsePasswordChange(body) {
  const fields = {};
  if (typeof body.currentPassword !== 'string' || !body.currentPassword || body.currentPassword.length > 200) {
    fields.currentPassword = 'กรุณากรอกรหัสผ่านปัจจุบัน';
  }
  const problem = passwordProblem(body.newPassword);
  if (problem) fields.newPassword = problem;
  else if (body.newPassword === body.currentPassword) fields.newPassword = 'ต้องไม่ซ้ำกับรหัสเดิม';

  throwIfInvalid(fields);
  return { currentPassword: body.currentPassword, newPassword: body.newPassword };
}

/** ผู้ดูแลเพิ่มสมาชิก: กติกาเดียวกับสมัครเอง + ชื่อที่แสดง (ไม่บังคับ) ช่องอื่นเช่น role ถูกทิ้ง */
function parseNewMember(body) {
  const fullName = text(body.full_name);
  const fields = {};
  let account;
  try {
    account = parseRegistration(body);
  } catch (error) {
    Object.assign(fields, error.fields);
  }
  if ([...fullName].length > 100) fields.full_name = 'ไม่เกิน 100 ตัวอักษร';
  throwIfInvalid(fields);
  return { ...account, fullName: fullName || null };
}

function parsePasswordReset(body) {
  const problem = passwordProblem(body.password);
  throwIfInvalid(problem ? { password: problem } : {});
  return body.password;
}

function parseNumber(value, min, max) {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  if (typeof value === 'string' && !value.trim()) return undefined; // ช่องว่างต้องไม่กลายเป็น 0
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) return undefined;
  return Math.round(number * 100) / 100;
}

function parseBirthDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  // กันวันที่ไม่มีจริง เช่น 2000-02-30
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return undefined;
  return value >= '1900-01-01' && value <= bangkokDate() ? value : undefined;
}

const oneOf = (list) => (value) => (list.includes(value) ? value : undefined);

// ช่องที่แก้ได้ใน profile: ช่องอื่นที่ส่งมา (เช่น user_id) ถูกทิ้งทั้งหมด
const PROFILE_RULES = {
  full_name: [(v) => (typeof v === 'string' && [...v.trim()].length <= 100 ? v.trim() : undefined), 'ไม่เกิน 100 ตัวอักษร'],
  gender: [oneOf(GENDERS), 'ตัวเลือกไม่ถูกต้อง'],
  date_of_birth: [parseBirthDate, 'วันเกิดไม่ถูกต้อง'],
  height_cm: [(v) => parseNumber(v, 50, 280), 'ใส่ 50-280 ซม.'],
  target_weight_kg: [(v) => parseNumber(v, 20, 400), 'ใส่ 20-400 กก.'],
  activity_level: [oneOf(ACTIVITY_LEVELS), 'ตัวเลือกไม่ถูกต้อง'],
  fitness_goal: [oneOf(FITNESS_GOALS), 'ตัวเลือกไม่ถูกต้อง'],
};

/** คืนเฉพาะช่องที่ส่งมา; ค่าว่างหรือ null = ล้างค่า */
function parseProfile(body) {
  const profile = {};
  const fields = {};

  for (const [name, [parse, message]] of Object.entries(PROFILE_RULES)) {
    if (!Object.hasOwn(body, name)) continue;
    const raw = body[name];
    if (raw === null || raw === '') {
      profile[name] = null;
      continue;
    }
    const value = parse(raw);
    if (value === undefined) fields[name] = message;
    else profile[name] = value === '' ? null : value;
  }

  let currentWeight;
  const rawWeight = body.current_weight_kg;
  if (rawWeight !== undefined && rawWeight !== null && rawWeight !== '') {
    currentWeight = parseNumber(rawWeight, 20, 400);
    if (currentWeight === undefined) fields.current_weight_kg = 'ใส่ 20-400 กก.';
  }

  throwIfInvalid(fields);
  return { profile, currentWeight };
}

module.exports = {
  parseRegistration, parseLogin, parsePasswordChange, parseProfile, parseNewMember, parsePasswordReset,
  parseNumber, throwIfInvalid, text, parseId,
};
