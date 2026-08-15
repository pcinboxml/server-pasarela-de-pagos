import { Request, Response } from "express";
import CustomRequestI from "../interface/customrequest.interface";
export declare const preferencePago: (req: CustomRequestI, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const webHookMP: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const getPaymentById: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
/** Redirección inmediata a /estatusMP en el cliente (sin HTML intermedio). */
export declare const checkoutReturnRedirect: (req: Request, res: Response) => void;
export declare const getPaymentInstallments: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
//# sourceMappingURL=mercadopago.controller.d.ts.map