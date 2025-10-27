"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.emitEvent = exports.emitToEvent = exports.setupSocket = void 0;
let io;
const setupSocket = (socketServer) => {
    // Asignamos la instancia de socket.io globalmente
    io = socketServer;
    io.on("connection", (socket) => {
        console.log("cliente conectado a socket pagos");
        socket.on("idUser", async (idUser) => {
            socket.join(String(idUser));
        });
        socket.on("disconnect", () => {
            console.log("cliente desconectado");
        });
    });
};
exports.setupSocket = setupSocket;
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
//# sourceMappingURL=socket.handler.js.map