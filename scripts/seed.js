// เติมฐานข้อมูลอาหาร และสร้างบัญชีจาก SEED_USER<n>_* ใน .env (ของที่มีอยู่แล้วจะไม่ถูกแก้)
require('../src/config/env');
const pool = require('../src/config/database');
const authService = require('../src/services/authService');
const { parseRegistration } = require('../src/utils/validators');
const { explain } = require('./dbErrors');
const { seedFoods } = require('./seedFoods');
const { seedExercises } = require('./seedExercises');

async function main() {
  console.log(`เพิ่มอาหารในฐานข้อมูล ${await seedFoods(pool)} รายการ`);

  console.log(`เพิ่มท่าออกกำลังกาย ${await seedExercises(pool)} รายการ`);

  let configured = 0;

  for (let n = 1; process.env[`SEED_USER${n}_USERNAME`]; n += 1) {
    configured += 1;
    const read = (key) => process.env[`SEED_USER${n}_${key}`];
    try {
      const account = parseRegistration({
        username: read('USERNAME'), email: read('EMAIL'), password: read('PASSWORD'),
      });
      await authService.createUser(account);
      console.log(`สร้างบัญชี "${account.username}" แล้ว`);
    } catch (error) {
      if (error.status === 409) {
        console.log(`ข้าม SEED_USER${n}: มีชื่อผู้ใช้หรืออีเมลนี้แล้ว`);
      } else if (error.status === 400) {
        console.error(`SEED_USER${n} ไม่ถูกต้อง: ${Object.values(error.fields).join(', ')}`);
        process.exitCode = 1;
      } else {
        throw error;
      }
    }
  }

  const admin = await authService.ensureAdmin();
  if (admin) console.log(`ตั้ง "${admin}" เป็นผู้ดูแลระบบ`);

  if (!configured) {
    console.log('ไม่ได้ตั้ง SEED_USER1_USERNAME จึงไม่สร้างบัญชี');
  } else {
    console.log('เสร็จแล้ว ให้ลบค่า SEED_USER*_PASSWORD ออกจาก .env');
  }
}

main()
  .catch((error) => {
    console.error(explain(error));
    process.exitCode = 1;
  })
  .finally(() => pool.end());
