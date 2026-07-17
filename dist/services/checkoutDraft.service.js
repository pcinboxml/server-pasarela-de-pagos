"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readCheckoutDraft = readCheckoutDraft;
exports.validateDeliverySelectionsAgainstDraft = validateDeliverySelectionsAgainstDraft;
const prismaClient_1 = require("../db/prismaClient");
let checkoutDraftsTableReady = false;
async function ensureCheckoutDraftsTable() {
    if (checkoutDraftsTableReady)
        return;
    await prismaClient_1.prisma.$executeRaw `
    CREATE TABLE IF NOT EXISTS checkout_drafts (
      userId BIGINT NOT NULL PRIMARY KEY,
      draft JSON NOT NULL,
      updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `;
    checkoutDraftsTableReady = true;
}
function parseDraftValue(raw) {
    if (!raw)
        return null;
    if (typeof raw === "object")
        return raw;
    if (typeof raw === "string") {
        try {
            return JSON.parse(raw);
        }
        catch {
            return null;
        }
    }
    return null;
}
async function readCheckoutDraft(userId) {
    await ensureCheckoutDraftsTable();
    const rows = await prismaClient_1.prisma.$queryRaw `
    SELECT draft FROM checkout_drafts WHERE userId = ${BigInt(userId)} LIMIT 1
  `;
    if (!rows.length || rows[0]?.draft == null)
        return null;
    return parseDraftValue(rows[0].draft);
}
function validateDeliverySelectionsAgainstDraft(dataPurchase, draft, expectedGroupKeys) {
    if (!draft?.deliveryGroups || !Object.keys(draft.deliveryGroups).length) {
        return {
            ok: false,
            message: "No hay opciones de entrega guardadas en el checkout",
        };
    }
    const draftGroups = draft.deliveryGroups;
    const expectedKeys = [...new Set(expectedGroupKeys)].sort();
    const requestKeys = Object.keys(dataPurchase).sort();
    const draftKeys = Object.keys(draftGroups).sort();
    if (expectedKeys.join("|") !== draftKeys.join("|")) {
        return {
            ok: false,
            message: "Los grupos de entrega no coinciden con el checkout",
        };
    }
    if (requestKeys.join("|") !== draftKeys.join("|")) {
        return {
            ok: false,
            message: "La solicitud de entrega no coincide con el checkout",
        };
    }
    for (const groupKey of expectedKeys) {
        const draftSelection = draftGroups[groupKey];
        const requestSelection = dataPurchase[groupKey];
        if (!draftSelection?.shipping_method) {
            return {
                ok: false,
                message: `Falta método de entrega en checkout para ${groupKey}`,
            };
        }
        if (!requestSelection?.shipping_method) {
            return {
                ok: false,
                message: `Falta método de entrega en la solicitud para ${groupKey}`,
            };
        }
        if (draftSelection.shipping_method !== requestSelection.shipping_method) {
            return {
                ok: false,
                message: "El método de entrega no coincide con el checkout",
            };
        }
        const draftInsurance = draftSelection.wantsInsurance ?? "no";
        const requestInsurance = requestSelection.wantsInsurance ?? "no";
        if (draftInsurance !== requestInsurance) {
            return {
                ok: false,
                message: "La selección de seguro no coincide con el checkout",
            };
        }
        const draftAddress = draftSelection.idAddress ?? null;
        const requestAddress = requestSelection.idAddress ?? null;
        if (Number(draftAddress ?? 0) !== Number(requestAddress ?? 0)) {
            return {
                ok: false,
                message: "La dirección de entrega no coincide con el checkout",
            };
        }
    }
    return { ok: true };
}
//# sourceMappingURL=checkoutDraft.service.js.map