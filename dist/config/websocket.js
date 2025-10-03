"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.emitEvent = exports.emitToEvent = exports.initSocket = void 0;
const socket_io_1 = require("socket.io");
let io;
const initSocket = (server) => {
    io = new socket_io_1.Server(server, {
        cors: {
            origin: ["https://pcinbox-client.vercel.app", "http://localhost:3000"],
        },
    });
    io.on("connection", (socket) => {
        console.log("cliente conectado a socket proveedores");
        // socket.on("data-from-frontend", (data) => {
        //   console.log("dato obtenido desde el front end");
        //   processFrontEndData(data);
        // });
        socket.on("disconnect", () => {
            console.log("cliente desconectado");
        });
    });
};
exports.initSocket = initSocket;
const emitToEvent = (to, event, data) => {
    if (!io)
        return;
    io.to(to).emit(event, data);
};
exports.emitToEvent = emitToEvent;
const emitEvent = (event, data) => {
    if (!io)
        return;
    io.emit(event, data);
};
exports.emitEvent = emitEvent;
//# sourceMappingURL=websocket.js.map