import "server-only";
import { reports } from "@/lib/db";
import { lerArquivo } from "@/lib/repo/arquivos";
import { configEvolution, destinoWhatsapp, enviarDocumento, enviarTexto, ErroEvolution, formatarDestino, LIMITE_DOCUMENTO } from "@/lib/evolution";

/*
 * Mensagens de WhatsApp do ReportS, pela Evolution API: o relatório e o link de aprovação ao cliente, os avisos internos
 * (enviado, aprovado, ajuste) e os testes. Como no e-mail:
 *  - sem a Evolution configurada no .env.local, a mensagem é só registrada ("simulado");
 *  - com WHATSAPP_REDIRECIONAR_PARA (trava de teste), toda mensagem vai para esse número, com o destino original no início;
 *  - a função nunca lança exceção: uma falha vira situação "falhou" no registro, para não desfazer um envio já registrado.
 */

export type TipoWhatsapp = "cliente" | "interno" | "teste";
export type SituacaoWhatsapp = "simulado" | "enviado" | "falhou";

export interface DocumentoWhatsapp {
  nome: string;
  /** Endereço do arquivo do ReportS (`/arquivos/<id>`). */
  url: string;
  tamanho: number;
}

export interface MensagemWhatsapp {
  id: string;
  tipo: TipoWhatsapp;
  para: { nome: string; numero: string };
  texto: string;
  documento: DocumentoWhatsapp | null;
  enviadoEm: string;
  relatorioId: string | null;
  situacao: SituacaoWhatsapp;
  idMensagem: string | null;
  erro: string | null;
  redirecionadoPara: string | null;
}

export type NovaMensagemWhatsapp = Pick<MensagemWhatsapp, "tipo" | "para" | "texto" | "documento" | "relatorioId">;

/** Trava de teste: se definida (telefone com DDD ou grupo), toda mensagem real vai para ela. */
export const whatsappRedirecionarPara = () => {
  const v = process.env.WHATSAPP_REDIRECIONAR_PARA?.trim();
  return v ? destinoWhatsapp(v) : null;
};

/** O WhatsApp sai de verdade (Evolution configurada). */
export const whatsappReal = () => !!configEvolution();

async function enviarDeVerdade(m: NovaMensagemWhatsapp, destino: string, redirecionado: boolean): Promise<string | null> {
  const c = configEvolution()!;
  const texto = redirecionado ? `[TESTE → ${m.para.nome} ${formatarDestino(m.para.numero)}]\n\n${m.texto}` : m.texto;
  const id = await enviarTexto(c, destino, texto);
  if (m.documento) {
    if (m.documento.tamanho > LIMITE_DOCUMENTO) return id;
    const arquivo = m.documento.url.startsWith("/arquivos/") ? await lerArquivo(m.documento.url.slice("/arquivos/".length)) : null;
    if (!arquivo) throw new ErroEvolution(`O texto foi enviado, mas o PDF não foi encontrado (${m.documento.nome}).`);
    try {
      await enviarDocumento(c, destino, { nome: m.documento.nome, dados: arquivo.dados, legenda: "" });
    } catch (e) {
      throw new ErroEvolution(`O texto foi enviado, mas o PDF não: ${e instanceof Error ? e.message : "erro desconhecido"}`);
    }
  }
  return id;
}

export async function enviarWhatsapp(m: NovaMensagemWhatsapp): Promise<MensagemWhatsapp> {
  const id = crypto.randomUUID();
  const msg: MensagemWhatsapp = { ...m, id, enviadoEm: new Date().toISOString(), situacao: "simulado", idMensagem: null, erro: null, redirecionadoPara: null };

  const destino = destinoWhatsapp(m.para.numero);
  if (!destino) {
    msg.situacao = "falhou";
    msg.erro = "Número inválido: use o telefone com DDD ou o código do grupo.";
  } else if (whatsappReal()) {
    msg.redirecionadoPara = whatsappRedirecionarPara();
    try {
      msg.idMensagem = await enviarDeVerdade(m, msg.redirecionadoPara ?? destino, !!msg.redirecionadoPara);
      msg.situacao = "enviado";
    } catch (e) {
      msg.situacao = "falhou";
      msg.erro = e instanceof Error ? e.message : "Falha ao enviar pelo WhatsApp.";
      // Sem número no log (dado pessoal) e sem a chave.
      console.error(`[whatsapp] envio ${id} falhou: ${msg.erro}`);
    }
  }

  await reports.mensagemWhatsapp.create({
    data: {
      id,
      tipo: msg.tipo,
      paraNome: msg.para.nome,
      paraNumero: msg.para.numero,
      texto: msg.texto,
      documento: msg.documento ? { ...msg.documento } : undefined,
      enviadoEm: new Date(msg.enviadoEm),
      relatorioId: msg.relatorioId,
      situacao: msg.situacao,
      idMensagem: msg.idMensagem,
      erro: msg.erro,
      redirecionadoPara: msg.redirecionadoPara,
    },
  });
  return msg;
}

/** Registro: os mais recentes primeiro (os últimos `limite`). */
export async function listarMensagensWhatsapp(limite = 300): Promise<MensagemWhatsapp[]> {
  const linhas = await reports.mensagemWhatsapp.findMany({ orderBy: { enviadoEm: "desc" }, take: limite });
  return linhas.map((m) => ({
    id: m.id,
    tipo: m.tipo as TipoWhatsapp,
    para: { nome: m.paraNome, numero: m.paraNumero },
    texto: m.texto,
    documento: m.documento as unknown as DocumentoWhatsapp | null,
    enviadoEm: m.enviadoEm.toISOString(),
    relatorioId: m.relatorioId,
    situacao: m.situacao as SituacaoWhatsapp,
    idMensagem: m.idMensagem,
    erro: m.erro,
    redirecionadoPara: m.redirecionadoPara,
  }));
}
