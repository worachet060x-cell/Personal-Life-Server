-- ระบบ admin: เพิ่ม role และ is_active ใน users (รันซ้ำได้ ใช้ได้ทั้ง MariaDB และ MySQL)
SET @missing = (SELECT COUNT(*) = 0 FROM information_schema.columns
                WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'role');
SET @ddl = IF(@missing,
  'ALTER TABLE users
     ADD COLUMN role ENUM(''admin'',''member'') NOT NULL DEFAULT ''member'' AFTER password_hash,
     ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER role',
  'DO 0');
PREPARE migration FROM @ddl;
EXECUTE migration;
DEALLOCATE PREPARE migration;

-- ถ้ายังไม่มีผู้ดูแลเลย ให้บัญชีแรกสุด (เจ้าของโปรเจกต์) เป็น admin
UPDATE users SET role = 'admin'
 WHERE id = (SELECT id FROM (SELECT MIN(id) AS id FROM users WHERE is_active = 1) AS first_user)
   AND NOT EXISTS (SELECT 1 FROM (SELECT id FROM users WHERE role = 'admin' AND is_active = 1) AS admins);
