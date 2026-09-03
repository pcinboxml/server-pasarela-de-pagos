-- Fechas de cambio de estatus de envío.
-- Ejecutar en local / QA / prod según corresponda.

-- Envío (fuente de verdad del paquete)
ALTER TABLE shipments ADD COLUMN statusChangedAt DATETIME NULL;

-- Línea de venta (mismo valor al cambiar estatus por producto)
ALTER TABLE sales ADD COLUMN statusChangedAt DATETIME NULL;
