-- Running: กิจกรรมวิ่ง, การนำเข้าจากภาพหน้าจอ, รูป และ lap (รันซ้ำได้ ไม่แตะตารางเดิม)
-- หน่วยกลาง: ระยะ/ความชัน = เมตร, เวลา = วินาที, pace = วินาที/กม., HR = bpm, cadence = ก้าว/นาที
-- ช่องที่อ่านไม่ได้หรือไม่มีในภาพเป็น NULL เสมอ

-- เก็บเฉพาะกิจกรรมที่ผู้ใช้ยืนยันแล้ว
CREATE TABLE IF NOT EXISTS running_activities (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id          INT UNSIGNED NOT NULL,
  activity_date    DATE NOT NULL,
  start_time       TIME NULL,
  distance_m       INT UNSIGNED NULL,
  duration_s       INT UNSIGNED NULL,
  calories_kcal    INT UNSIGNED NULL,
  avg_pace_s_km    SMALLINT UNSIGNED NULL,
  best_pace_s_km   SMALLINT UNSIGNED NULL,
  avg_hr           SMALLINT UNSIGNED NULL,
  max_hr           SMALLINT UNSIGNED NULL,
  avg_cadence      SMALLINT UNSIGNED NULL,
  max_cadence      SMALLINT UNSIGNED NULL,
  stride_length_cm SMALLINT UNSIGNED NULL,
  elevation_gain_m INT UNSIGNED NULL,
  vo2max           DECIMAL(4,1) NULL,
  training_effect  DECIMAL(2,1) NULL,
  aerobic_te       DECIMAL(2,1) NULL,
  anaerobic_te     DECIMAL(2,1) NULL,
  notes            VARCHAR(500) NULL,
  source           ENUM('screenshot','manual') NOT NULL DEFAULT 'screenshot',
  source_values    LONGTEXT NULL,              -- JSON ค่าดิบตามที่อ่านได้ก่อนแปลงหน่วย
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_run_act_user_date (user_id, activity_date, start_time),
  CONSTRAINT fk_run_act_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chk_run_act_distance CHECK (distance_m > 0),
  CONSTRAINT chk_run_act_duration CHECK (duration_s > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- การนำเข้าหนึ่งครั้ง = หลายภาพของการวิ่งครั้งเดียว ยังไม่ใช่กิจกรรมจนกว่าจะยืนยัน
CREATE TABLE IF NOT EXISTS running_import_logs (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id        INT UNSIGNED NOT NULL,
  activity_id    INT UNSIGNED NULL,
  status         ENUM('uploaded','processing','review','confirmed','cancelled','failed') NOT NULL DEFAULT 'uploaded',
  extracted      LONGTEXT NULL,               -- JSON ค่าที่ OCR ดึงได้ รอผู้ใช้ตรวจ
  error_message  VARCHAR(300) NULL,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_run_import_user (user_id, status),
  CONSTRAINT fk_run_import_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_run_import_act FOREIGN KEY (activity_id) REFERENCES running_activities (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ตัวไฟล์ภาพอยู่บนดิสก์นอก public/ ตารางนี้เก็บเฉพาะชื่อไฟล์สุ่มและผล OCR
CREATE TABLE IF NOT EXISTS running_activity_images (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id        INT UNSIGNED NOT NULL,
  import_id      INT UNSIGNED NOT NULL,
  activity_id    INT UNSIGNED NULL,
  file_name      VARCHAR(80) NOT NULL,
  mime_type      VARCHAR(20) NOT NULL,
  size_bytes     INT UNSIGNED NOT NULL,
  ocr_text       TEXT NULL,
  ocr_confidence DECIMAL(5,2) NULL,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_run_img_file (file_name),
  KEY idx_run_img_user (user_id),
  KEY idx_run_img_import (import_id),
  KEY idx_run_img_act (activity_id),
  CONSTRAINT fk_run_img_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_run_img_import FOREIGN KEY (import_id) REFERENCES running_import_logs (id) ON DELETE CASCADE,
  CONSTRAINT fk_run_img_act FOREIGN KEY (activity_id) REFERENCES running_activities (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS running_activity_laps (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NOT NULL,
  activity_id INT UNSIGNED NOT NULL,
  lap_number  SMALLINT UNSIGNED NOT NULL,
  distance_m  INT UNSIGNED NULL,
  duration_s  INT UNSIGNED NULL,
  pace_s_km   SMALLINT UNSIGNED NULL,
  avg_hr      SMALLINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_run_lap (activity_id, lap_number),
  KEY idx_run_lap_user (user_id),
  CONSTRAINT fk_run_lap_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_run_lap_act FOREIGN KEY (activity_id) REFERENCES running_activities (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
