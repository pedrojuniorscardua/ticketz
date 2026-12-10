import AppError from "../../errors/AppError";
import Contact from "../../models/Contact";
import Queue from "../../models/Queue";
import Ticket from "../../models/Ticket";
import User from "../../models/User";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { CreatePrivateNoteService } from "../MessageServices/PrivateNoteService";
import UpdateTicketService from "./UpdateTicketService";
import {
  findReturnablePull,
  markPullReturned,
  pickQueueForUser
} from "./LinharesTicketPulls";

interface Request {
  ticketId: number;
  companyId: number;
  requesterId: number;
}

interface Response {
  ticket: Ticket;
  returnedTo: { id: number; name: string } | null;
}

const loadTicket = (ticketId: number, companyId: number) =>
  Ticket.findOne({
    where: { id: ticketId, companyId },
    include: [
      { model: Contact, as: "contact", attributes: ["id", "name", "number"] },
      {
        model: Whatsapp,
        as: "whatsapp",
        attributes: ["id", "name"],
        include: [{ model: Queue, as: "queues", attributes: ["id"] }]
      }
    ]
  });

/**
 * Linhares: para quem o botao "Devolver" levaria a conversa agora (null =
 * nao ha o que devolver). userId/userName nulos = volta para a fila.
 */
export const ShowReturnablePullService = async (
  ticketId: number,
  companyId: number
): Promise<{ userId: number | null; userName: string | null } | null> => {
  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId },
    attributes: ["id", "status", "userId"]
  });
  if (!ticket || ticket.status !== "open") return null;

  const pull = await findReturnablePull(ticket.id, ticket.userId);
  if (!pull) return null;

  const previous = pull.fromUserId
    ? await User.findOne({
        where: { id: pull.fromUserId, companyId },
        attributes: ["id", "name"]
      })
    : null;

  return {
    userId: previous?.id || null,
    userName: previous?.name || null
  };
};

/**
 * Linhares: quem puxou uma conversa ("Puxar para mim") devolve ao atendente
 * anterior — ou a fila, se ela foi puxada da fila sem dono. Nada vai ao
 * cliente; quem recebe de volta ve a conversa como nao lida, no topo, com o
 * aviso "X transferiu para voce" (o mesmo da transferencia), e fica uma nota
 * interna na conversa.
 */
const ReturnTicketService = async ({
  ticketId,
  companyId,
  requesterId
}: Request): Promise<Response> => {
  const requester = await User.findOne({
    where: { id: requesterId, companyId },
    attributes: ["id", "name", "profile"]
  });
  if (!requester) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const ticket = await loadTicket(ticketId, companyId);
  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }
  if (ticket.status !== "open") {
    throw new AppError("ERR_TICKET_NOT_ACTIVE", 400);
  }
  if (requester.profile !== "admin" && ticket.userId !== requester.id) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const pull = await findReturnablePull(ticket.id, ticket.userId);
  if (!pull) {
    throw new AppError("ERR_LINHARES_NOTHING_TO_RETURN", 400);
  }

  const previous = pull.fromUserId
    ? await User.findOne({
        where: { id: pull.fromUserId, companyId },
        include: [{ model: Queue, as: "queues", attributes: ["id"] }]
      })
    : null;

  // Com reqUserId (quem devolve e o dono ou admin): a conversa chega como
  // nao lida para quem recebe, com o aviso de transferencia. dontRunChatbot:
  // nada de mensagem ao cliente.
  const ticketData = previous
    ? {
        status: "open",
        userId: previous.id,
        queueId: pickQueueForUser(
          previous,
          ticket.whatsapp,
          pull.fromQueueId || ticket.queueId
        )
      }
    : {
        status: "pending",
        userId: null,
        queueId: pull.fromQueueId || ticket.queueId
      };

  const { ticket: returned } = await UpdateTicketService({
    ticketData,
    ticketId: ticket.id,
    reqUserId: requester.id,
    dontRunChatbot: true
  });

  await markPullReturned(pull.id);

  try {
    await CreatePrivateNoteService({
      ticket: returned,
      body: previous
        ? `↩️ ${requester.name} devolveu esta conversa para ${previous.name}.`
        : `↩️ ${requester.name} devolveu esta conversa para a fila.`,
      userId: requester.id
    });
  } catch (error) {
    logger.warn(
      { ticketId: ticket.id, message: error?.message },
      "linhares return: nota interna nao gravada"
    );
  }

  logger.info(
    {
      ticketId: ticket.id,
      from: requester.id,
      to: previous?.id || null,
      queueId: returned.queueId
    },
    "linhares return: conversa devolvida"
  );

  return {
    ticket: returned,
    returnedTo: previous ? { id: previous.id, name: previous.name } : null
  };
};

export default ReturnTicketService;
