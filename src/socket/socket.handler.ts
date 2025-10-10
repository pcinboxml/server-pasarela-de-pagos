import { DefaultEventsMap, Server } from "socket.io";
import { setSocketInstance } from "./../services/webhook";

export const setupSocket = (
  io: Server<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, any>
) => {
  setSocketInstance(io);

  io.on("connection", (socket): void => {
    console.log("cliente conectado a socket pagos");

    socket.on("idUser", (idUser) => {
      socket.join(idUser);
    });

    socket.on("disconnect", () => {
      console.log("cliente desconectado");
    });
  });
};
