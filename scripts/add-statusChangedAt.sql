-- Fecha del último cambio de estatus de envío en shipments.
-- Ejecutar en local / QA / prod según corresponda.
ALTER TABLE shipments ADD COLUMN statusChangedAt DATETIME NULL;
