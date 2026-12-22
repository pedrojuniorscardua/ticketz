import { Request, Response } from "express";
import { Mutex } from "async-mutex";
import { getIO } from "../libs/socket";
import Ticket from "../models/Ticket";
import AppError from "../errors/AppError";
import ShowUserService from "../services/UserServices/ShowUserService";
import {
  canSupervisorReadTicket,
  isSupervisor
} from "../helpers/linharesSupervisor";

import CreateTicketService from "../services/TicketServices/CreateTicketService";
import DeleteTicketService from "../services/TicketServices/DeleteTicketService";
import ListTicketsService from "../services/TicketServices/ListTicketsService";
import ShowTicketUUIDService from "../services/TicketServices/ShowTicketFromUUIDService";
import ShowTicketService from "../services/TicketServices/ShowTicketService";
import UpdateTicketService from "../services/TicketServices/UpdateTicketService";
import RequestTicketTransferService from "../services/TicketServices/RequestTicketTransferService";
import PullTicketService from "../services/TicketServices/PullTicketService";
import ReturnTicketService, {
  ShowReturnablePullService
} from "../services/TicketServices/ReturnTicketService";
import ListTicketsServiceKanban from "../services/TicketServices/ListTicketsServiceKanban";

type IndexQuery = {
  isSearch?: string;
  searchParam: string;
  pageNumber?: string;
  nextUpdatedAt?: string;
  nextTicketId?: string;
  status: string;
  groups: string;
  date: string;
  updatedAt?: string;
  minUpdatedAt?: string;
  showAll: string;
  withUnreadMessages: string;
  notClosed: string;
  all: string;
  queueIds: string;
  whatsappIds?: string;
  contactId: string;
  tags: string;
  users: string;
};

interface TicketData {
  contactId: number;
  status: string;
  queueId: number;
  userId: number;
  // Linhares: conexão escolhida na nova conversa (padrão da empresa se vazio)
  whatsappId?: number;
  // Linhares: abrir outra conversa mesmo tendo uma própria em outro número
  allowParallelOwn?: boolean;
}

const updateMutex = new Mutex();

export const index = async (req: Request, res: Response): Promise<Response> => {
  const {
    nextUpdatedAt,
    nextTicketId,
    status,
    groups,
    date,
    updatedAt,
    minUpdatedAt,
    isSearch,
    searchParam,
    showAll,
    queueIds: queueIdsStringified,
    whatsappIds: whatsappIdsStringified,
    contactId,
    tags: tagIdsStringified,
    users: userIdsStringified,
    withUnreadMessages,
    notClosed,
    all
  } = req.query as IndexQuery;

  const userId = req.user.id;
  const { companyId } = req.user;

  let queueIds: number[] = [];
  let whatsappIds: number[] | undefined;
  let tagsIds: number[] = [];
  let usersIds: number[] = [];

  if (queueIdsStringified) {
    queueIds = JSON.parse(queueIdsStringified);
  }

  if (whatsappIdsStringified) {
    whatsappIds = JSON.parse(whatsappIdsStringified);
  }

  if (tagIdsStringified) {
    tagsIds = JSON.parse(tagIdsStringified);
  }

  if (userIdsStringified) {
    usersIds = JSON.parse(userIdsStringified);
  }

  const { tickets, count } = await ListTicketsService({
    isSearch: isSearch === "true",
    searchParam,
    contactId: Number(contactId) || undefined,
    tags: tagsIds,
    users: usersIds,
    nextUpdatedAt,
    status,
    groups,
    date,
    updatedAt,
    minUpdatedAt,
    showAll,
    userId,
    queueIds,
    whatsappIds,
    withUnreadMessages,
    notClosed: !!notClosed,
    all: !!all,
    companyId
  });

  return res.status(200).json({
    tickets,
    count
  });
};

export const kanban = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const {
    pageNumber,
    status,
    date,
    updatedAt,
    searchParam,
    showAll,
    queueIds: queueIdsStringified,
    tags: tagIdsStringified,
    users: userIdsStringified,
    withUnreadMessages
  } = req.query as IndexQuery;

  const userId = req.user.id;
  const { companyId } = req.user;

  let queueIds: number[] = [];
  let tagsIds: number[] = [];
  let usersIds: number[] = [];

  if (queueIdsStringified) {
    queueIds = JSON.parse(queueIdsStringified);
  }

  if (tagIdsStringified) {
    tagsIds = JSON.parse(tagIdsStringified);
  }

  if (userIdsStringified) {
    usersIds = JSON.parse(userIdsStringified);
  }

  const { tickets, count, hasMore } = await ListTicketsServiceKanban({
    searchParam,
    tags: tagsIds,
    users: usersIds,
    pageNumber,
    status,
    date,
    updatedAt,
    showAll,
    userId,
    queueIds,
    withUnreadMessages,
    companyId
  });

  return res.status(200).json({ tickets, count, hasMore });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const {
    contactId,
    userId,
    queueId,
    whatsappId,
    allowParallelOwn
  }: TicketData = req.body;
  const { companyId } = req.user;

  const ticket = await CreateTicketService({
    contactId,
    userId,
    companyId,
    queueId,
    whatsappId,
    requesterId: Number(req.user.id),
    allowParallelOwn: allowParallelOwn === true
  });

  const io = getIO();
  io.to(`company-${companyId}-${ticket.status}`)
    .to(`queue-${ticket.queueId}-${ticket.status}`)
    .emit(`company-${companyId}-ticket`, {
      action: "update",
      ticket
    });

  return res.status(200).json(ticket);
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const contact = await ShowTicketService(ticketId, companyId);

  return res.status(200).json(contact);
};

export const showFromUUID = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { uuid } = req.params;

  const ticket: Ticket = await ShowTicketUUIDService(uuid);

  // Linhares: link direto nao abre ao supervisor conversa fora do alcance dele
  if (
    isSupervisor(req.user) &&
    !ticket.isGroup &&
    !(await canSupervisorReadTicket(await ShowUserService(req.user.id), ticket))
  ) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  return res.status(200).json(ticket);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;

  const { ticket } = await updateMutex.runExclusive(async () => {
    const result = await UpdateTicketService({
      ticketData: req.body,
      ticketId: Number.parseInt(ticketId, 10),
      reqUserId: Number(req.user.id)
    });
    return result;
  });

  return res.status(200).json(ticket);
};

// Linhares: pedir a transferencia de um contato que esta com outro atendente
export const requestTransfer = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const note = await RequestTicketTransferService({
    ticketId: Number.parseInt(ticketId, 10),
    companyId,
    requesterId: Number(req.user.id)
  });

  return res.status(200).json(note);
};

// Linhares: puxar para si a conversa de um contato que esta com outro
// atendente (quem estava com ela so recebe um aviso)
export const pull = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const ticket = await updateMutex.runExclusive(async () =>
    PullTicketService({
      ticketId: Number.parseInt(ticketId, 10),
      companyId,
      requesterId: Number(req.user.id)
    })
  );

  return res.status(200).json(ticket);
};

// Linhares: para quem a conversa puxada pode ser devolvida (vazio = nada)
export const showPull = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const returnable = await ShowReturnablePullService(
    Number.parseInt(ticketId, 10),
    companyId
  );

  return res.status(200).json({ returnable });
};

// Linhares: devolver a conversa puxada ao atendente anterior (ou a fila)
export const returnPulled = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const result = await updateMutex.runExclusive(async () =>
    ReturnTicketService({
      ticketId: Number.parseInt(ticketId, 10),
      companyId,
      requesterId: Number(req.user.id)
    })
  );

  return res.status(200).json(result);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  await ShowTicketService(ticketId, companyId);

  const ticket = await DeleteTicketService(ticketId);

  const io = getIO();
  io.to(ticketId)
    .to(`company-${companyId}-${ticket.status}`)
    .to(`company-${companyId}-notification`)
    .to(`queue-${ticket.queueId}-${ticket.status}`)
    .to(`queue-${ticket.queueId}-notification`)
    .emit(`company-${companyId}-ticket`, {
      action: "delete",
      ticketId: +ticketId
    });

  return res.status(200).json({ message: "ticket deleted" });
};
