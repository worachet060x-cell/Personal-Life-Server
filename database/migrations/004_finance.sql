-- Personal Finance: หมวดหมู่, รายการรับ-จ่าย-ออม, หนี้และการชำระ (รันซ้ำได้)
-- เงิน = DECIMAL(12,2) หน่วยบาท; tx_date / pay_date / due_date = วันที่ตามปฏิทิน Asia/Bangkok

CREATE TABLE IF NOT EXISTS finance_categories (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  kind       ENUM('income','expense') NOT NULL,
  name       VARCHAR(50)  NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_fin_cat (user_id, kind, name),
  CONSTRAINT fk_fin_cat_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- income/expense = เงินเข้า/ออกจากกระเป๋า (ต้องมีหมวด)
-- saving = ย้ายเงินจากกระเป๋าไปเก็บ, withdraw = ถอนเงินเก็บกลับมาใช้ (ไม่มีหมวด)
-- เงินคงเหลือ = income - expense - saving + withdraw ; เงินเก็บ = saving - withdraw
CREATE TABLE IF NOT EXISTS finance_transactions (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NOT NULL,
  tx_date     DATE NOT NULL,
  kind        ENUM('income','expense','saving','withdraw') NOT NULL,
  category_id INT UNSIGNED NULL,
  amount      DECIMAL(12,2) NOT NULL,
  note        VARCHAR(200) NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_fin_tx_user_date (user_id, tx_date),
  KEY idx_fin_tx_category (category_id),
  CONSTRAINT fk_fin_tx_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_fin_tx_category FOREIGN KEY (category_id) REFERENCES finance_categories (id) ON DELETE SET NULL, -- ลบหมวดที่มีรายการใช้อยู่ถูกกันที่ service (ใช้ SET NULL เพื่อให้ลบทั้งบัญชีได้โดย cascade ไม่ชน)
  CONSTRAINT chk_fin_tx_amount CHECK (amount > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- owe = เราเป็นหนี้เขา, lent = เขาเป็นหนี้เรา
CREATE TABLE IF NOT EXISTS finance_debts (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  direction  ENUM('owe','lent') NOT NULL,
  party      VARCHAR(100) NOT NULL,
  principal  DECIMAL(12,2) NOT NULL,
  due_date   DATE NULL,
  note       VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_fin_debt_user_due (user_id, due_date),
  CONSTRAINT fk_fin_debt_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chk_fin_debt_principal CHECK (principal > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- transaction_id = รายการรับ/จ่ายที่สร้างคู่กัน (ถ้าเลือกบันทึกเข้าบัญชี)
CREATE TABLE IF NOT EXISTS finance_debt_payments (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  debt_id        INT UNSIGNED NOT NULL,
  user_id        INT UNSIGNED NOT NULL,
  pay_date       DATE NOT NULL,
  amount         DECIMAL(12,2) NOT NULL,
  note           VARCHAR(200) NULL,
  transaction_id INT UNSIGNED NULL,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_fin_pay_debt (debt_id),
  KEY idx_fin_pay_tx (transaction_id),
  CONSTRAINT fk_fin_pay_debt FOREIGN KEY (debt_id) REFERENCES finance_debts (id) ON DELETE CASCADE,
  CONSTRAINT fk_fin_pay_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_fin_pay_tx FOREIGN KEY (transaction_id) REFERENCES finance_transactions (id) ON DELETE SET NULL,
  CONSTRAINT chk_fin_pay_amount CHECK (amount > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
