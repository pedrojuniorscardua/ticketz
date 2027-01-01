// Linhares: o MEGA manda abrir a conversa de um cliente ou representante em
//   /conversa#n=<número com o 55>&nome=<nome>&t=<mensagem>
// O que vem depois do # não sai do navegador. O pedido fica guardado nesta aba
// e sai do endereço: assim sobrevive ao login e não fica no histórico.
// O MEGA só usa a página se /conversa.json existir (frontend/public).
import api from "../services/api";

const CHAVE = "linharesConversa";
const VALE_MS = 10 * 60 * 1000; // pedido esquecido não abre conversa horas depois

export const lerPedido = hash => {
  const p = new URLSearchParams((hash || "").replace(/^#/, ""));
  const numero = (p.get("n") || "").replace(/\D/g, "");
  if (!/^\d{10,15}$/.test(numero)) return null;
  return {
    numero,
    nome: (p.get("nome") || "").trim().slice(0, 100),
    texto: p.get("t") || ""
  };
};

export const esquecerPedido = () => sessionStorage.removeItem(CHAVE);

/** O pedido que espera ser aberto nesta aba, ou null. */
export const pedidoGuardado = () => {
  try {
    const p = JSON.parse(sessionStorage.getItem(CHAVE));
    if (p?.numero && Date.now() - p.em < VALE_MS) return p;
  } catch (e) {
    // guardado por outra versão: some abaixo
  }
  esquecerPedido();
  return null;
};

/** Guarda o que veio no endereço e limpa o endereço. Chamada ao abrir o app e a cada clique novo no MEGA. */
export const guardarPedido = () => {
  const { pathname, hash } = window.location;
  if (pathname !== "/conversa" || hash.length < 2) return;
  window.history.replaceState(window.history.state, "", "/conversa");
  const pedido = lerPedido(hash);
  if (pedido) {
    sessionStorage.setItem(
      CHAVE,
      JSON.stringify({ ...pedido, em: Date.now() })
    );
  }
};

// O WhatsApp conhece o mesmo celular com e sem o 9. Só vale para quem já era
// celular com 8 dígitos (começava de 6 a 9): 3333-4444 é fixo, 93333-4444 não é ele.
const semNove = n =>
  String(n || "").replace(/^(55\d{2})9([6-9]\d{7})$/, "$1$2");
export const mesmoNumero = (a, b) => semNove(a) === semNove(b);

export const formatarNumero = n => {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(n);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : n;
};

/** Saída para quem não tem usuário aqui ou quando não deu para abrir. */
export const linkNoComputador = ({ numero, texto }) =>
  `https://wa.me/${numero}${texto ? `?text=${encodeURIComponent(texto)}` : ""}`;

/** O contato do número, criado na hora se ainda não existe (aí o WhatsApp confere o número). Não troca o nome de quem já existe. */
export const acharOuCriarContato = async ({ numero, nome }) => {
  // número com ponto no fim: a busca é só pelo final do número, nunca pelo nome
  const { data } = await api.get("/contacts", {
    params: { searchParam: `${numero.slice(-8)}.` }
  });
  const mesmos = (data.contacts || []).filter(
    c => !c.isGroup && mesmoNumero(c.number, numero)
  );
  if (mesmos.length) return mesmos.find(c => c.number === numero) || mesmos[0];
  const novo = await api.post("/contacts", {
    name: nome || formatarNumero(numero),
    number: numero
  });
  return novo.data;
};

/** As conversas da própria pessoa com o contato, da mais recente para a mais antiga. */
export const minhasConversas = async (contactId, user) => {
  const { data } = await api.get("/tickets", {
    params: {
      contactId,
      queueIds: JSON.stringify((user.queues || []).map(q => q.id))
    }
  });
  return (data.tickets || [])
    .filter(t => (t.userId ?? t.user?.id) === user.id)
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
};

/**
 * A mensagem fica escrita na conversa, para a pessoa conferir e enviar (MessageInputCustom lê este rascunho).
 * O que ela já tinha digitado ali continua, em cima; a mensagem anterior do MEGA em que ela nem mexeu dá lugar à nova.
 */
export const deixarEscrito = (ticketId, texto) => {
  if (!texto) return;
  const campo = `messageDraft-${ticketId}`;
  const doMega = `${CHAVE}-${ticketId}`;
  const escrito = sessionStorage.getItem(campo) || "";
  const dela = escrito !== sessionStorage.getItem(doMega) ? escrito : "";
  if (dela.includes(texto)) return;
  const novo = dela.trim() ? `${dela}\n\n${texto}` : texto;
  sessionStorage.setItem(campo, novo);
  sessionStorage.setItem(doMega, novo);
};
