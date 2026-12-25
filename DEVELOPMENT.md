# Development Log

## Running module (Personal Running AI)

| Milestone | สถานะ |
|---|---|
| 1. โครงสร้าง, migration 007, API dashboard, เมนู, หน้า Dashboard | เสร็จ |
| 2. อัปโหลดภาพหน้าจอ, OCR (Tesseract.js), ตรวจและแก้ข้อมูล | ยังไม่เริ่ม |
| 3. บันทึกกิจกรรม, ตรวจข้อมูลซ้ำ, ประวัติ, รายละเอียด | ยังไม่เริ่ม |
| 4. ทดสอบความปลอดภัยและ regression รอบสุดท้าย | ยังไม่เริ่ม |

### การทดสอบ Milestone 1
- MariaDB 10.11 (เครื่องจริงใช้ของ XAMPP ให้รัน `npm test` ซ้ำ)
- ก่อนแก้: 82/82 ผ่าน, หลังแก้: 91/91 ผ่าน
- เปิดหน้าเว็บด้วย Chromium ขนาด 1280px และ 390px: ไม่มี console error

### ข้อจำกัดที่ทราบ
- ยังไม่มีทางเพิ่มกิจกรรมจากหน้าเว็บ Dashboard จึงว่างจนกว่าจะทำ Milestone 2-3 เสร็จ
- ตาราง `running_activity_samples`, `running_personal_records`, `running_heart_rate_zones` เลื่อนไป Phase 2
- `database/schema.sql` ไม่มีตาราง Finance และ Running ให้สร้างด้วย `npm run db:init`
