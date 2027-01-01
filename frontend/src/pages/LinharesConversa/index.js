// Linhares: abre a conversa de quem foi clicado no MEGA (cliente ou representante).
//  - a pessoa já tem conversa aberta com ele: vai direto para ela
//  - senão, a janela de conversa nova vem preenchida e espera um clique. Não cria
//    sozinha de propósito: fechar uma conversa manda a pesquisa de satisfação,
//    mesmo que ninguém tenha escrito nada
// A mensagem do MEGA fica escrita na conversa. Nada é enviado por aqui.
import React, { useContext, useEffect, useRef, useState } from "react";
import { useHistory } from "react-router-dom";
import Button from "@material-ui/core/Button";
import CircularProgress from "@material-ui/core/CircularProgress";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import NewTicketModal from "../../components/NewTicketModal";
import { AuthContext } from "../../context/Auth/AuthContext";
import { i18n } from "../../translate/i18n";
import {
  acharOuCriarContato,
  deixarEscrito,
  esquecerPedido,
  formatarNumero,
  guardarPedido,
  linkNoComputador,
  minhasConversas,
  pedidoGuardado
} from "../../helpers/linharesConversa";

const noEscape = { interpolation: { escapeValue: false } };

const useStyles = makeStyles(theme => ({
  root: {
    height: "100%",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    textAlign: "center",
    gap: theme.spacing(2),
    padding: theme.spacing(3)
  },
  botoes: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: theme.spacing(1)
  }
}));

const textoDoErro = err => {
  const codigo = err?.response?.data?.error || err?.message || "ERR_UNKNOWN";
  return i18n.exists(`backendErrors.${codigo}`)
    ? i18n.t(`backendErrors.${codigo}`)
    : codigo;
};

const LinharesConversa = () => {
  const classes = useStyles();
  const history = useHistory();
  const { user } = useContext(AuthContext);
  const [pedido, setPedido] = useState(pedidoGuardado);
  const [contato, setContato] = useState(null);
  const [erro, setErro] = useState("");
  const [desistiu, setDesistiu] = useState(false);

  // Outro clique no MEGA com esta página aberta só muda o que vem depois do #
  useEffect(() => {
    const ouvir = () => {
      guardarPedido();
      setPedido(pedidoGuardado());
    };
    window.addEventListener("hashchange", ouvir);
    return () => window.removeEventListener("hashchange", ouvir);
  }, []);

  // A criação leva um instante: se nesse meio-tempo clicaram em outra pessoa no
  // MEGA, a resposta que chega é de quem já não interessa
  const pedidoAtual = useRef(pedido);
  pedidoAtual.current = pedido;

  const irPara = ticket => {
    if (pedidoAtual.current !== pedido) return;
    deixarEscrito(ticket.id, pedido.texto);
    esquecerPedido();
    history.replace(`/tickets/${ticket.uuid}`);
  };

  const userId = user?.id;
  useEffect(() => {
    if (!pedido || !userId) return undefined;
    let vale = true;
    setErro("");
    setContato(null);
    setDesistiu(false);
    (async () => {
      try {
        const achado = await acharOuCriarContato(pedido);
        const conversas = await minhasConversas(achado.id, user);
        if (!vale) return;
        const aberta = conversas.find(t => t.status === "open");
        if (aberta) irPara(aberta);
        else {
          // mesmo número da loja e mesma fila da última conversa dele comigo
          const [ultima] = conversas;
          setContato({
            id: achado.id,
            name: achado.name,
            number: achado.number,
            whatsappId: ultima?.whatsappId || null,
            queueId: ultima?.queueId || null
          });
        }
      } catch (err) {
        if (vale) setErro(textoDoErro(err));
      }
    })();
    return () => {
      vale = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido, userId]);

  const fechouJanela = ticket => {
    if (ticket?.uuid) irPara(ticket);
    else if (pedidoAtual.current === pedido) {
      esquecerPedido(); // desistiu: não volta sozinho num login seguinte
      setContato(null);
      setDesistiu(true);
    }
  };

  const quem = pedido && (pedido.nome || formatarNumero(pedido.numero));
  const parado = !pedido || erro || desistiu;

  return (
    <div className={classes.root} aria-live="polite">
      {!parado && !contato && <CircularProgress size={32} />}
      <Typography variant="h6" component="h1">
        {!pedido
          ? i18n.t("linharesConversa.nada")
          : i18n.t(
              parado ? "linharesConversa.naoAbriu" : "linharesConversa.abrindo",
              { quem, ...noEscape }
            )}
      </Typography>
      {erro && (
        <Typography color="error" role="alert">
          {erro}
        </Typography>
      )}
      {parado && (
        <div className={classes.botoes}>
          {pedido && (
            <Button
              variant="contained"
              color="primary"
              onClick={() => setPedido({ ...pedido })}
            >
              {i18n.t("linharesConversa.deNovo")}
            </Button>
          )}
          {erro && (
            <Button
              variant="outlined"
              href={linkNoComputador(pedido)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {i18n.t("linharesConversa.noComputador")}
            </Button>
          )}
          <Button
            variant="outlined"
            onClick={() => {
              esquecerPedido();
              history.push("/tickets");
            }}
          >
            {i18n.t("linharesConversa.atendimentos")}
          </Button>
        </div>
      )}
      <NewTicketModal
        modalOpen={!!contato}
        contact={contato}
        onClose={fechouJanela}
      />
    </div>
  );
};

export default LinharesConversa;
