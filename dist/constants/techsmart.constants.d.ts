export { TECHSMART_PROVIDER_ID } from "@pcinbox/core";
/** Sucursales TechSmart habilitadas para checkout. */
export declare const TECHSMART_BRANCH_NAMES: readonly ["GDL", "CDMX"];
/** Sucursales TechSmart no disponibles para compra. */
export declare const TECHSMART_DISABLED_BRANCH_NAMES: readonly [];
/** Ninguna sucursal TechSmart usa el webservice (stock y pedido son locales). */
export declare const TECHSMART_WEB_SERVICE_BRANCH_NAMES: readonly [];
export declare function normalizeBranchName(name?: string | null): string;
export declare function isTechSmartBranchDisabled(branchName?: string | null): boolean;
/** GDL y CDMX: stock en BD, recoger en PCinBOX-León; no webservice. */
export declare function usesTechSmartWebService(branchName?: string | null): boolean;
export declare const TECHSMART_WS_DEFAULT_URL = "https://www.techsmart.com.mx/wsTechsmart_TMM_DEV/wsdl/Consultas.php";
export declare const TECHSMART_PEDIDO_NS = "http://www.techsmart.com.mx/wsPedidos_TMM";
export declare const TECHSMART_PEDIDO_XSD_URL = "http://www.techsmart.com.mx/wsPedidos_TMM/PedidosTMM.xsd";
export declare const TECHSMART_SOAP_NAMESPACE = "urn:Consultas";
export declare const TECHSMART_WS_TIMEOUT_MS = 30000;
export declare const TECHSMART_HOME_DELIVERY_METHODS: readonly ["estafeta", "paqueteexpress"];
//# sourceMappingURL=techsmart.constants.d.ts.map