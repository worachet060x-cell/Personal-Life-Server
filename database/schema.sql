-- Personal Life Server — Database schema (MariaDB 10.4+ จาก XAMPP หรือ MySQL 8.0.16+)
-- รันซ้ำได้: ใช้ IF NOT EXISTS และไม่ DROP ข้อมูลเดิม
-- หมายเหตุ: IF NOT EXISTS จะไม่แก้ตารางที่มีอยู่แล้ว การเปลี่ยนโครงสร้างภายหลังให้ทำเป็น migration
--
-- เวลา:  created_at / updated_at / logged_at เป็น TIMESTAMP (เก็บภายในเป็น UTC)
--        log_date / measurement_date / effective_date เป็น DATE = วันที่ตามปฏิทิน Asia/Bangkok

CREATE DATABASE IF NOT EXISTS `personal_life_server`
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

USE `personal_life_server`;

CREATE TABLE IF NOT EXISTS users (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username       VARCHAR(30)  NOT NULL,
  email          VARCHAR(191) NOT NULL,
  password_hash  VARCHAR(100) NOT NULL,
  role           ENUM('admin','member') NOT NULL DEFAULT 'member',
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,       -- 1 = ต้องตั้งรหัสใหม่ก่อนใช้งาน (หลังผู้ดูแลตั้งรหัสให้)
  is_active      TINYINT(1)   NOT NULL DEFAULT 1,           -- 0 = ถูกปิดใช้งาน (ข้อมูลยังอยู่)
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 1:1 กับ users. น้ำหนักปัจจุบันไม่เก็บที่นี่ (อ่านจาก body_metrics รายการล่าสุด)
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id          INT UNSIGNED NOT NULL,
  full_name        VARCHAR(100) NULL,
  gender           ENUM('male','female') NULL,           -- ใช้ในสูตร Mifflin-St Jeor
  date_of_birth    DATE NULL,
  height_cm        DECIMAL(5,2) NULL,
  target_weight_kg DECIMAL(5,2) NULL,
  activity_level   ENUM('sedentary','light','moderate','active','very_active') NULL,
  fitness_goal     ENUM('lose_weight','maintain_weight','gain_weight','build_muscle') NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_profiles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chk_profiles_height CHECK (height_cm IS NULL OR height_cm > 0),
  CONSTRAINT chk_profiles_target CHECK (target_weight_kg IS NULL OR target_weight_kg > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- เก็บเป็นประวัติ: เป้าหมายของวัน D = แถวที่ effective_date ล่าสุดและ <= D
CREATE TABLE IF NOT EXISTS nutrition_goals (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id        INT UNSIGNED NOT NULL,
  effective_date DATE NOT NULL,
  calories_kcal  DECIMAL(7,2) NULL,                      -- NULL = ยังไม่ได้ตั้ง (ตั้งแค่เป้าน้ำได้)
  protein_g      DECIMAL(6,2) NULL,
  carbs_g        DECIMAL(6,2) NULL,
  fat_g          DECIMAL(6,2) NULL,
  water_ml       SMALLINT UNSIGNED NOT NULL DEFAULT 2000,
  is_custom      BOOLEAN NOT NULL DEFAULT FALSE,         -- TRUE = ผู้ใช้ปรับเอง
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_goals_user_date (user_id, effective_date),
  CONSTRAINT fk_goals_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chk_goals_values CHECK (calories_kcal > 0 AND protein_g >= 0 AND carbs_g >= 0 AND fat_g >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- user_id NULL = อาหารกลาง (ทุกคนอ่านได้ แก้ไม่ได้), มีค่า = อาหารส่วนตัวของคนนั้น
CREATE TABLE IF NOT EXISTS food_items (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id       INT UNSIGNED NULL,
  name          VARCHAR(150) NOT NULL,
  serving_size  DECIMAL(8,2) NOT NULL,
  serving_unit  VARCHAR(20)  NOT NULL,
  calories_kcal DECIMAL(7,2) NOT NULL,                   -- ค่าต่อ 1 serving_size
  protein_g     DECIMAL(6,2) NOT NULL DEFAULT 0,
  carbs_g       DECIMAL(6,2) NOT NULL DEFAULT 0,
  fat_g         DECIMAL(6,2) NOT NULL DEFAULT 0,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,           -- ลบแบบ soft delete
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_foods_name (name),
  KEY idx_foods_user_name (user_id, name),
  CONSTRAINT fk_foods_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chk_foods_serving CHECK (serving_size > 0),
  CONSTRAINT chk_foods_values CHECK (calories_kcal >= 0 AND protein_g >= 0 AND carbs_g >= 0 AND fat_g >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS food_favorites (
  user_id      INT UNSIGNED NOT NULL,
  food_item_id INT UNSIGNED NOT NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, food_item_id),
  KEY idx_favorites_food (food_item_id),
  CONSTRAINT fk_favorites_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_favorites_food FOREIGN KEY (food_item_id) REFERENCES food_items (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- เก็บ snapshot ของอาหาร ณ ตอนบันทึก: แก้/ลบ food_items แล้วประวัติเดิมไม่เปลี่ยน
-- ยอดที่กินจริง (calories_kcal ฯลฯ) ฐานข้อมูลคำนวณเอง = ค่าต่อเสิร์ฟ x quantity / serving_size
CREATE TABLE IF NOT EXISTS food_logs (
  id                   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id              INT UNSIGNED NOT NULL,
  food_item_id         INT UNSIGNED NULL,                -- NULL = กรอกเอง
  log_date             DATE NOT NULL,
  meal_type            ENUM('breakfast','lunch','dinner','snack') NOT NULL,
  food_name            VARCHAR(150) NOT NULL,
  quantity             DECIMAL(8,2) NOT NULL,            -- หน่วยเดียวกับ serving_unit
  serving_size         DECIMAL(8,2) NOT NULL,
  serving_unit         VARCHAR(20)  NOT NULL,
  calories_per_serving DECIMAL(7,2) NOT NULL,
  protein_per_serving  DECIMAL(6,2) NOT NULL DEFAULT 0,
  carbs_per_serving    DECIMAL(6,2) NOT NULL DEFAULT 0,
  fat_per_serving      DECIMAL(6,2) NOT NULL DEFAULT 0,
  calories_kcal        DECIMAL(10,2) GENERATED ALWAYS AS (calories_per_serving * quantity / serving_size) STORED,
  protein_g            DECIMAL(10,2) GENERATED ALWAYS AS (protein_per_serving * quantity / serving_size) STORED,
  carbs_g              DECIMAL(10,2) GENERATED ALWAYS AS (carbs_per_serving * quantity / serving_size) STORED,
  fat_g                DECIMAL(10,2) GENERATED ALWAYS AS (fat_per_serving * quantity / serving_size) STORED,
  created_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_food_logs_user_date (user_id, log_date),
  KEY idx_food_logs_food (food_item_id),
  CONSTRAINT fk_food_logs_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_food_logs_food FOREIGN KEY (food_item_id) REFERENCES food_items (id) ON DELETE SET NULL,
  CONSTRAINT chk_food_logs_amounts CHECK (quantity > 0 AND serving_size > 0),
  CONSTRAINT chk_food_logs_values CHECK (calories_per_serving >= 0 AND protein_per_serving >= 0
                                         AND carbs_per_serving >= 0 AND fat_per_serving >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS water_logs (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  log_date   DATE NOT NULL,
  amount_ml  SMALLINT UNSIGNED NOT NULL,
  logged_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_water_user_date (user_id, log_date),
  CONSTRAINT fk_water_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chk_water_amount CHECK (amount_ml BETWEEN 1 AND 5000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS body_metrics (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id          INT UNSIGNED NOT NULL,
  measurement_date DATE NOT NULL,
  weight_kg        DECIMAL(5,2) NOT NULL,
  waist_cm         DECIMAL(5,2) NULL,
  chest_cm         DECIMAL(5,2) NULL,
  arm_cm           DECIMAL(5,2) NULL,
  thigh_cm         DECIMAL(5,2) NULL,
  body_fat_pct     DECIMAL(4,2) NULL,
  notes            VARCHAR(500) NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_body_user_date (user_id, measurement_date),   -- วันละ 1 รายการต่อคน
  CONSTRAINT fk_body_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chk_body_weight CHECK (weight_kg > 0),
  CONSTRAINT chk_body_fat CHECK (body_fat_pct IS NULL OR (body_fat_pct > 0 AND body_fat_pct < 100))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Session ของผู้ที่ login (Phase 2) expires_at = เวลาหมดอายุแบบ Unix milliseconds
CREATE TABLE IF NOT EXISTS sessions (
  sid        VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id    INT UNSIGNED NULL,                           -- NULL = ยังไม่ login
  data       TEXT NOT NULL,
  expires_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (sid),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ===== Workout Planner (Phase 7) =====
-- ท่าออกกำลังกาย: user_id NULL = ท่ากลางที่ทุกคนเห็น, มีค่า = ท่าที่คนนั้นสร้างเอง (ลบแบบ soft เพื่อประวัติไม่พัง)
CREATE TABLE IF NOT EXISTS exercises (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      INT UNSIGNED NULL,
  name         VARCHAR(150) NOT NULL,
  muscle_group ENUM('chest','back','shoulders','arms','legs','core','full_body') NOT NULL,
  equipment    VARCHAR(40) NULL,
  is_active    TINYINT(1) NOT NULL DEFAULT 1,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_exercises_owner (user_id, is_active),
  KEY idx_exercises_name (name),
  CONSTRAINT fk_exercises_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- แผนซ้อม (Training Split): แผน -> วัน -> ท่า
CREATE TABLE IF NOT EXISTS workout_plans (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  name       VARCHAR(100) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_plans_user (user_id),
  CONSTRAINT fk_plans_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workout_days (
  id        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  plan_id   INT UNSIGNED NOT NULL,
  position  SMALLINT UNSIGNED NOT NULL,
  name      VARCHAR(100) NOT NULL,
  weekday   TINYINT UNSIGNED NULL,                        -- 1 = จันทร์ ... 7 = อาทิตย์ (ไม่บังคับ)
  PRIMARY KEY (id),
  KEY idx_days_plan (plan_id, position),
  CONSTRAINT fk_days_plan FOREIGN KEY (plan_id) REFERENCES workout_plans (id) ON DELETE CASCADE,
  CONSTRAINT chk_days_weekday CHECK (weekday IS NULL OR weekday BETWEEN 1 AND 7)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workout_exercises (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  day_id       INT UNSIGNED NOT NULL,
  exercise_id  INT UNSIGNED NOT NULL,
  position     SMALLINT UNSIGNED NOT NULL,
  target_sets  TINYINT UNSIGNED NOT NULL DEFAULT 3,
  target_reps  VARCHAR(20) NOT NULL DEFAULT '10',         -- เช่น 10 หรือ 8-12
  rest_seconds SMALLINT UNSIGNED NOT NULL DEFAULT 90,
  PRIMARY KEY (id),
  KEY idx_wex_day (day_id, position),
  CONSTRAINT fk_wex_day FOREIGN KEY (day_id) REFERENCES workout_days (id) ON DELETE CASCADE,
  -- CASCADE เพื่อให้ลบบัญชี (ลบท่าของเจ้าของ) ได้สะอาด ท่าที่ผู้ใช้ "ลบ" ในแอปเป็น soft delete จึงไม่กระทบประวัติ
  CONSTRAINT fk_wex_exercise FOREIGN KEY (exercise_id) REFERENCES exercises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- บันทึกการซ้อมจริง 1 ครั้ง (ไม่มีการคำนวณแคลอรี่ ตามกติกาของโปรเจกต์)
CREATE TABLE IF NOT EXISTS workout_logs (
  id        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id   INT UNSIGNED NOT NULL,
  log_date  DATE NOT NULL,
  name      VARCHAR(100) NOT NULL,
  plan_day_id INT UNSIGNED NULL,
  notes     VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_wlogs_user_date (user_id, log_date),
  CONSTRAINT fk_wlogs_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_wlogs_day FOREIGN KEY (plan_day_id) REFERENCES workout_days (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workout_sets (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  log_id      INT UNSIGNED NOT NULL,
  exercise_id INT UNSIGNED NOT NULL,
  exercise_position SMALLINT UNSIGNED NOT NULL,
  set_number  SMALLINT UNSIGNED NOT NULL,
  reps        SMALLINT UNSIGNED NOT NULL,
  weight_kg   DECIMAL(6,2) NULL,                          -- NULL = ใช้น้ำหนักตัว
  PRIMARY KEY (id),
  KEY idx_wsets_log (log_id, exercise_position, set_number),
  KEY idx_wsets_exercise (exercise_id),
  CONSTRAINT fk_wsets_log FOREIGN KEY (log_id) REFERENCES workout_logs (id) ON DELETE CASCADE,
  CONSTRAINT fk_wsets_exercise FOREIGN KEY (exercise_id) REFERENCES exercises (id) ON DELETE CASCADE,
  CONSTRAINT chk_wsets_reps CHECK (reps > 0),
  CONSTRAINT chk_wsets_weight CHECK (weight_kg IS NULL OR weight_kg >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
