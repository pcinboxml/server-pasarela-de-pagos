import { DefaultEventsMap, Server } from "socket.io";
export declare const setupSocket: (socketServer: Server<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, any>) => void;
export declare const emitToEvent: (to: any, event: string, data: any) => void;
export declare const emitEvent: (event: string, data: any) => void;
//# sourceMappingURL=socket.handler.d.ts.map