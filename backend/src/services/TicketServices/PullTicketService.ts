import { QueryTypes } from "sequelize";
import AppError from "../../errors/AppError";
import sequelize from "../../database";
import { GetCompanySetting } from "../../helpers/CheckSettings";
import { getIO } from "../../libs/socket";
import Contact from "../../models/Contact";
import Queue from "../../models/Queue";
import Ticket from "../../models/Ticket";
import User from "../../models/User";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { CreatePrivateNoteService } from "../MessageServices/PrivateNoteService";
import UpdateTicketService from "./UpdateTicketService";
import { pickQueueForUser, recordTicketPull } from "./LinharesTicketPulls";

interface Request {
  ticketId: number;
  companyId: number;
  requesterId: number;
}

/**
 * Linhares: numero de vendedor (linhares_conexao_vendedor) so pode ser puxado
 * pelo dono do numero ou por admin — senao a pessoa responderia o cliente
 * pelo celular de outro vendedor.
 */
const assertNotOtherVendorConnection = async (
  whatsappId: number,
  requester: User
) => {
  if (requester.profile === "admin") return;
  try {
    const owners = await sequelize.query<{ userId: number }>(
      `SELECT "userId" FROM linhares_conexao_vendedor WHERE "whatsappId" = :whatsappId`,
      { replacements: { whatsappId }, type: QueryTypes.SELECT }
    );
    if (owners.length && owners[0].userId !== requester.id) {
      throw new AppError("ERR_LINHARES_PULL_VENDOR_CONNECTION", 403);
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    logger.debug({ error }, "linhares_conexao_vendedor unavailable");
  }
};

/**
 * Linhares: "puxar" a conversa de um contato que esta com outro atendente (ou
 * aguardando numa fila que nao e a de quem puxa). A conversa passa na hora
 * para quem puxou, sem nenhuma mensagem ao cliente; quem estava com ela
 * recebe so um aviso (toast + notificacao) e fica uma nota interna na
 * conversa. A puxada fica registrada para o botao "Devolver".
 * Setting linharesAllowPull = "disabled" deixa so os admins puxarem.
 */
const PullTicketService = async ({
  ticketId,
  companyId,
  requesterId
}: Request): Promise<Ticket> => {
  const requester = await User.findOne({
    where: { id: requesterId, companyId },
    include: [{ model: Queue, as: "queues", attributes: ["id"] }]
  });
  if (!requester) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  if (
    requester.profile !== "admin" &&
    (await GetCompanySetting(companyId, "linharesAllowPull", "enabled")) ===
      "disabled"
  ) {
    throw new AppError("ERR_LINHARES_PULL_DISABLED", 403);
  }

  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId },
    include: [
      {
        model: Contact,
        as: "contact",
        attributes: ["id", "name", "number", "isGroup"]
      },
      { model: User, as: "user", attributes: ["id", "name"] },
      {
        model: Whatsapp,
        as: "whatsapp",
        attributes: ["id", "name"],
        include: [{ model: Queue, as: "queues", attributes: ["id"] }]
      }
    ]
  });

  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }
  if (!["open", "pending"].includes(ticket.status)) {
    throw new AppError("ERR_TICKET_NOT_ACTIVE", 400);
  }
  if (ticket.isGroup || ticket.contact?.isGroup) {
    throw new AppError("ERR_LINHARES_PULL_GROUP", 400);
  }
  if (ticket.userId === requester.id) {
    throw new AppError("ERR_TRANSFER_REQUEST_OWN_TICKET", 400);
  }

  await assertNotOtherVendorConnection(ticket.whatsappId, requester);

  const previousOwner = ticket.user
    ? { id: ticket.user.id, name: ticket.user.name }
    : null;
  const queueId = pickQueueForUser(requester, ticket.whatsapp, ticket.queueId);

  // Sem reqUserId: a regra "nao-admin so mexe no proprio ticket" nao vale
  // aqui (quem puxa ainda nao e o dono). dontRunChatbot: nada de mensagem de
  // aceite/transferencia nem de menu para o cliente.
  const { ticket: pulled } = await UpdateTicketService({
    ticketData: { status: "open", userId: requester.id, queueId },
    ticketId: ticket.id,
    companyId,
    dontRunChatbot: true
  });

  await recordTicketPull({
    ticketId: ticket.id,
    companyId,
    fromUserId: previousOwner?.id || null,
    fromQueueId: ticket.queueId || null,
    toUserId: requester.id
  });

  try {
    await CreatePrivateNoteService({
      ticket: pulled,
      body: previousOwner
        ? `🔀 ${requester.name} puxou esta conversa de ${previousOwner.name}.`
        : `🔀 ${requester.name} puxou esta conversa da fila.`,
      userId: requester.id
    });
  } catch (error) {
    logger.warn(
      { ticketId: ticket.id, message: error?.message },
      "linhares pull: nota interna nao gravada"
    );
  }

  if (previousOwner) {
    getIO()
      .to(`user-${previousOwner.id}`)
      .emit(`company-${companyId}-linhares-notice`, {
        action: "pulled",
        ticket: {
          id: pulled.id,
          uuid: pulled.uuid,
          status: pulled.status,
          userId: pulled.userId
        },
        contact: {
          id: ticket.contact.id,
          name: ticket.contact.name,
          number: ticket.contact.number
        },
        from: { id: requester.id, name: requester.name },
        previousUserId: previousOwner.id
      });
  }

  logger.info(
    {
      ticketId: ticket.id,
      from: previousOwner?.id || null,
      to: requester.id,
      queueId
    },
    "linhares pull: conversa puxada"
  );

  return pulled;
};

export default PullTicketService;
