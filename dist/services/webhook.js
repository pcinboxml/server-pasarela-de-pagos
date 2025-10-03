"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.emitToEvent = exports.setSocketInstance = void 0;
let io;
const setSocketInstance = (ioInstance) => {
    io = ioInstance;
};
exports.setSocketInstance = setSocketInstance;
const emitToEvent = (to, event, data) => {
    if (io) {
        io.to(to).emit(event, data);
    }
    else {
        console.log("Socket.io no configurado");
    }
};
exports.emitToEvent = emitToEvent;
//# sourceMappingURL=webhook.js.map