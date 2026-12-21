-- รายการประจำ (ค่าเช่า ค่าเน็ต เงินเดือน ฯลฯ): ระบบลงรายการให้เองเมื่อถึงวันครบรอบ (รันซ้ำได้)
-- next_date = ครั้งถัดไปที่ยังไม่ได้ลงรายการ; anchor_day = วันที่ของเดือนที่ยึด (31 ในเดือนสั้นจะปัดเป็นสิ้นเดือน)
CREATE TABLE IF NOT EXISTS finance_recurring (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NOT NULL,
  name        VARCHAR(100) NOT NULL,
  kind        ENUM('income','expense','saving','withdraw') NOT NULL,
  category_id INT UNSIGNED NULL,
  amount      DECIMAL(12,2) NOT NULL,
  frequency   ENUM('weekly','monthly','yearly') NOT NULL,
  anchor_day  TINYINT UNSIGNED NOT NULL,
  next_date   DATE NOT NULL,
  end_date    DATE NULL,
  is_active   TINYINT(1) NOT NULL DEFAULT 1,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_fin_rec_due (user_id, is_active, next_date),
  CONSTRAINT fk_fin_rec_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_fin_rec_category FOREIGN KEY (category_id) REFERENCES finance_categories (id) ON DELETE SET NULL,
  CONSTRAINT chk_fin_rec_amount CHECK (amount > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- รายการที่ระบบลงให้จะชี้กลับมาที่ต้นแบบ (ลบต้นแบบแล้วรายการที่ลงไปแล้วยังอยู่)
SET @missing = NOT EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = DATABASE() AND table_name = 'finance_transactions' AND column_name = 'recurring_id');
SET @ddl = IF(@missing,
  'ALTER TABLE finance_transactions
     ADD COLUMN recurring_id INT UNSIGNED NULL,
     ADD KEY idx_fin_tx_recurring (recurring_id),
     ADD CONSTRAINT fk_fin_tx_recurring FOREIGN KEY (recurring_id) REFERENCES finance_recurring (id) ON DELETE SET NULL',
  'DO 0');
PREPARE migration FROM @ddl;
EXECUTE migration;
DEALLOCATE PREPARE migration;
