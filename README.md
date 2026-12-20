# Smart Fitness

Web Application ติดตามแคลอรี่ โภชนาการ และสุขภาพส่วนบุคคล
(Node.js + Express + MySQL/MariaDB จาก XAMPP, Frontend เป็น HTML/CSS/Vanilla JS)

สถานะ: ครบ Phase 1-6 + ระบบ Admin + **Workout Planner** (แผนซ้อม, บันทึกเซ็ต/ครั้ง/น้ำหนัก, ตัวจับเวลาพัก, ปฏิทิน, PR)

## อัปเกรดจากเวอร์ชันก่อน
แตกไฟล์ทับโฟลเดอร์เดิม (`.env` ไม่ถูกทับ) แล้วรันตามลำดับ ข้อมูลเดิมไม่หาย

```bash
npm install
npm run db:init     # จำเป็น: มี migration ใหม่
npm run db:seed     # เติมอาหาร บัญชีเดิมไม่ถูกแก้
npm start
```

## สิ่งที่ต้องมี
- Node.js 20 ขึ้นไป
- XAMPP (MySQL/MariaDB และ phpMyAdmin)

## ติดตั้ง
1. เปิด XAMPP Control Panel แล้วกด **Start** ที่ **MySQL** (และ **Apache** ถ้าจะใช้ phpMyAdmin)
2. ติดตั้ง package และสร้าง `.env` พร้อม `SESSION_SECRET`

   ```bash
   npm install
   npm run setup
   ```
3. สร้างฐานข้อมูลและตรวจการเชื่อมต่อ (อัปเกรดจาก Phase 1 ก็รันคำสั่งเดียวกัน ข้อมูลเดิมไม่หาย)

   ```bash
   npm run db:init
   npm run db:check
   ```
4. เติมฐานข้อมูลอาหารและสร้างบัญชี 2 คน: เปิด `.env` กรอก `SEED_USER1_*` และ `SEED_USER2_*` (รหัสผ่านอย่างน้อย 10 ตัว) แล้วรัน

   ```bash
   npm run db:seed
   ```
   เสร็จแล้ว **ลบรหัสผ่านออกจาก `.env`** แต่ละคนเปลี่ยนรหัสเองได้ที่ Settings
5. รัน

   ```bash
   npm start       # ใช้งานปกติ
   npm run dev     # พัฒนา (restart อัตโนมัติ)
   ```
   เปิด http://127.0.0.1:3000

อีกวิธีสร้างตาราง: เปิด http://localhost/phpmyadmin → Import → เลือก `database/schema.sql`

## ใช้จากมือถือในบ้าน
ตั้ง `HOST=0.0.0.0` ใน `.env` แล้วเปิด `http://<IP ของคอม>:3000` (ดู IP ด้วย `ipconfig`; ถ้า Windows ถามเรื่อง Firewall ให้อนุญาตเฉพาะ Private network)
การเชื่อมต่อแบบนี้ไม่เข้ารหัส ใช้เฉพาะ Wi-Fi ที่ไว้ใจ

## ใช้จากนอกบ้านผ่าน Cloudflare (เป็นครั้งคราว)
ใช้ [Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) ได้โดยไม่ต้องมีโดเมน ต้องใช้ `cloudflared` 2026.9.2 ขึ้นไปจึงจะล็อกด้วยอีเมลได้

```bash
winget install --id Cloudflare.cloudflared      # ติดตั้งครั้งเดียว (Windows)
npm start                                        # หน้าต่างที่ 1
cloudflared tunnel --url http://127.0.0.1:3000 --allowed-mail "you@example.com,partner@example.com"   # หน้าต่างที่ 2
```
- เปลี่ยนอีเมลในคำสั่งเป็นของจริง ผู้เข้าต้องยืนยันด้วยรหัสที่ส่งเข้าอีเมลก่อน แล้วจึงเจอหน้า Login ของแอป
- **ใส่ `--allowed-mail` เสมอ** ไม่เช่นนั้นใครมีลิงก์ก็เปิดหน้า Login ได้
- ลิงก์ `trycloudflare.com` เปลี่ยนทุกครั้ง ต้อง login แอปใหม่ ใช้เสร็จกด `Ctrl+C` ปิด tunnel
- คอมต้องเปิดอยู่และไม่ sleep
- Quick Tunnel ไม่รับประกันความเสถียร ถ้าอยากได้ลิงก์ถาวรต้องมีโดเมนและสร้าง named tunnel
- ก่อนเปิดออกอินเทอร์เน็ต: `ALLOW_REGISTRATION=false`, ใช้รหัสผ่านที่ไม่ซ้ำที่อื่น และอย่าเปิด phpMyAdmin (port 80) ผ่าน tunnel

## การเชื่อมต่อ Node.js กับ MySQL ของ XAMPP
XAMPP รัน MariaDB ที่ `127.0.0.1:3306` ฝั่ง Node ใช้ `mysql2` สร้าง connection pool
(`src/config/database.js`) โดยอ่านค่าจาก `.env` ส่วน Apache ไม่เกี่ยวกับตัวแอป ใช้แค่เปิด phpMyAdmin

### แนะนำ: สร้างผู้ใช้ฐานข้อมูลแยก แทน root ที่ไม่มีรหัสผ่าน
รันในแท็บ SQL ของ phpMyAdmin (เปลี่ยนรหัสผ่านเป็นของคุณเอง)

```sql
CREATE USER 'smart_fitness'@'localhost' IDENTIFIED BY 'ตั้งรหัสผ่านของคุณ';
CREATE USER 'smart_fitness'@'127.0.0.1' IDENTIFIED BY 'ตั้งรหัสผ่านของคุณ';
GRANT ALL PRIVILEGES ON smart_fitness.* TO 'smart_fitness'@'localhost';
GRANT ALL PRIVILEGES ON smart_fitness.* TO 'smart_fitness'@'127.0.0.1';
```
แล้วแก้ `DB_USER` และ `DB_PASSWORD` ใน `.env`

## แก้ปัญหา
| อาการ | วิธีแก้ |
|---|---|
| `ECONNREFUSED` | MySQL ใน XAMPP ยังไม่ Start หรือใช้ port อื่น (ดู port ใน Control Panel แล้วแก้ `DB_PORT`) |
| `ER_ACCESS_DENIED_ERROR` | ตรวจ `DB_USER` / `DB_PASSWORD` |
| MySQL ใน XAMPP Start ไม่ได้ | มักมี MySQL อีกตัวใช้ port 3306 อยู่ ให้ปิดตัวนั้นหรือเปลี่ยน port |
| `EADDRINUSE` | port 3000 ถูกใช้อยู่ แก้ `PORT` |
| ยังไม่มี `SESSION_SECRET` | รัน `npm run setup` |
| "ลองหลายครั้งเกินไป" | ใส่รหัสผิดบ่อย รอ 15-60 นาที หรือ restart server |
| ลืมรหัสผ่าน | ยังไม่มีระบบรีเซ็ต ให้แจ้งเพื่อเพิ่มคำสั่งรีเซ็ต |

## คำสั่ง
| คำสั่ง | ทำอะไร |
|---|---|
| `npm start` / `npm run dev` | รัน server |
| `npm run setup` | สร้าง `.env` และ `SESSION_SECRET` |
| `npm run db:seed` | เติมอาหารตัวอย่าง และสร้างบัญชีเริ่มต้นจาก `.env` (ถ้ากรอกไว้) |
| `npm run db:init` | สร้างฐานข้อมูลและตาราง (ไม่ลบข้อมูลเดิม) |
| `npm run db:check` | ตรวจการเชื่อมต่อและตาราง |
| `npm test` | ทดสอบ (ต้องเปิด MySQL และรัน `db:init` แล้ว; ข้อมูลทดสอบถูกลบหรือ rollback หลังจบ) |

## ข้อมูลอาหาร
อยู่ใน `database/seeds/foods.json` เป็นค่าประมาณ
- เมนูจานเดียว: กรมอนามัย รายงานการศึกษาวิจัย พ.ศ. 2551
- อาหารพื้นฐาน: ค่าอ้างอิงทั่วไปโดยประมาณ ถ้ามีฉลากให้ใช้ค่าบนฉลาก

## การคำนวณเป้าหมาย
ค่าประมาณสำหรับผู้ใหญ่ ไม่ใช่คำแนะนำทางการแพทย์ (`src/services/calculationService.js`)
- BMR: Mifflin-St Jeor ; TDEE = BMR x ตัวคูณกิจกรรม (1.2 - 1.9)
- พลังงาน: ลดน้ำหนัก -20% แต่ไม่เกิน 500 kcal, รักษา = TDEE, เพิ่มน้ำหนัก +400, สร้างกล้าม +250
- ขั้นต่ำที่แนะนำ: หญิง 1200, ชาย 1500 kcal
- โปรตีน 1.4 - 1.8 g/kg (ไม่เกิน 35% ของพลังงาน), ไขมัน 25 - 30%, ที่เหลือเป็นคาร์บ
- น้ำ ประมาณ 33 ml/kg (1500 - 4000 ml)
- BMI ใช้เกณฑ์คนเอเชีย

## Workout Planner
- **ท่าออกกำลังกาย:** มีท่ากลาง 35 ท่า (`npm run db:seed`) เพิ่มท่าของตัวเองได้ ท่าของใครของมัน
- **แผนซ้อม:** สร้างแผนหลายวัน (เช่น Push/Pull/Legs) กำหนดเซ็ต ครั้ง (เช่น 8-12) และเวลาพักต่อท่า
- **บันทึกการซ้อม:** เริ่มจากแผนหรือเลือกท่าเอง กรอกน้ำหนัก/ครั้งต่อเซ็ต กดไอคอนนาฬิกาเพื่อจับเวลาพัก
- **ประวัติและสถิติ:** ปฏิทินรายเดือน, แก้ไข/ลบการซ้อม, สถิติส่วนตัว (PR) และ 1RM โดยประมาณ
- **Analytics การซ้อม:** ในหน้า Analytics (ใช้ช่วง 7/30/90/กำหนดเองเดียวกัน) ดูจำนวนครั้งที่ซ้อม วอลุ่ม ความสม่ำเสมอรายสัปดาห์ เซ็ตแยกกลุ่มกล้ามเนื้อ พัฒนาการรายท่า (1RM โดยประมาณ / น้ำหนักสูงสุด / วอลุ่ม) และท่าที่ซ้อมบ่อย
- ระบบไม่คำนวณหรือหักแคลอรี่จากการออกกำลังกาย

## ระบบผู้ดูแล (Admin)
- บัญชีแรกที่สร้างด้วย `npm run db:seed` จะเป็น admin อัตโนมัติ เมนู **Members** จะโผล่ที่ sidebar
- เพิ่มสมาชิก, ตั้งรหัสใหม่ให้, ปิด/เปิดบัญชีได้ที่หน้า Members (ข้อมูลสมาชิกที่ปิดยังอยู่)
- สมาชิกที่ admin ตั้งรหัสให้ต้องตั้งรหัสใหม่เองตอนเข้าครั้งแรก admin ไม่เห็นข้อมูลอาหาร/สุขภาพของใคร
- ลืมรหัส admin หรือไม่มี admin: `npm run user:reset -- ชื่อผู้ใช้` (ได้รหัสชั่วคราว) / `npm run user:admin -- ชื่อผู้ใช้`

## วิธีคิดสถิติ
- ค่าเฉลี่ยคิดเฉพาะวันที่มีการบันทึก วันที่ไม่ได้บันทึกไม่นับเป็น 0
- สัปดาห์เริ่มวันจันทร์ สัปดาห์หรือเดือนที่ขอบช่วงนับเฉพาะวันที่อยู่ในช่วงที่เลือก

ออกแบบระบบ: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
