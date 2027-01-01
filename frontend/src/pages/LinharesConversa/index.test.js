import React from "react";
import { MemoryRouter, Route } from "react-router-dom";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react";
import LinharesConversa from "./index";
import { AuthContext } from "../../context/Auth/AuthContext";
import api from "../../services/api";
import {
  deixarEscrito,
  guardarPedido,
  lerPedido,
  mesmoNumero,
  pedidoGuardado
} from "../../helpers/linharesConversa";

jest.mock("../../services/api", () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock("../../translate/i18n", () => ({
  i18n: {
    t: (key, o) => (o?.quem ? `${key} ${o.quem}` : key),
    exists: key => key === "backendErrors.ERR_CHECK_NUMBER"
  }
}));
// A janela é a do Ticketz e tem as regras dela: aqui só importa o que entra e o que sai
let janela;
jest.mock("../../components/NewTicketModal", () => props => {
  janela = props;
  return null;
});

const ANA = { id: 7, name: "Ana no Ticketz", number: "5527999990000" };
const USER = { id: 3, queues: [{ id: 1, name: "Vendas" }] };
const pedir = (n, nome, t) => {
  window.history.pushState(
    null,
    "",
    `/conversa#${new URLSearchParams({ n, nome, t })}`
  );
  guardarPedido();
};
const servidor = ({ contatos = [ANA], tickets = [] } = {}) =>
  api.get.mockImplementation(rota =>
    Promise.resolve({
      data: rota === "/contacts" ? { contacts: contatos } : { tickets }
    })
  );
const abrir = (user = USER) =>
  render(
    <AuthContext.Provider value={{ user }}>
      <MemoryRouter initialEntries={["/conversa"]}>
        <Route path="/conversa" component={LinharesConversa} />
        <Route
          path="/tickets/:uuid?"
          render={({ match }) => <p>na conversa {match.params.uuid}</p>}
        />
      </MemoryRouter>
    </AuthContext.Provider>
  );

beforeEach(() => {
  jest.resetAllMocks();
  sessionStorage.clear();
  janela = null;
  window.history.replaceState(null, "", "/");
});

describe("o pedido que vem do MEGA", () => {
  test("lê número, nome e mensagem, e recusa o que não é telefone", () => {
    const p = new URLSearchParams({
      n: "5527999990000",
      nome: " Ana & Cia ",
      t: "Olá!\n2 un, 50% + frete #1"
    });
    expect(lerPedido(`#${p}`)).toEqual({
      numero: "5527999990000",
      nome: "Ana & Cia",
      texto: "Olá!\n2 un, 50% + frete #1"
    });
    ["", "#", "#n=123", "#nome=Ana", undefined].forEach(h =>
      expect(lerPedido(h)).toBeNull()
    );
  });

  test("sai do endereço, sobrevive ao login e vence em 10 minutos", () => {
    pedir("5527999990000", "Ana", "Oi");
    expect(window.location.pathname + window.location.hash).toBe("/conversa");
    expect(pedidoGuardado()).toMatchObject({ nome: "Ana", texto: "Oi" });
    const agora = Date.now();
    jest.spyOn(Date, "now").mockReturnValue(agora + 11 * 60 * 1000);
    expect(pedidoGuardado()).toBeNull();
    jest.restoreAllMocks();
    expect(pedidoGuardado()).toBeNull(); // vencido, some de vez
  });

  test("em outra página o # é de quem a fez, e não é tocado", () => {
    window.history.pushState(null, "", "/tickets#n=5527999990000");
    guardarPedido();
    expect([window.location.hash, pedidoGuardado()]).toEqual([
      "#n=5527999990000",
      null
    ]);
  });

  test("o mesmo celular com e sem o 9; fixo não vira celular", () => {
    expect(mesmoNumero("5527999990000", "552799990000")).toBe(true);
    expect(mesmoNumero("5527999990000", "5528999990000")).toBe(false);
    expect(mesmoNumero("5511933334444", "551133334444")).toBe(false);
  });
});

describe("a mensagem escrita", () => {
  const campo = () => sessionStorage.getItem("messageDraft-51");
  test("não apaga o que a pessoa digitou, e troca a do MEGA em que ela nem mexeu", () => {
    deixarEscrito(51, "Orçamento 1");
    deixarEscrito(51, "Orçamento 2");
    expect(campo()).toBe("Orçamento 2");
    sessionStorage.setItem(
      "messageDraft-51",
      "Bom dia! Orçamento 2, com frete"
    );
    deixarEscrito(51, "Orçamento 2"); // clicou de novo no mesmo botão
    expect(campo()).toBe("Bom dia! Orçamento 2, com frete");
    deixarEscrito(51, "Cobrança");
    expect(campo()).toBe("Bom dia! Orçamento 2, com frete\n\nCobrança");
    deixarEscrito(51, "");
    expect(campo()).toBe("Bom dia! Orçamento 2, com frete\n\nCobrança");
  });
  test("depois de enviada, a próxima começa do zero", () => {
    deixarEscrito(51, "Orçamento 1");
    sessionStorage.removeItem("messageDraft-51"); // é o que o campo faz ao enviar
    deixarEscrito(51, "Orçamento 1");
    expect(campo()).toBe("Orçamento 1");
  });
});

describe("a página", () => {
  test("já tem conversa aberta comigo: vai direto, com a mensagem escrita", async () => {
    servidor({
      tickets: [
        {
          id: 50,
          uuid: "velha",
          status: "closed",
          userId: 3,
          updatedAt: "2026-12-30"
        },
        {
          id: 51,
          uuid: "minha",
          status: "open",
          userId: 3,
          updatedAt: "2026-12-20"
        },
        {
          id: 52,
          uuid: "na-fila",
          status: "pending",
          userId: null,
          updatedAt: "2026-12-31"
        }
      ]
    });
    pedir("5527999990000", "Ana", "Seu pedido chegou");
    abrir();
    await screen.findByText("na conversa minha");
    expect(sessionStorage.getItem("messageDraft-51")).toBe("Seu pedido chegou");
    expect(pedidoGuardado()).toBeNull(); // recarregar não abre de novo
    expect(api.get).toHaveBeenCalledWith("/contacts", {
      params: { searchParam: "99990000." }
    });
    expect(api.post).not.toHaveBeenCalled();
  });

  test("sem conversa aberta, não cria sozinha: a janela vem preenchida pela última", async () => {
    servidor({
      tickets: [
        {
          id: 40,
          uuid: "a",
          status: "closed",
          userId: 3,
          whatsappId: 1,
          queueId: 2,
          updatedAt: "2026-11-01"
        },
        {
          id: 41,
          uuid: "b",
          status: "closed",
          userId: 3,
          whatsappId: 5,
          queueId: 1,
          updatedAt: "2026-12-01"
        }
      ]
    });
    pedir("5527999990000", "Ana", "Oi");
    abrir();
    await waitFor(() => expect(janela.modalOpen).toBe(true));
    expect(janela.contact).toEqual({ ...ANA, whatsappId: 5, queueId: 1 });
    expect(api.post).not.toHaveBeenCalled();
    act(() => janela.onClose({ id: 60, uuid: "nova" }));
    await screen.findByText("na conversa nova");
    expect(sessionStorage.getItem("messageDraft-60")).toBe("Oi");
  });

  test("contato que não existe é criado com o nome do MEGA; quem existe só com outro DDD não serve", async () => {
    servidor({ contatos: [{ id: 9, name: "Outra", number: "5528999990000" }] });
    api.post.mockResolvedValue({ data: { ...ANA, id: 77 } });
    pedir("5527999990000", "Ana Souza (Lamesa)", "");
    abrir();
    await waitFor(() => expect(janela.contact?.id).toBe(77));
    expect(api.post.mock.calls).toEqual([
      ["/contacts", { name: "Ana Souza (Lamesa)", number: "5527999990000" }]
    ]);
    act(() => janela.onClose({ id: 61, uuid: "nova" }));
    await screen.findByText("na conversa nova");
    expect(sessionStorage.getItem("messageDraft-61")).toBeNull();
  });

  test("fechar a janela sem abrir dá para tentar de novo ou ir aos atendimentos", async () => {
    servidor();
    pedir("5527999990000", "Ana", "Oi");
    abrir();
    await waitFor(() => expect(janela.modalOpen).toBe(true));
    act(() => janela.onClose());
    await screen.findByText("linharesConversa.naoAbriu Ana");
    expect(janela.modalOpen).toBe(false);
    expect(pedidoGuardado()).toBeNull(); // quem entrar depois não cai nela
    fireEvent.click(screen.getByText("linharesConversa.deNovo"));
    await waitFor(() => expect(janela.modalOpen).toBe(true));
    act(() => janela.onClose());
    fireEvent.click(await screen.findByText("linharesConversa.atendimentos"));
    await screen.findByText(/^na conversa/);
    expect(pedidoGuardado()).toBeNull();
  });

  test("número sem WhatsApp: diz o que houve e deixa sair pelo computador", async () => {
    servidor({ contatos: [] });
    api.post.mockRejectedValue({
      response: { data: { error: "ERR_CHECK_NUMBER" } }
    });
    pedir("552733334444", "Ana", "Oi!");
    abrir();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "backendErrors.ERR_CHECK_NUMBER"
    );
    expect(
      screen.getByRole("link", { name: "linharesConversa.noComputador" }).href
    ).toBe("https://wa.me/552733334444?text=Oi!");
  });

  test("outro clique no MEGA com a página aberta troca a conversa", async () => {
    servidor();
    pedir("5527999990000", "Ana", "Oi");
    abrir();
    await waitFor(() => expect(janela.modalOpen).toBe(true));
    window.history.pushState(
      null,
      "",
      "/conversa#n=5527988881111&nome=Beto&t=Ol%C3%A1"
    );
    act(() => {
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith("/contacts", {
        params: { searchParam: "88881111." }
      })
    );
    expect(pedidoGuardado()).toMatchObject({ nome: "Beto" });
  });

  test("clicou em outra pessoa enquanto a primeira era criada: a resposta atrasada não leva a tela", async () => {
    servidor({
      contatos: [ANA, { id: 8, name: "Beto", number: "5527988881111" }]
    });
    pedir("5527999990000", "Ana", "Oi Ana");
    abrir();
    await waitFor(() => expect(janela.modalOpen).toBe(true));
    const daAna = janela.onClose; // o "Salvar" da Ana já foi clicado
    window.history.pushState(
      null,
      "",
      "/conversa#n=5527988881111&nome=Beto&t=Oi"
    );
    act(() => {
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    act(() => daAna({ id: 60, uuid: "da-ana" }));
    expect(screen.queryByText("na conversa da-ana")).toBeNull();
    expect(pedidoGuardado()).toMatchObject({ nome: "Beto" });
    await waitFor(() => expect(janela.modalOpen).toBe(true));
    act(() => janela.onClose({ id: 61, uuid: "do-beto" }));
    await screen.findByText("na conversa do-beto");
    expect(sessionStorage.getItem("messageDraft-60")).toBeNull();
  });

  test("aberta sem pedido, explica", async () => {
    abrir();
    await screen.findByText("linharesConversa.nada");
    expect(api.get).not.toHaveBeenCalled();
  });
});
