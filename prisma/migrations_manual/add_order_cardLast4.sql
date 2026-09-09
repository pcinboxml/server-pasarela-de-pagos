-- Últimos 4 dígitos de tarjeta (OpenPay / Mercado Pago) en la orden.
-- Ejecutar una vez en pcinbox_db (local y prod).

ALTER TABLE `order`
  ADD COLUMN `cardLast4` VARCHAR(4) NULL;
