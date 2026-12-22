// Linhares: perfil "supervisor" — le as conversas dos colegas nas filas dele,
// sem as dos administradores e sem poder responder (o backend tambem barra).
export const isSupervisor = user => user?.profile === "supervisor";

// Conversa que o supervisor so pode ler: tem dono e nao e ele. As pendentes
// seguem a regra de qualquer atendente (precisa aceitar).
export const isReadOnlyForUser = (user, ticket) =>
  isSupervisor(user) &&
  !!ticket?.id &&
  !ticket.isGroup &&
  ticket.status !== "pending" &&
  ticket.userId !== user.id;
