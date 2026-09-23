"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DIGITAL_DELIVERY_GROUP_SUFFIX = void 0;
exports.isDigitalLicenseType = isDigitalLicenseType;
exports.buildDeliveryGroupKey = buildDeliveryGroupKey;
exports.parseDeliveryGroupKey = parseDeliveryGroupKey;
exports.DIGITAL_DELIVERY_GROUP_SUFFIX = "-digital";
function isDigitalLicenseType(licenseType) {
    const value = String(licenseType ?? "").toLowerCase();
    return value === "windows" || value === "antivirus" || value === "office";
}
function buildDeliveryGroupKey(params) {
    const storeRaw = params.storeId;
    const storeId = storeRaw == null || storeRaw === "" || String(storeRaw) === "null"
        ? "null"
        : String(storeRaw);
    const base = `${storeId}-${Number(params.providerId)}`;
    if (isDigitalLicenseType(params.licenseType)) {
        return `${base}${exports.DIGITAL_DELIVERY_GROUP_SUFFIX}`;
    }
    return base;
}
function parseDeliveryGroupKey(rawKey) {
    let key = rawKey;
    let isDigital = false;
    if (key.endsWith(exports.DIGITAL_DELIVERY_GROUP_SUFFIX)) {
        isDigital = true;
        key = key.slice(0, -exports.DIGITAL_DELIVERY_GROUP_SUFFIX.length);
    }
    const separatorIndex = key.indexOf("-");
    if (separatorIndex < 0) {
        return { storeId: "null", providerId: key, isDigital };
    }
    return {
        storeId: key.slice(0, separatorIndex) || "null",
        providerId: key.slice(separatorIndex + 1),
        isDigital,
    };
}
//# sourceMappingURL=deliveryGroupKey.js.map