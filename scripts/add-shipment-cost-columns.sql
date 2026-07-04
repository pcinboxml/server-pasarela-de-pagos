-- Costos de envío y seguro por shipment (ejecutar en local y prod antes del deploy)
ALTER TABLE shipments
  ADD COLUMN shippingCost DECIMAL(10, 2) NULL AFTER requireInsurance,
  ADD COLUMN insuranceCost DECIMAL(10, 2) NULL AFTER shippingCost;
