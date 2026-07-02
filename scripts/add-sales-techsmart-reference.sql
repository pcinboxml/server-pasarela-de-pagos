-- Alinea la tabla sales con el schema Prisma (feature TechSmart).
-- Seguro de re-ejecutar: solo agrega la columna si no existe.

SET @db := DATABASE();

SET @exists := (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @db
    AND TABLE_NAME = 'sales'
    AND COLUMN_NAME = 'techsmartReference'
);

SET @sql := IF(
  @exists = 0,
  'ALTER TABLE `sales` ADD COLUMN `techsmartReference` VARCHAR(100) NULL',
  'SELECT ''sales.techsmartReference already exists'' AS message'
);

PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
