-- Phase 4: ตั้งเป้าน้ำได้โดยยังไม่ต้องตั้งเป้าแคลอรี่ (รันซ้ำได้)
ALTER TABLE nutrition_goals
  MODIFY calories_kcal DECIMAL(7,2) NULL,
  MODIFY protein_g     DECIMAL(6,2) NULL,
  MODIFY carbs_g       DECIMAL(6,2) NULL,
  MODIFY fat_g         DECIMAL(6,2) NULL;
