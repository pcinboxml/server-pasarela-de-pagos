import { TECHSMART_PROVIDER_ID } from "../../constants/techsmart.constants";
import { logTechSmartService } from "../../utils/techsmart-logger.util";
import { TechSmartPedidoTMMInput } from "../../interfaces/techsmart-pedido.interface";
import { TechSmartValidationError } from "./techsmart.service";

const IVA_RATE = 0.16;

type OrderSaleItem = {
  quantity: number | null;
  total: { toString(): string } | number | null;
  products: {
    idProduct: bigint | number;
    idProductExt: string | null;
    name: string;
    price: { toString(): string } | number;
    providerId: bigint | number;
  };
};

type OrderAddress = {
  street: string | null;
  noExt: string | null;
  noInt: string | null;
  cologne: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  phone1: string | null;
};

type OrderShipment = {
  trackingNumber: string | null;
  shipping_method: string | null;
  storeId: number | null;
  addresses: OrderAddress | null;
};

type OrderUser = {
  name: string;
  lastname: string | null;
  addresses: OrderAddress[];
  billing: {
    companyName: string | null;
    rfc: string | null;
    cfdi: string | null;
  }[];
};

export type PcinboxOrderForTechSmart = {
  idOrder: bigint | number;
  requiredFactura?: number | null;
  sales: OrderSaleItem[];
  shipments: OrderShipment[];
  users: OrderUser;
};

export type BuildPedidoOptions = {
  cveSucursal?: string;
  cveDireccionEnvio?: string;
  cveVendedor?: string;
  numOrdenCompra?: string;
  nombrePaqueteriaCliente?: string;
  comentariosAdicionales?: string;
};

function roundMoney(value: number): string {
  return value.toFixed(2);
}

export function filterTechSmartSales(sales: OrderSaleItem[]) {
  return sales.filter(
    (sale) => Number(sale.products.providerId) === TECHSMART_PROVIDER_ID,
  );
}

export function mapShippingMethodToPaqueteria(
  shippingMethod?: string | null,
): string {
  switch (shippingMethod) {
    case "estafeta":
      return "ESTAFETA";
    case "paqueteexpress":
      return "PAQUETE EXPRESS";
    case "envioLeon":
      return "ENVIO LEON";
    default:
      return "OTRO";
  }
}

/** Valores permitidos en XSD c_Paqueteria (PaqueteriaTMM). */
export function mapShippingMethodToPaqueteriaTMM(
  shippingMethod?: string | null,
): string {
  switch (String(shippingMethod || "").toLowerCase()) {
    case "estafeta":
      return "ESTAFETA_TARIMA";
    case "paqueteexpress":
      return "PAQUETEEXPRESS";
    default:
      return "OTRO";
  }
}

export function resolveFormaDeEntrega(
  shippingMethod?: string | null,
): "MOSTRADOR" | "DOMICILIO_ZMG" | "PAQUETERIA" {
  const method = String(shippingMethod || "").toLowerCase();
  if (method === "sucursal") return "MOSTRADOR";
  if (method === "envioleon") return "DOMICILIO_ZMG";
  return "PAQUETERIA";
}

export function isPcinboxLocalDelivery(
  shippingMethod?: string | null,
): boolean {
  return String(shippingMethod || "").toLowerCase() === "envioleon";
}

function ensureRequiredAddressField(value?: string | null, fallback = "-"): string {
  const normalized = String(value || "").trim();
  return normalized || fallback;
}

export function isPcinboxSucursalPickup(
  shippingMethod?: string | null,
): boolean {
  return String(shippingMethod || "").toLowerCase() === "sucursal";
}

/** @deprecated Usar isPcinboxSucursalPickup */
export function isSucursalShippingMethod(
  shippingMethod?: string | null,
): boolean {
  return isPcinboxSucursalPickup(shippingMethod);
}

export const TECHSMART_CARRIER_GUIDE_METHODS = [
  "estafeta",
  "paqueteexpress",
] as const;

/** Guía de paquetería solo aplica a envío a domicilio por carrier, no a recoger en PCInbox. */
export function requiresCarrierGuideForShipment(
  shippingMethod?: string | null,
): boolean {
  const method = String(shippingMethod || "").toLowerCase();
  return (TECHSMART_CARRIER_GUIDE_METHODS as readonly string[]).includes(
    method,
  );
}

export function resolvePcinboxSucursalDeliveryAddress(): OrderAddress {
  return {
    street:
      process.env.PCINBOX_SUCURSAL_CALLE ||
      "Blvd. Juan Alonso de Torres Pte.",
    noExt: process.env.PCINBOX_SUCURSAL_NUM_EXT || "1917",
    noInt: process.env.PCINBOX_SUCURSAL_NUM_INT || "Local 1",
    cologne: process.env.PCINBOX_SUCURSAL_COLONIA || "Unión Comunitaria",
    city: process.env.PCINBOX_SUCURSAL_CIUDAD || "León",
    state: process.env.PCINBOX_SUCURSAL_ESTADO || "Guanajuato",
    postalCode: process.env.PCINBOX_SUCURSAL_CP || "37239",
    phone1: process.env.PCINBOX_SUCURSAL_TELEFONO || "0000000000",
  };
}

export function mapBranchToSucursal(
  branchName?: string | null,
  storeId?: number | null,
): string {
  /** Almacén TechSmart (GDL/CDMX), no la sucursal PCInbox donde recoge el cliente. */
  const normalized = String(branchName || storeId || "").toUpperCase();

  if (normalized.includes("CDMX") || normalized.includes("MEX")) {
    return "CDMX";
  }

  return process.env.TECHSMART_CVE_SUCURSAL_DEFAULT || "GDL";
}

function resolveUnitPrice(sale: OrderSaleItem): number {
  if (sale.total && sale.quantity) {
    return Number(sale.total) / Number(sale.quantity);
  }

  return Number(sale.products.price);
}

function resolveAddress(order: PcinboxOrderForTechSmart): OrderAddress {
  const shipmentAddress = order.shipments.find((s) => s.addresses)?.addresses;
  const userAddress = order.users.addresses?.[0];

  return (
    shipmentAddress ||
    userAddress || {
      street: "",
      noExt: "",
      noInt: "",
      cologne: "",
      city: "",
      state: "",
      postalCode: "",
      phone1: "",
    }
  );
}

function resolveShipment(order: PcinboxOrderForTechSmart): OrderShipment {
  return (
    order.shipments.find((shipment) => shipment.addresses) ||
    order.shipments[0] || {
      trackingNumber: null,
      shipping_method: null,
      storeId: null,
      addresses: null,
    }
  );
}

function orderRequiresFactura(order: PcinboxOrderForTechSmart): boolean {
  return Number(order.requiredFactura) === 1;
}

function resolveTechSmartCveCliente(): string {
  return process.env.CLIENT_WS_TECHSMART?.trim() || "";
}

function resolvePcinboxEmisorDefaults() {
  return {
    RFC: process.env.TECHSMART_EMISOR_RFC?.trim() || "RFC_PENDIENTE",
    CveCliente: resolveTechSmartCveCliente(),
    RazonSocial:
      process.env.TECHSMART_EMISOR_RAZON_SOCIAL?.trim() ||
      "ORDAZ CAMACHO LIZBETH",
  };
}

/** Mapea clave SAT (G01) o texto completo al enum UsoCFDi del XSD PedidosTMM. */
function mapBillingCfdiToUsoCFDi(cfdi?: string | null): string | undefined {
  const raw = String(cfdi || "").trim();
  if (!raw) return undefined;
  if (raw.includes(" - ")) return raw;

  const code = raw.split(/\s/)[0]!.toUpperCase();
  const catalog: Record<string, string> = {
    G01: "G01 - Adquisición de mercancias",
    G02: "G02 - Devoluciones, descuentos o bonificaciones",
    G03: "G03 - Gastos en general",
    I01: "I01 - Construcciones",
    I02: "I02 - Mobilario y equipo de oficina por inversiones",
    I03: "I03 - Equipo de transporte",
    I04: "I04 - Equipo de computo y accesorios",
    I05: "I05 - Dados, troqueles, moldes, matrices y herramental",
    I06: "I06 - Comunicaciones telefónicas",
    I07: "I07 - Comunicaciones satelitales",
    I08: "I08 - Otra maquinaria y equipo",
    D01: "D01 - Honorarios médicos, dentales y gastos hospitalarios",
    D02: "D02 - Gastos médicos por incapacidad o discapacidad",
    D03: "D03 - Gastos funerales",
    D04: "D04 - Donativos",
    D05: "D05 - Intereses reales efectivamente pagados por créditos hipotecarios",
    D06: "D06 - Aportaciones voluntarias al SAR",
    D07: "D07 - Primas por seguros de gastos médicos",
    D08: "D08 - Gastos de transportación escolar obligatoria",
    D09: "D09 - Depósitos en cuentas para el ahorro, primas que tengan como base planes de pensiones",
    D10: "D10 - Pagos por servicios educativos",
    P01: "P01 - Por definir",
  };

  return catalog[code];
}

function resolveEmisorForPedido(order: PcinboxOrderForTechSmart): {
  emisor: { RFC: string; CveCliente: string; RazonSocial: string };
  source: "billing" | "pcinbox";
} {
  if (!orderRequiresFactura(order)) {
    return { emisor: resolvePcinboxEmisorDefaults(), source: "pcinbox" };
  }

  const billing = order.users.billing?.[0];
  const rfc = billing?.rfc?.trim();
  const razonSocial = billing?.companyName?.trim();

  if (rfc && razonSocial) {
    return {
      emisor: {
        RFC: rfc,
        CveCliente: resolveTechSmartCveCliente(),
        RazonSocial: razonSocial,
      },
      source: "billing",
    };
  }

  return { emisor: resolvePcinboxEmisorDefaults(), source: "pcinbox" };
}

function resolveFiscalOverridesForPedido(
  order: PcinboxOrderForTechSmart,
): Pick<TechSmartPedidoTMMInput, "UsoCFDi"> {
  if (!orderRequiresFactura(order)) {
    return {};
  }

  const billing = order.users.billing?.[0];
  const usoCFDi = mapBillingCfdiToUsoCFDi(billing?.cfdi);

  return usoCFDi ? { UsoCFDi: usoCFDi } : {};
}

export function buildPedidoFromPcinboxOrder(
  order: PcinboxOrderForTechSmart,
  options: BuildPedidoOptions = {},
): TechSmartPedidoTMMInput {
  const techSmartSales = filterTechSmartSales(order.sales);

  if (techSmartSales.length === 0) {
    throw new TechSmartValidationError(
      `La orden ${order.idOrder} no contiene productos del proveedor TechSmart (providerId ${TECHSMART_PROVIDER_ID})`,
    );
  }

  const missingExt = techSmartSales.filter((sale) => !sale.products.idProductExt);
  if (missingExt.length > 0) {
    throw new TechSmartValidationError(
      `Hay productos TechSmart sin idProductExt: ${missingExt.map((sale) => Number(sale.products.idProduct)).join(", ")}`,
    );
  }

  const productos = techSmartSales.map((sale) => {
    const unitPrice = resolveUnitPrice(sale);

    return {
      CodProducto: String(sale.products.idProductExt),
      Cantidad: Number(sale.quantity || 1),
      Precio: roundMoney(unitPrice),
    };
  });

  const subTotal = productos.reduce(
    (sum, item) => sum + Number(item.Precio) * Number(item.Cantidad),
    0,
  );
  const impuesto = subTotal * IVA_RATE;
  const total = subTotal + impuesto;

  const address = resolveAddress(order);
  const shipment = resolveShipment(order);
  const contactName = `${order.users.name} ${order.users.lastname || ""}`.trim();
  const requiresFactura = orderRequiresFactura(order);
  const { emisor, source: emisorSource } = resolveEmisorForPedido(order);
  const fiscalOverrides = resolveFiscalOverridesForPedido(order);
  const isPcinboxSucursal = isPcinboxSucursalPickup(shipment.shipping_method);
  const isLocalDelivery = isPcinboxLocalDelivery(shipment.shipping_method);
  const usesClientCarrier = !isPcinboxSucursal && !isLocalDelivery;
  const deliveryAddress = isPcinboxSucursal
    ? resolvePcinboxSucursalDeliveryAddress()
    : address;

  logTechSmartService("buildPedidoFromPcinboxOrder", "in", {
    idOrder: order.idOrder,
    requiredFactura: requiresFactura,
    emisorSource,
    techSmartSales: techSmartSales.length,
    shippingMethod: shipment.shipping_method,
    isPcinboxSucursal,
    cveSucursalTechSmart: options.cveSucursal || mapBranchToSucursal(null, shipment.storeId),
    options,
  });

  const pedido: TechSmartPedidoTMMInput = {
    ...fiscalOverrides,
    CveSucursal: options.cveSucursal || mapBranchToSucursal(null, shipment.storeId),
    CveDireccionEnvio:
      options.cveDireccionEnvio ||
      process.env.TECHSMART_CVE_DIRECCION_ENVIO ||
      "0",
    CveVendedor: options.cveVendedor || process.env.TECHSMART_CVE_VENDEDOR || "010",
    FormaDeEntrega: resolveFormaDeEntrega(shipment.shipping_method),
    NumOrdenCompra:
      options.numOrdenCompra || String(order.idOrder).padStart(16, "0"),
    SubTotalPedido: roundMoney(subTotal),
    Impuesto: roundMoney(impuesto),
    TotalPedido: roundMoney(total),
    Emisor: emisor,
    Productos: productos,
    InformacionEnvio: {
      TipoEntrega: "CLIENTE FINAL",
      PaqueteriaTMM: mapShippingMethodToPaqueteriaTMM(shipment.shipping_method),
      PaqueteriaCliente: usesClientCarrier ? "1" : "0",
      NombrePaqueteriaCliente: usesClientCarrier
        ? options.nombrePaqueteriaCliente ||
          mapShippingMethodToPaqueteria(shipment.shipping_method)
        : "-",
      DomicilioEnvio: ensureRequiredAddressField(deliveryAddress.street, "SIN CALLE"),
      NumExterior: ensureRequiredAddressField(deliveryAddress.noExt, "S/N"),
      NumInterior: ensureRequiredAddressField(deliveryAddress.noInt, "-"),
      Colonia: ensureRequiredAddressField(deliveryAddress.cologne, "SIN COLONIA"),
      Telefono: ensureRequiredAddressField(deliveryAddress.phone1, "0000000000"),
      Ciudad: ensureRequiredAddressField(deliveryAddress.city, "SIN CIUDAD"),
      Estado: ensureRequiredAddressField(deliveryAddress.state, "SIN ESTADO"),
      NombreContacto: ensureRequiredAddressField(contactName, "CONTACTO PCINBOX"),
      EntreCalles: "-",
      ComentariosAdicionales:
        options.comentariosAdicionales ||
        (isPcinboxSucursal
          ? `Recoger en sucursal PCInbox - Pedido PCInbox #${order.idOrder}`
          : isLocalDelivery
            ? `Envío local León/ZMG - Pedido PCInbox #${order.idOrder}`
            : `Pedido PCInbox #${order.idOrder}`),
    },
    InformacionEmpaque: {
      TipoCinta: "Cinta TMM",
    },
  };

  logTechSmartService("buildPedidoFromPcinboxOrder", "out", {
    idOrder: order.idOrder,
    CveSucursal: pedido.CveSucursal,
    FormaDeEntrega: pedido.FormaDeEntrega,
    productos: pedido.Productos,
    TotalPedido: pedido.TotalPedido,
  });

  return pedido;
}
