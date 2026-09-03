-- Limpiar fechas de entrega escritas por error en estatus no terminales.
UPDATE shipments
SET statusChangedAt = NULL
WHERE status IN ('procesando', 'enviado')
  AND statusChangedAt IS NOT NULL;

UPDATE sales
SET statusChangedAt = NULL
WHERE (shipStatus IN ('procesando', 'enviado') OR shipStatus IS NULL)
  AND statusChangedAt IS NOT NULL
  AND (
    shipmentId IS NULL
    OR shipmentId IN (
      SELECT idShipment FROM shipments WHERE status IN ('procesando', 'enviado')
    )
  );
