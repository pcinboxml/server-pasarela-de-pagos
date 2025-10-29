import { Request, Response } from "express";
export declare const createOrderCash: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const getOrderCash: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
export declare const weebHook: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
export declare const saveCard: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const getCardByUser: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const paymentWithCard: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const paymentInSucursal: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
export declare const cancelledCompra: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const updateStatusShipByOrden: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const updateStatusPayByOrden: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const removeCardByUser: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
//# sourceMappingURL=stripe.controller.d.ts.map