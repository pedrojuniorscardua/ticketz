/// <reference types="jest" />

import User from "../../models/User";
import Ticket from "../../models/Ticket";
import {
  assertSupervisorOwnsTicket,
  canSupervisorReadTicket
} from "../../helpers/linharesSupervisor";

jest.mock("../../models/User", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../models/Message", () => ({ __esModule: true, default: {} }));

const VENDAS = 1;
const ADMINISTRATIVO = 2;
const ADMIN_ID = 2;

const makeUser = (profile: string) =>
  ({ id: 11, companyId: 1, profile, queues: [{ id: VENDAS }] }) as User;
const makeTicket = (data: Partial<Ticket>) =>
  ({ companyId: 1, queueId: VENDAS, isGroup: false, ...data }) as Ticket;

beforeEach(() => {
  (User.findAll as jest.Mock).mockResolvedValue([{ id: ADMIN_ID }]);
});

test.each([
  ["colega na mesma fila", { userId: 3 }, true],
  ["sem dono na fila dele", { userId: null }, true],
  ["propria, mesmo sem fila", { userId: 11, queueId: null }, true],
  ["conversa de administrador", { userId: ADMIN_ID }, false],
  ["fila Administrativo", { userId: 6, queueId: ADMINISTRATIVO }, false],
  ["sem fila, de outro", { userId: 3, queueId: null }, false],
  ["outra empresa", { userId: 3, companyId: 9 }, false]
])("supervisor le: %s", async (_name, data, expected) => {
  expect(
    await canSupervisorReadTicket(makeUser("supervisor"), makeTicket(data))
  ).toBe(expected);
});

test("perfil comum nao ganha a leitura do supervisor", async () => {
  expect(
    await canSupervisorReadTicket(makeUser("user"), makeTicket({ userId: 3 }))
  ).toBe(false);
});

test("supervisor so escreve na conversa dele; demais perfis nao mudam", () => {
  const other = makeTicket({ userId: 3 });
  const own = makeTicket({ userId: 11 });
  const as = (profile: string) => ({ id: "11", profile });

  expect(() => assertSupervisorOwnsTicket(as("supervisor"), other)).toThrow();
  expect(() => assertSupervisorOwnsTicket(as("supervisor"), own)).not.toThrow();
  expect(() => assertSupervisorOwnsTicket(as("user"), other)).not.toThrow();
  expect(() => assertSupervisorOwnsTicket(as("admin"), other)).not.toThrow();
});
