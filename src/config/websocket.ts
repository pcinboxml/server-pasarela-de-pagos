import { DefaultEventsMap, Server, Socket } from "socket.io";

let io: Server<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, any>;

// export const initSocket = (server: any) => {
//   io = new Server(server, {
//     cors: {
//       origin: ["https://pcinbox-client.vercel.app", "http://localhost:3000"],
//     },
//   });

//   io.on("connection", (socket): void => {
//     console.log("cliente conectado a socket proveedores");

//     // socket.on("data-from-frontend", (data) => {
//     //   console.log("dato obtenido desde el front end");
//     //   processFrontEndData(data);
//     // });

//     socket.on("disconnect", () => {
//       console.log("cliente desconectado");
//     });
//   });
// };

// export const emitToEvent = (to: any, event: string, data: any) => {
//   if (!io) return;
//   io.to(to).emit(event, data);
// };

// export const emitEvent = (event: string, data: any) => {
//   if (!io) return;
//   io.emit(event, data);
// };
