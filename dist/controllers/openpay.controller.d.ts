import { Request, Response } from "express";
import CustomRequestI from "../interface/customrequest.interface";
export declare const generateLinkOpenPay: (req: CustomRequestI, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const getDataOrderOpenPay: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
export declare const WebhookOpenPay: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const retryPaymentOpenPay: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
export declare const cancelledPaymantOpenPay: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const linkPayOnline: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const linkHtmlOnline: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const retryLinkPayOnline: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const changeStatusShipOrdenInvitado: (req: Request, res: Response) => Promise<Response<any, Record<string, any>> | undefined>;
export declare const updateStatusShipByOrden: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const updateStatusPayByOrden: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
//# sourceMappingURL=openpay.controller.d.ts.map