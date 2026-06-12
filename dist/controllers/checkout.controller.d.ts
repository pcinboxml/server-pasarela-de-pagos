import { Response } from "express";
import CustomRequestI from "../interface/customrequest.interface";
/**
 * Cotización server-side: precios de productos, envío y seguro.
 * El cliente solo muestra estos valores; el cobro usa el mismo cálculo en preference/link.
 */
export declare const getCheckoutQuote: (req: CustomRequestI, res: Response) => Promise<Response<any, Record<string, any>>>;
//# sourceMappingURL=checkout.controller.d.ts.map