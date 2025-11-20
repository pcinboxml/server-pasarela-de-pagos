import { Request, Response } from "express";
export declare const generateLinkOpenPay: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
export declare const getDataOrderOpenPay: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
export declare const WebhookOpenPay: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
export declare const retryPaymentOpenPay: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
export declare const cancelledPaymantOpenPay: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
//# sourceMappingURL=openpay.controller.d.ts.map