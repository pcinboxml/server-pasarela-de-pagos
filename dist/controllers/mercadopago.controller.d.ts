import { Request, Response } from "express";
export declare const preferencePago: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
export declare const webHookMP: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
export declare const getPaymentById: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
//# sourceMappingURL=mercadopago.controller.d.ts.map