# Plan: modal orden + debounce correo

## Estado
En curso — backend debounce listo; falta UI admin.

## Hecho (pasarela)
- `delivery-email-debounce.service.ts` + queue/worker BullMQ
- `updateStatusShipByOrden` agenda correo con debounce (default 45s)
- Persistente en Redis (sobrevive refresh/logout admin)
- Env: `DELIVERY_EMAIL_DEBOUNCE_MS=45000`

## Pendiente admin
- Título `Orden #N`
- Cabecera clara + hints de cooldown
