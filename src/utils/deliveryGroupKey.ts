export const DIGITAL_DELIVERY_GROUP_SUFFIX = "-digital";

export function isDigitalLicenseType(licenseType?: string | null): boolean {
  const value = String(licenseType ?? "").toLowerCase();
  return value === "windows" || value === "antivirus" || value === "office";
}

export function buildDeliveryGroupKey(params: {
  storeId?: unknown;
  providerId?: unknown;
  licenseType?: unknown;
}): string {
  const storeRaw = params.storeId;
  const storeId =
    storeRaw == null || storeRaw === "" || String(storeRaw) === "null"
      ? "null"
      : String(storeRaw);
  const base = `${storeId}-${Number(params.providerId)}`;
  if (isDigitalLicenseType(params.licenseType as string | null)) {
    return `${base}${DIGITAL_DELIVERY_GROUP_SUFFIX}`;
  }
  return base;
}

export function parseDeliveryGroupKey(rawKey: string): {
  storeId: string;
  providerId: string;
  isDigital: boolean;
} {
  let key = rawKey;
  let isDigital = false;

  if (key.endsWith(DIGITAL_DELIVERY_GROUP_SUFFIX)) {
    isDigital = true;
    key = key.slice(0, -DIGITAL_DELIVERY_GROUP_SUFFIX.length);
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
