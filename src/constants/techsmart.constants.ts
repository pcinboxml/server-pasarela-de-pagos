export { TECHSMART_PROVIDER_ID } from "@pcinbox/core";

/** Sucursales TechSmart habilitadas para checkout. */
export const TECHSMART_BRANCH_NAMES = ["GDL"] as const;

/** Sucursales TechSmart no disponibles para compra. */
export const TECHSMART_DISABLED_BRANCH_NAMES = ["CDMX"] as const;

export function normalizeBranchName(name?: string | null): string {
  return String(name || "").trim().toUpperCase();
}

export function isTechSmartBranchDisabled(
  branchName?: string | null,
): boolean {
  return (TECHSMART_DISABLED_BRANCH_NAMES as readonly string[]).includes(
    normalizeBranchName(branchName),
  );
}

export const TECHSMART_WS_DEFAULT_URL =
  "https://www.techsmart.com.mx/wsTechsmart_TMM_DEV/wsdl/Consultas.php";

export const TECHSMART_PEDIDO_NS =
  "http://www.techsmart.com.mx/wsPedidos_TMM";

export const TECHSMART_PEDIDO_XSD_URL =
  "http://www.techsmart.com.mx/wsPedidos_TMM/PedidosTMM.xsd";

export const TECHSMART_SOAP_NAMESPACE = "urn:Consultas";

export const TECHSMART_WS_TIMEOUT_MS = 30000;

export const TECHSMART_HOME_DELIVERY_METHODS = [
  "estafeta",
  "paqueteexpress",
] as const;
