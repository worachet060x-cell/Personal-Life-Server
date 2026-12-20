-- ผู้ดูแลตั้งรหัสให้แล้วสมาชิกต้องเปลี่ยนเองก่อนใช้งาน (รันซ้ำได้)
SET @missing = (SELECT COUNT(*) = 0 FROM information_schema.columns
                WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'must_change_password');
SET @ddl = IF(@missing,
  'ALTER TABLE users ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0 AFTER role',
  'DO 0');
PREPARE migration FROM @ddl;
EXECUTE migration;
DEALLOCATE PREPARE migration;
