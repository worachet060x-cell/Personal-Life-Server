# Development Log

## Running module (Personal Running AI)

| Milestone | สถานะ |
|---|---|
| 1. โครงสร้าง, migration 007, API dashboard, เมนู, หน้า Dashboard | เสร็จ |
| 2. อัปโหลดภาพหน้าจอ, OCR (Tesseract.js), ตรวจและแก้ข้อมูล | เสร็จ (ยังไม่บันทึกกิจกรรม) |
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

### Milestone 2: อัปโหลด + OCR + หน้าตรวจ
- API: `POST /api/running/uploads` (ภาพดิบทีละไฟล์ `?import_id=` เพื่อรวมหลายภาพ), `POST /api/running/ocr`, `GET|DELETE /api/running/imports/:id`, `GET|DELETE /api/running/images/:id`
- ภาพเก็บที่ `storage/running/` (หรือ `RUNNING_STORAGE_DIR`) ชื่อสุ่ม, ตรวจ magic bytes + decode ด้วย sharp, เข้ารหัสใหม่ (ตัด EXIF/GPS), เสิร์ฟผ่าน API ที่ตรวจเจ้าของเท่านั้น
- OCR: Tesseract.js ในเครื่อง ไฟล์ภาษาจาก `@tesseract.js-data/eng|tha` (ออฟไลน์), ค่าเริ่มต้น `eng`, ตั้ง `RUNNING_OCR_LANGS=eng+tha` เพื่อเพิ่มไทย; preprocess: ขยาย/ขาวดำ/กลับสีโหมดมืด/normalise/sharpen
- ผล OCR อยู่ใน `running_import_logs.extracted` สถานะ `review` ยังไม่สร้างกิจกรรมจนกว่าจะยืนยัน (Milestone 3)
- ทดสอบ: `tests/running-import.test.js` 17 เคส (parser, อัปโหลด/ไฟล์ปลอม/ขนาด/จำนวน, OCR จริงและจำลอง, ยกเลิก, แยกบัญชี, CSRF, ไฟล์กำพร้า)
- ผล: running + finance + app + hardening 45/45 ผ่าน; `workout.test.js` ล้ม 10 เคสทั้งก่อนและหลังแก้ (ตรวจบน feature/finance-images แล้ว) ไม่เกี่ยวกับ Running

### ข้อจำกัด Milestone 2
- ยังไม่มีปุ่มยืนยันบันทึก (Milestone 3); ค่าที่แก้ในฟอร์มอยู่ฝั่งเบราว์เซอร์ (`collectDraft()` รอใช้) รีเฟรชหน้าแล้วหาย
- ยังไม่แก้ภาพเอียง (ใช้เฉพาะ EXIF) และไม่ทำ threshold
- parser ทดสอบกับภาพจำลองและข้อความตัวอย่าง ยังไม่เคยทดสอบกับภาพ Huawei Health จริง: ชื่อช่อง/เลย์เอาต์ lap อาจต้องปรับ
- การนำเข้าที่ผู้ใช้ปิดหน้าโดยไม่ยกเลิกจะค้างภาพบนดิสก์ (ควรมีตัวล้างอัตโนมัติใน Milestone 3-4)
- ไม่ได้เปิดหน้าเว็บทดสอบด้วยเบราว์เซอร์ในรอบนี้ ตรวจเฉพาะ syntax ของ JS และ API
