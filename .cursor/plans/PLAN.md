# Plan: correo estatus por bloque (sin confusiones)

## Objetivo
Que el correo de estatus muestre info clara por bloque de envío: productos, dirección (si aplica), costo de envío y seguro (si > 0).

## Estado
Hecho.

## Cambios
- `deliveryStatusEmail.ts`: bloques por envío + costos + dirección por bloque; nota si hay varios envíos
- `delivery-status-email.service.ts`: agrupa sales físicas por `shipmentId` y arma `shipmentBlocks`
- `purchaseConfirmationEmail.ts`: labels de método case-insensitive (`envioleon`, `sucursalext`)

## Fuera de alcance
- UI admin
- Confirmación de compra (solo labels)
