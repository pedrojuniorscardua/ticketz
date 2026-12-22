/// <reference types="jest" />

import { createServer, Server } from "http";
import { AddressInfo } from "net";
import { sign } from "jsonwebtoken";
import { io as connect, Socket } from "socket.io-client";
import authConfig from "../../config/auth";
import User from "../../models/User";
import Ticket from "../../models/Ticket";
import { initIO, getIO, closeIO } from "../../libs/socket";

jest.mock("../../config/auth", () => ({
  __esModule: true,
  default: { secret: "segredo-de-teste" }
}));
jest.mock("../../models/User", () => ({
  __esModule: true,
  default: { findByPk: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../models/Ticket", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../models/Message", () => ({ __esModule: true, default: {} }));
jest.mock("../../models/Queue", () => ({ __esModule: true, default: {} }));
jest.mock("../../models/UserSocketSession", () => ({
  __esModule: true,
  default: {
    update: jest.fn().mockResolvedValue([0]),
    create: jest.fn().mockResolvedValue({}),
    count: jest.fn().mockResolvedValue(0)
  }
}));
jest.mock("../../helpers/CheckSettings", () => ({
  GetCompanySetting: jest.fn().mockResolvedValue("disabled")
}));

const tickets: Record<string, Partial<Ticket>> = {
  "102": { companyId: 1, userId: 3, queueId: 1 }, // colega em Vendas
  "103": { companyId: 1, userId: 2, queueId: 1 }, // administrador em Vendas
  "104": { companyId: 1, userId: 6, queueId: 2 } // Administrativo
};

let server: Server;
let client: Socket;

const roomsOf = async (profile: string) => {
  (User.findByPk as jest.Mock).mockResolvedValue({
    id: 11,
    companyId: 1,
    profile,
    super: false,
    queues: [{ id: 1 }],
    save: jest.fn()
  });
  const { port } = server.address() as AddressInfo;
  client = connect(`http://127.0.0.1:${port}`, {
    query: { token: sign({ id: 11 }, authConfig.secret) },
    transports: ["websocket"]
  });
  await new Promise<void>(resolve => {
    client.on("ready", () => resolve());
  });
  client.emit("joinTickets", "open");
  client.emit("joinTickets", "pending");
  Object.keys(tickets).forEach(id => client.emit("joinChatBox", id));
  await new Promise(resolve => {
    setTimeout(resolve, 300);
  });
  return [...getIO().sockets.sockets.get(client.id).rooms];
};

beforeAll(async () => {
  (User.findAll as jest.Mock).mockResolvedValue([{ id: 2 }]);
  (Ticket.findByPk as jest.Mock).mockImplementation(async id => tickets[id]);
  server = createServer();
  initIO(server);
  await new Promise<void>(resolve => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
});

afterEach(() => client?.disconnect());
afterAll(async () => {
  await closeIO();
});

test("supervisor acompanha as filas dele e so as conversas dos colegas", async () => {
  const rooms = await roomsOf("supervisor");
  expect(rooms).toEqual(
    expect.arrayContaining(["queue-1-open", "queue-1-pending", "102"])
  );
  expect(rooms).not.toEqual(expect.arrayContaining(["103"]));
  expect(rooms).not.toEqual(expect.arrayContaining(["104"]));
  expect(rooms.filter(r => r.startsWith("company-1-"))).toEqual([
    "company-1-mainchannel"
  ]);
});

test("atendente comum continua so com as pendentes da fila", async () => {
  const rooms = await roomsOf("user");
  expect(rooms).toContain("queue-1-pending");
  ["queue-1-open", "102", "103", "104"].forEach(room =>
    expect(rooms).not.toContain(room)
  );
});
