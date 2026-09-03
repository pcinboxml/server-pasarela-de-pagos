-- ============================================================
-- Alinear sales.shipStatus / statusChangedAt con shipments
-- Ejecutar en local / QA / prod DESPUÉS de agregar columnas.
-- ============================================================

-- 1) Columnas (ignorar error si ya existen)
-- ALTER TABLE shipments ADD COLUMN statusChangedAt DATETIME NULL;
-- ALTER TABLE sales ADD COLUMN statusChangedAt DATETIME NULL;

-- 2) Empujar el shipStatus de sales hacia shipments
--    (sales fue lo que se venía escribiendo en admin)
UPDATE shipments sh
INNER JOIN (
  SELECT
    s.shipmentId AS shipmentId,
    SUBSTRING_INDEX(
      GROUP_CONCAT(
        s.shipStatus
        ORDER BY COALESCE(s.statusChangedAt, s.createdAt) DESC, s.idSale DESC
        SEPARATOR ','
      ),
      ',',
      1
    ) AS shipStatus,
    MAX(s.statusChangedAt) AS statusChangedAt
  FROM sales s
  WHERE s.shipmentId IS NOT NULL
    AND s.shipStatus IS NOT NULL
  GROUP BY s.shipmentId
) src ON src.shipmentId = sh.idShipment
SET
  sh.status = src.shipStatus,
  sh.statusChangedAt = COALESCE(src.statusChangedAt, sh.statusChangedAt, NOW());

-- 3) Empujar shipments de vuelta a TODAS las sales del mismo envío
UPDATE sales s
INNER JOIN shipments sh ON sh.idShipment = s.shipmentId
SET
  s.shipStatus = sh.status,
  s.statusChangedAt = COALESCE(sh.statusChangedAt, s.statusChangedAt, NOW())
WHERE sh.status IS NOT NULL;
