-- Personal Finance: รูปแนบของรายการ (1 รูปต่อรายการ, รันซ้ำได้)

CREATE TABLE IF NOT EXISTS finance_tx_images (
  transaction_id INT UNSIGNED NOT NULL,
  user_id        INT UNSIGNED NOT NULL,
  data           MEDIUMBLOB NOT NULL,                  -- JPEG ที่ย่อจากฝั่งหน้าเว็บแล้ว
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (transaction_id),
  KEY idx_fin_img_user (user_id),
  CONSTRAINT fk_fin_img_tx FOREIGN KEY (transaction_id) REFERENCES finance_transactions (id) ON DELETE CASCADE,
  CONSTRAINT fk_fin_img_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
