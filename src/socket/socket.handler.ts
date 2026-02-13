import { DefaultEventsMap, Server } from "socket.io";

let io: Server<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, any>;

export const setupSocket = (
  socketServer: Server<
    DefaultEventsMap,
    DefaultEventsMap,
    DefaultEventsMap,
    any
  >,
) => {
  // Asignamos la instancia de socket.io globalmente
  io = socketServer;

  io.on("connection", (socket): void => {
    console.log("cliente conectado a socket pagos");

    socket.on("idUser", async (idUser) => {
      socket.join(String(idUser));
    });

    socket.on("disconnect", () => {
      console.log("cliente desconectado");
    });
  });
};

export const emitToEvent = (to: any, event: string, data: any) => {
  if (!io) return;
  io.to(to).emit(event, data);
};

export const emitEvent = (event: string, data: any) => {
  if (!io) return;
  io.emit(event, data);
};
