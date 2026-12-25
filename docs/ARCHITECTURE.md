# Personal Life Server — Architecture

## ภาพรวม
Express ตัวเดียวเสิร์ฟทั้งหน้าเว็บ (`public/`) และ REST API (`/api`) จึงเป็น origin เดียวกัน
ไม่ต้องเปิด CORS และใช้ Session Cookie ได้ตรงไปตรงมา

```
Browser (HTML/CSS/JS) ──fetch /api──> routes → middleware → controllers → services → MySQL
```

| ชั้น | หน้าที่ |
|---|---|
| routes | จับคู่ URL กับ middleware และ controller |
| middleware | ตรวจ login, validate, rate limit, error |
| controllers | อ่าน request / ส่ง response |
| services | กติกาธุรกิจและ SQL (prepared statements) |

## โครงสร้างโฟลเดอร์
แอปแต่ละตัวเป็น **โมดูล** ที่มีโค้ดของตัวเองครบ (backend + frontend) ส่วนที่ใช้ร่วมกัน (บัญชี, session, DB) อยู่นอกโมดูล

```
personal-life-server/
├── database/                schema.sql, migrations/ (เรียงตามเลข), seeds/
├── docs/
├── public/
│   ├── index.html           ทุก section/dialog ของทุกแอป
│   ├── css/
│   └── js/
│       ├── app.js           โครงหน้า: login, เมนู, route, หน้าหลัก (อ่านรายการโมดูล)
│       ├── api.js  ui.js  charts.js   ใช้ร่วมกัน
│       ├── system/          หน้าระบบ (Members)
│       └── modules/
│           ├── fitness/     index.js (ลงทะเบียนหน้า) + แต่ละหน้า
│           └── finance/
├── scripts/                 setup, db:init, db:check, db:seed
├── src/
│   ├── config/  middleware/  stores/  utils/   ใช้ร่วมกัน (utils: date, httpError, validators)
│   ├── controllers/  services/                 ส่วนระบบ: auth, profile, admin, health
│   ├── routes/index.js      auth + ส่วนระบบ แล้วเรียก routes ของแต่ละโมดูลหลัง requireAuth
│   ├── modules/
│   │   ├── fitness/         routes.js, controllers/, services/, utils/
│   │   └── finance/
│   ├── app.js               ประกอบ Express
│   └── server.js            เปิด port
└── tests/
```

### เพิ่มแอปใหม่ (เช่น Tasks)
1. **DB:** เพิ่ม `database/migrations/00N_tasks.sql` (`CREATE TABLE IF NOT EXISTS`, ทุกตารางมี `user_id`)
2. **Backend:** สร้าง `src/modules/tasks/` มี `routes.js` ที่ export `function (router)` แล้วเพิ่ม 1 บรรทัดใน `src/routes/index.js`
   — เพราะลงทะเบียนหลัง `requireAuth` ทุก endpoint จึงต้อง login อัตโนมัติ และเทสต์ hardening ครอบคลุมให้เอง
3. **Frontend:** สร้าง `public/js/modules/tasks/index.js` (ชื่อหน้า, section, ไอคอน, ฟังก์ชันโหลด) ใส่ section ใน `index.html`
   แล้วเพิ่มโมดูลในรายการ `MODULES` ของ `app.js` เมนูและหน้าหลักถูกสร้างจากรายการนี้
4. **ทดสอบ:** `tests/tasks.test.js` ครอบคลุมการแยกข้อมูลระหว่างผู้ใช้เสมอ แล้วเพิ่มในสคริปต์ `npm test`

## ER Diagram
```mermaid
erDiagram
  users ||--o| user_profiles : has
  users ||--o{ nutrition_goals : sets
  users |o--o{ food_items : "owns (NULL = global)"
  users ||--o{ food_favorites : marks
  food_items ||--o{ food_favorites : marked
  users ||--o{ food_logs : records
  food_items |o--o{ food_logs : "source of"
  users ||--o{ water_logs : records
  users ||--o{ body_metrics : records
  users |o--o{ sessions : "logged in"
```

## การตัดสินใจเรื่องฐานข้อมูล
- **น้ำหนักปัจจุบัน** อ่านจาก `body_metrics` ล่าสุด ไม่เก็บซ้ำใน profile (กันค่าไม่ตรงกัน)
- **`nutrition_goals` เป็นประวัติ** ดู Dashboard ย้อนหลังจะเห็นเป้าหมายของช่วงนั้น เป้าน้ำอยู่ตารางนี้ด้วย
- **เป้าอาหารเป็น NULL ได้** เพื่อตั้งเฉพาะเป้าน้ำ (`migrations/001`)
- **`food_logs` เก็บ snapshot** แก้หรือลบอาหารแล้วประวัติไม่เปลี่ยน ยอดแคลอรี่และสารอาหารเป็น generated column
- **`food_favorites`** เป็นตารางที่ 8 เพิ่มจาก 7 ตารางหลัก เพราะ Favorite เป็นของแต่ละคน
- **เวลา** จุดเวลาใช้ `TIMESTAMP` (UTC), วันที่บันทึกใช้ `DATE` ตามปฏิทิน Asia/Bangkok โดย backend เป็นผู้กำหนดค่าเริ่มต้น
  (`TIMESTAMP` ของ MariaDB 10.4 รองรับถึงปี 2038)

## แผน API
ทุก endpoint ต้อง login ยกเว้น `health`, `register`, `login`

| Phase | Endpoint |
|---|---|
| 1 (เสร็จ) | `GET /api/health` |
| 2 (เสร็จ) | `GET /api/auth/csrf`, `POST /api/auth/register` `login` `logout`, `GET /api/auth/me`, `PUT /api/auth/password`, `GET/PUT /api/profile` |
| 3 (เสร็จ) | `GET/POST /api/foods`, `GET/PUT/DELETE /api/foods/:id`, `PUT/DELETE /api/foods/:id/favorite`, `GET/POST /api/food-logs`, `PUT/DELETE /api/food-logs/:id`, `GET /api/dashboard?date=`, `GET/PUT /api/nutrition/goals` (กรอกเอง) |
| 4 (เสร็จ) | `POST /api/nutrition/goals/recommended`, `PUT /api/nutrition/water-goal`, `GET/POST /api/water-logs`, `PUT/DELETE /api/water-logs/:id`, `GET/POST /api/body-metrics`, `PUT/DELETE /api/body-metrics/:id` |
| 5 (เสร็จ) | `GET /api/analytics/summary?from=&to=`, `GET /api/analytics/weekly`, `GET /api/analytics/monthly` |

| 6 (เสร็จ) | `GET/POST /api/admin/users`, `PUT /api/admin/users/:id/password`, `PUT /api/admin/users/:id/active` (เฉพาะ role admin) |

| 7 (เสร็จ) | `GET/POST /api/exercises`, `PUT/DELETE /api/exercises/:id`, `GET/POST /api/workout-plans`, `PUT/DELETE /api/workout-plans/:id`, `GET/POST /api/workouts`, `GET/PUT/DELETE /api/workouts/:id`, `GET /api/workouts/records` |

## Workout Planner
- ตาราง: `exercises` (user_id NULL = ท่ากลาง), `workout_plans → workout_days → workout_exercises` (แผนซ้อม/Split), `workout_logs → workout_sets` (บันทึกจริง: เซ็ต, ครั้ง, น้ำหนัก; น้ำหนัก NULL = น้ำหนักตัว)
- ท่าที่ผู้ใช้ลบเป็น soft delete ประวัติจึงไม่พัง; ลบแผนแล้วบันทึกการซ้อมเก่าเหลือ `plan_day_id = NULL`
- ความเป็นเจ้าของ: ท่าที่อ้างในแผน/บันทึกต้องเป็นท่ากลางหรือของตัวเอง และ `plan_day_id` ต้องอยู่ในแผนของตัวเอง (FK ไม่ตรวจให้ ตรวจใน service)
- PR: น้ำหนักสูงสุดต่อท่า + 1RM โดยประมาณ (Epley = น้ำหนัก × (1 + ครั้ง/30))
- ตามกติกาโปรเจกต์: **ไม่คำนวณหรือหักแคลอรี่จากการออกกำลังกาย** แต่การซ้อมแสดงใน Dashboard ตามวันที่เลือก
- ตัวจับเวลาพักทำงานฝั่งเบราว์เซอร์ (ไม่เก็บลงฐานข้อมูล)

### Workout Analytics
- `GET /api/analytics/workouts?from=&to=` (ช่วงเดียวกับ Analytics ไม่เกิน 366 วัน): ครั้งที่ซ้อม วันที่ซ้อม เซ็ต ครั้ง วอลุ่ม ซ้อมสัปดาห์ละกี่ครั้ง, รายสัปดาห์ (เติมสัปดาห์ที่ไม่ได้ซ้อมเป็น 0), เซ็ตแยกกลุ่มกล้ามเนื้อ, ท่าที่ซ้อมบ่อย
- `GET /api/analytics/workouts/exercises/:id?from=&to=` พัฒนาการรายท่าทีละครั้งที่ซ้อม (น้ำหนักสูงสุด, 1RM Epley, วอลุ่ม) ท่าของคนอื่นตอบ 404
- วอลุ่ม = Σ ครั้ง × น้ำหนัก ท่าน้ำหนักตัวนับเซ็ต/ครั้งแต่ไม่เพิ่มวอลุ่ม คำนวณในบริการ `workoutAnalyticsService.js` ไม่มีตารางใหม่

## ระบบผู้ดูแล (Admin)
- `users.role` (`admin`/`member`) และ `users.is_active` อ่านจากฐานข้อมูลทุก request ถอดสิทธิ์/ปิดบัญชีมีผลทันที
- admin เพิ่มสมาชิก ตั้งรหัสใหม่ ปิด/เปิดบัญชีได้ แต่ **ไม่มี API ไหนให้ admin อ่านข้อมูลอาหารหรือสุขภาพของคนอื่น**
- รหัสที่ admin ตั้งให้เป็นรหัสชั่วคราว (`must_change_password`): ใช้ได้แค่เปลี่ยนรหัส ก่อนจะเข้าข้อมูลได้ เพื่อให้ admin ใช้รหัสนั้นแอบดูข้อมูลไม่ได้
- admin จัดการบัญชีตัวเองหรือ admin คนอื่นจากหน้านี้ไม่ได้ (กันปิดตัวเองจนไม่เหลือผู้ดูแล)
- กู้บัญชีบนเครื่อง server: `npm run user:admin -- <username>`, `npm run user:reset -- <username>`

## ความปลอดภัย

### ทำแล้ว (Phase 2)
- Session เก็บในตาราง `sessions`, cookie `HttpOnly` + `SameSite=Lax`, `Secure` อัตโนมัติเมื่อเข้าผ่าน https
- Regenerate session ตอน login, เปลี่ยนรหัสแล้ว session อื่นถูกลบ
- CSRF token (header `X-CSRF-Token`) สำหรับ POST/PUT/DELETE
- Rate limit การ login ทั้งราย IP และรายบัญชี, ปิดรับสมัครเป็นค่าเริ่มต้น
- route ที่ประกาศหลัง `requireAuth` ต้อง login โดยอัตโนมัติ
- หน้าเว็บแสดงข้อความจากผู้ใช้ด้วย `textContent` / `value`

### กติกาการเข้าถึงข้อมูล (ใช้แล้วกับอาหาร และใช้ต่อกับ resource ใหม่)
- `user_id` มาจาก session เท่านั้น ทุก query ข้อมูลส่วนตัวมี `WHERE ... AND user_id = ?`
- ข้อมูลของคนอื่นตอบ **404** (ไม่บอกว่ามีอยู่)
- อาหาร: อ่านได้เฉพาะของกลางหรือของตัวเอง แก้/ลบได้เฉพาะของตัวเอง รวมถึงตอนอ้าง `food_item_id` ใน food log และ favorite
  (Foreign Key ไม่ได้ตรวจเรื่องเจ้าของ ต้องตรวจใน service)
- ต้องมีเทสต์ "บัญชี A เปลี่ยน ID ไปอ่าน/แก้/ลบของบัญชี B" ทุก resource

## การใช้งานจริง
รันบนคอมของเจ้าของโปรเจกต์ เปิดออกนอกบ้านเป็นครั้งคราวผ่าน Cloudflare Tunnel
(`trust proxy = loopback` เพื่ออ่าน `X-Forwarded-*` จาก cloudflared เท่านั้น)

## รองรับ Workout Planner ในอนาคต
เพิ่มตาราง `exercises`, `workout_plans → workout_days → workout_exercises`,
`workout_logs → workout_sets` โดยผูก `users.id` และใช้ `log_date` แบบเดียวกัน Dashboard จึงดึงตามวันได้
โดยไม่ต้องแก้ตารางเดิม และไม่หักแคลอรี่ออกกำลังกายจากอาหารอัตโนมัติ


## Personal Finance
| Endpoint | หน้าที่ |
|---|---|
| `GET/POST /api/finance/categories`, `PUT/DELETE /api/finance/categories/:id` | หมวดหมู่ (สร้างชุดเริ่มต้นให้เมื่อเรียกครั้งแรก) |
| `GET/POST /api/finance/transactions`, `PUT/DELETE /api/finance/transactions/:id` | รายการ `income` `expense` `saving` `withdraw` (`?from=&to=&kind=&category_id=`) |
| `GET /api/finance/summary?period=day\|week\|month&date=` | ยอดรวม แยกหมวด รายวัน และเงินคงเหลือ/เงินเก็บสะสม ณ สิ้นช่วง |
| `GET/POST /api/finance/recurring`, `PUT/DELETE /api/finance/recurring/:id` | รายการประจำ (ลงรายการอัตโนมัติเมื่อถึงรอบ) |
| `GET/POST /api/finance/debts`, `PUT/DELETE /api/finance/debts/:id` | หนี้ (รวมประวัติชำระและสรุปในคำตอบเดียว) |
| `POST /api/finance/debts/:id/payments`, `DELETE /api/finance/debt-payments/:id` | ชำระหนี้ |

ตาราง: `finance_categories`, `finance_transactions`, `finance_debts`, `finance_debt_payments` (migration 004), `finance_recurring` (migration 005), `finance_tx_images` (migration 006 รูปแนบ 1 รูปต่อรายการ เก็บเป็น JPEG ในฐานข้อมูล)

การตัดสินใจ
- **เงินเป็น `DECIMAL(12,2)`** validator ปฏิเสธทศนิยมเกิน 2 ตำแหน่ง ไม่ปัดเศษเงียบๆ; ผลรวมคิดเป็นสตางค์เพื่อกัน floating point
- **เงินคงเหลือไม่เก็บเป็นคอลัมน์** คำนวณจากรายการทั้งหมดเสมอ จึงไม่มีทางไม่ตรงกับประวัติ
- **ลบหมวดที่มีรายการ** ถูกกันที่ service (ล็อกแถวหมวดก่อนนับ) ส่วน FK เป็น `SET NULL` เพื่อให้ลบทั้งบัญชีผู้ใช้ได้
- **ชำระหนี้** ทำใน transaction เดียว ล็อกแถวหนี้ (`FOR UPDATE`) ก่อนเทียบยอดคงเหลือ จ่ายพร้อมกันหลายคำขอก็ไม่เกินยอด
- **รายการที่มาจากการชำระหนี้** แก้/ลบตรงๆ ไม่ได้ (409) ต้องไปจัดการที่หน้าหนี้สิน
- **ไม่ตัดรายการวันอนาคต** วันที่รายการต้องไม่เกินวันนี้ (เหมือน Fitness) แต่วันครบกำหนดหนี้ตั้งล่วงหน้าได้
- **รายการประจำลงแบบ lazy** ไม่มี cron: ทุกครั้งที่เปิดหน้าสรุป/รายการ/รายการประจำ server ลงรอบที่ถึงกำหนดให้ครบ
  ล็อกแถวต้นแบบ (`FOR UPDATE`) แล้วลง + เลื่อน `next_date` ใน transaction เดียว เปิดหลายหน้าพร้อมกันจึงไม่ลงซ้ำ
  ลงย้อนได้สูงสุด 400 รอบต่อคำขอ (ที่เหลือลงในคำขอถัดไป)
- **รอบเดือน/ปี ยึด `anchor_day`** (วันของเดือนตอนตั้ง) ไม่ใช่วันของรอบก่อนหน้า 31 ม.ค. -> 28 ก.พ. -> 31 มี.ค.


## Running
| Endpoint | หน้าที่ |
|---|---|
| `GET /api/running/dashboard?from=&to=` | ยอดรวม ค่าเฉลี่ย ระยะรายสัปดาห์/เดือน กิจกรรมล่าสุด (ค่าเริ่มต้น 90 วัน ไม่เกิน 366 วัน) |

ตาราง (migration 007): `running_activities`, `running_import_logs`, `running_activity_images`, `running_activity_laps`

- หน่วยกลาง: เมตร, วินาที, วินาที/กม., bpm, ก้าว/นาที ช่องที่ไม่มีข้อมูลเป็น `NULL`
- `running_activities` เก็บเฉพาะกิจกรรมที่ยืนยันแล้ว ข้อมูลรอตรวจอยู่ใน `running_import_logs`
- Pace เฉลี่ย = เวลารวม / ระยะรวม, HR เฉลี่ยถ่วงน้ำหนักด้วยเวลา
