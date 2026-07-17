import { Response } from "express";
import CustomRequestI from "../interface/customrequest.interface";
/**
 * Cotización server-side: precios de productos, envío y seguro.
 * Con `partial: true` calcula solo grupos con método de envío seleccionado.
 */
export declare const getCalculateGroupQuote: (req: CustomRequestI, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const getCheckoutQuote: (req: CustomRequestI, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const getCheckoutEligibility: (req: CustomRequestI, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const validateDelivery: (req: CustomRequestI, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const validateCheckout: (req: CustomRequestI, res: Response) => Promise<Response<any, Record<string, any>>>;
//# sourceMappingURL=checkout.controller.d.ts.map