// การคำนวณทั้งหมดเป็นค่าประมาณสำหรับผู้ใหญ่ ไม่ใช่คำแนะนำทางการแพทย์
const { bangkokDate } = require('../../../utils/date');

const ACTIVITY_FACTORS = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, very_active: 1.9 };

// ค่าตั้งต้นต่อเป้าหมาย: ปรับพลังงานจาก TDEE, โปรตีน g ต่อน้ำหนัก 1 kg, สัดส่วนพลังงานจากไขมัน
const GOAL_PLANS = {
  lose_weight: { adjust: (tdee) => -Math.min(500, tdee * 0.2), protein: 1.8, fatShare: 0.25 },
  maintain_weight: { adjust: () => 0, protein: 1.4, fatShare: 0.3 },
  gain_weight: { adjust: () => 400, protein: 1.6, fatShare: 0.3 },
  build_muscle: { adjust: () => 250, protein: 1.8, fatShare: 0.25 },
};

// ไม่แนะนำพลังงานต่ำกว่านี้โดยไม่มีผู้เชี่ยวชาญดูแล
const MIN_CALORIES = { female: 1200, male: 1500 };

const REQUIRED = {
  gender: 'เพศ',
  date_of_birth: 'วันเกิด',
  height_cm: 'ส่วนสูง',
  current_weight_kg: 'น้ำหนักปัจจุบัน',
  activity_level: 'ระดับกิจกรรม',
  fitness_goal: 'เป้าหมาย',
};

const roundTo = (value, step) => Math.round(value / step) * step;

function ageOn(dateOfBirth, today = bangkokDate()) {
  const years = Number(today.slice(0, 4)) - Number(dateOfBirth.slice(0, 4));
  return today.slice(5) < dateOfBirth.slice(5) ? years - 1 : years;
}

const bmiOf = (weightKg, heightCm) => weightKg / (heightCm / 100) ** 2;

// เกณฑ์สำหรับประชากรเอเชียที่ใช้ในไทย
function bmiCategory(bmi) {
  if (bmi < 18.5) return 'น้ำหนักน้อย';
  if (bmi < 23) return 'ปกติ';
  if (bmi < 25) return 'น้ำหนักเกิน';
  if (bmi < 30) return 'อ้วนระดับ 1';
  return 'อ้วนระดับ 2';
}

/** Mifflin-St Jeor */
function bmrOf({ gender, weightKg, heightCm, age }) {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (gender === 'male' ? 5 : -161);
}

function calculate(profile, today = bangkokDate()) {
  const result = { missing: [], bmi: null, bmi_category: null, age: null, bmr: null, tdee: null, recommended: null, notes: [] };
  result.missing = Object.entries(REQUIRED).filter(([key]) => !profile[key]).map(([, label]) => label);

  const { height_cm: heightCm, current_weight_kg: weightKg, date_of_birth: born } = profile;
  if (born) result.age = ageOn(born, today);

  // เกณฑ์ BMI และสูตรด้านล่างใช้กับผู้ใหญ่เท่านั้น
  if (result.age !== null && result.age < 18) {
    result.notes.push('สูตรนี้ใช้กับผู้ที่อายุ 18 ปีขึ้นไป จึงไม่คำนวณเป้าหมายให้');
    return result;
  }
  if (heightCm && weightKg) {
    const bmi = bmiOf(weightKg, heightCm);
    result.bmi = Math.round(bmi * 10) / 10;
    result.bmi_category = bmiCategory(bmi);
  }
  if (result.missing.length) return result;

  const bmr = bmrOf({ gender: profile.gender, weightKg, heightCm, age: result.age });
  const tdee = bmr * ACTIVITY_FACTORS[profile.activity_level];
  result.bmr = Math.round(bmr);
  result.tdee = Math.round(tdee);

  const plan = GOAL_PLANS[profile.fitness_goal];
  let calories = roundTo(tdee + plan.adjust(tdee), 10);
  const floor = MIN_CALORIES[profile.gender];
  if (calories < floor) {
    calories = floor;
    result.notes.push(`ปรับขึ้นเป็นขั้นต่ำ ${floor} kcal ต่ำกว่านี้ควรมีแพทย์หรือนักกำหนดอาหารดูแล`);
  }

  const target = profile.target_weight_kg;
  if (target && bmiOf(target, heightCm) < 18.5) {
    result.notes.push('น้ำหนักเป้าหมายต่ำกว่าเกณฑ์ปกติของส่วนสูงนี้ ควรปรึกษาแพทย์ก่อน');
  }

  // โปรตีนไม่เกิน 35% ของพลังงาน ที่เหลือหลังหักโปรตีนและไขมันเป็นคาร์บ
  const protein = Math.round(Math.min(weightKg * plan.protein, (calories * 0.35) / 4));
  const fat = Math.round((calories * plan.fatShare) / 9);
  result.recommended = {
    calories_kcal: calories,
    protein_g: protein,
    fat_g: fat,
    carbs_g: Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4)),
    water_ml: Math.min(4000, Math.max(1500, roundTo(weightKg * 33, 50))),
  };
  return result;
}

module.exports = { calculate, ageOn, bmrOf, bmiCategory };
