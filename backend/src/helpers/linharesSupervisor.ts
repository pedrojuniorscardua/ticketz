import AppError from "../errors/AppError";
import Message from "../models/Message";
import Ticket from "../models/Ticket";
import User from "../models/User";

/**
 * Linhares: perfil "supervisor" — um atendente comum que tambem LE as
 * conversas dos colegas, com estes limites:
 *   - so as conversas das filas em que ele esta (o Administrativo fica fora
 *     se ele nao for dessa fila);
 *   - nunca as conversas que estao com um administrador;
 *   - somente leitura: nao responde, nao marca como lida, nao fecha nem
 *     transfere a conversa de outro (para assumir, usa "Puxar para mim").
 * Em todo o resto vale como perfil "user" (as checagens do sistema sao
 * "profile !== admin").
 */
export const SUPERVISOR_PROFILE = "supervisor";

type WithProfile = { profile?: string } | null | undefined;

export const isSupervisor = (user: WithProfile): boolean =>
  user?.profile === SUPERVISOR_PROFILE;

/** Donos cujas conversas o supervisor nao ve. */
export const getAdminUserIds = async (companyId: number): Promise<number[]> => {
  const admins = await User.findAll({
    where: { companyId, profile: "admin" },
    attributes: ["id"]
  });
  return admins.map(admin => admin.id);
};

/** `user` precisa vir com as filas carregadas. */
export const canSupervisorReadTicket = async (
  user: User,
  ticket: Ticket | null
): Promise<boolean> => {
  if (!ticket || !isSupervisor(user) || ticket.companyId !== user.companyId) {
    return false;
  }
  if (ticket.userId === user.id) return true;
  if (!user.queues?.some(queue => queue.id === ticket.queueId)) return false;
  if (!ticket.userId) return true;
  return !(await getAdminUserIds(user.companyId)).includes(ticket.userId);
};

/** Barra qualquer escrita do supervisor em conversa que nao e dele. */
export const assertSupervisorOwnsTicket = (
  requester: { id: string | number; profile: string },
  ticket: Ticket
): void => {
  if (
    isSupervisor(requester) &&
    !ticket.isGroup &&
    ticket.userId !== Number(requester.id)
  ) {
    throw new AppError("ERR_LINHARES_SUPERVISOR_READ_ONLY", 403);
  }
};

export const assertSupervisorOwnsMessage = async (
  requester: { id: string | number; profile: string; companyId: number },
  messageId: string
): Promise<void> => {
  if (!isSupervisor(requester)) return;
  const message = await Message.findOne({
    where: { id: messageId, companyId: requester.companyId },
    attributes: ["id", "ticketId"],
    include: [
      { model: Ticket, as: "ticket", attributes: ["id", "userId", "isGroup"] }
    ]
  });
  if (message?.ticket) assertSupervisorOwnsTicket(requester, message.ticket);
};
