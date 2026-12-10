import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import User from "../../models/User";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";

/**
 * Linhares: registro das conversas puxadas ("Puxar para mim"), na tabela
 * LinharesTicketPulls. E o que o botao "Devolver" usa para saber para quem a
 * conversa volta.
 */
export interface TicketPull {
  id: number;
  ticketId: number;
  fromUserId: number | null;
  fromQueueId: number | null;
  toUserId: number | null;
  createdAt: Date;
}

/**
 * Fila que a conversa passa a ter com um novo dono: a atual se ele esta
 * nela; senao uma fila dele que tambem atende a conexao do ticket; senao a
 * primeira fila dele. Sem fila nenhuma (admin): mantem a atual.
 */
export const pickQueueForUser = (
  user: User,
  whatsapp: Whatsapp | null,
  currentQueueId: number | null
): number | null => {
  const userQueueIds = (user.queues || []).map(q => q.id);
  if (!userQueueIds.length) return currentQueueId;
  if (currentQueueId && userQueueIds.includes(currentQueueId)) {
    return currentQueueId;
  }
  const whatsappQueueIds = (whatsapp?.queues || []).map(q => q.id);
  const shared = userQueueIds.find(id => whatsappQueueIds.includes(id));
  return shared || userQueueIds[0];
};

export const recordTicketPull = async (pull: {
  ticketId: number;
  companyId: number;
  fromUserId: number | null;
  fromQueueId: number | null;
  toUserId: number;
}): Promise<void> => {
  try {
    await sequelize.query(
      `INSERT INTO "LinharesTicketPulls"
         ("ticketId", "companyId", "fromUserId", "fromQueueId", "toUserId", "createdAt", "updatedAt")
       VALUES (:ticketId, :companyId, :fromUserId, :fromQueueId, :toUserId, :now, :now)`,
      // hora do Node, como a do TicketTraking (comparadas em findReturnablePull)
      { replacements: { ...pull, now: new Date() }, type: QueryTypes.INSERT }
    );
  } catch (error) {
    // sem a tabela (migration nao rodou) a conversa e puxada do mesmo jeito,
    // so nao da para devolver
    logger.warn(
      { ticketId: pull.ticketId, message: error?.message },
      "linhares pull: registro nao gravado"
    );
  }
};

/**
 * A ultima puxada ainda nao devolvida, se a conversa continua com quem puxou
 * e no mesmo ciclo de atendimento (fechar e reabrir cria outro TicketTraking:
 * a puxada antiga deixa de valer).
 */
export const findReturnablePull = async (
  ticketId: number,
  currentUserId: number | null
): Promise<TicketPull | null> => {
  if (!currentUserId) return null;
  try {
    const rows = await sequelize.query<TicketPull>(
      `SELECT p.id, p."ticketId", p."fromUserId", p."fromQueueId", p."toUserId", p."createdAt"
         FROM "LinharesTicketPulls" p
        WHERE p."ticketId" = :ticketId
          AND p."returnedAt" IS NULL
          AND p."createdAt" >= COALESCE(
                (SELECT MAX(tt."createdAt") FROM "TicketTraking" tt
                  WHERE tt."ticketId" = p."ticketId"),
                p."createdAt")
        ORDER BY p.id DESC
        LIMIT 1`,
      { replacements: { ticketId }, type: QueryTypes.SELECT }
    );
    const pull = rows[0];
    if (!pull || pull.toUserId !== currentUserId) return null;
    return pull;
  } catch (error) {
    logger.debug({ ticketId, error }, "LinharesTicketPulls unavailable");
    return null;
  }
};

export const markPullReturned = async (pullId: number): Promise<void> => {
  await sequelize.query(
    `UPDATE "LinharesTicketPulls" SET "returnedAt" = NOW(), "updatedAt" = NOW() WHERE id = :pullId`,
    { replacements: { pullId }, type: QueryTypes.UPDATE }
  );
};
