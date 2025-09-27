import { DefaultEventsMap, Server } from "socket.io";

let io: Server<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, any>;

export const setSocketInstance = (
  ioInstance: Server<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, any>
) => {
  io = ioInstance;
};

export const emitToEvent = (to: any, event: string, data: any) => {
  if (io!) {
    io.to(to).emit(event, data);
  } else {
    console.log("Socket.io no configurado");
  }
};
