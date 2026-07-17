import { NextFunction, Response } from "express";
import "../config/loadEnv";
import CustomRequestI from "./../interface/customrequest.interface";
export declare const MiddleAuthRoute: (req: CustomRequestI, res: Response, next: NextFunction) => Promise<Response<any, Record<string, any>> | undefined>;
/** Auth opcional: si hay token válido setea req.idUser; si no, continúa (p. ej. retorno de Mercado Pago). */
export declare const MiddleAuthRouteOptional: (req: CustomRequestI, res: Response, next: NextFunction) => Promise<void>;
//# sourceMappingURL=index.middleware.d.ts.map