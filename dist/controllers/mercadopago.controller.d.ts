import { Request, Response } from "express";
export declare const preferencePago: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
export declare const webHookMP: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
/** Reutiliza la lógica del webhook cuando el usuario vuelve de MP antes de que llegue la notificación. */
export declare function reconcileMercadoPagoPayment(paymentId: string): Promise<void>;
export declare const getPaymentById: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
/** Redirección inmediata a /estatusMP en el cliente (sin HTML intermedio). */
export declare const checkoutReturnRedirect: (req: Request, res: Response) => void;
//# sourceMappingURL=mercadopago.controller.d.ts.map