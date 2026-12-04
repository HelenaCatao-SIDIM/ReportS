"use server";

import { revalidatePath } from "next/cache";
import { exigirPermissaoAcao } from "@/lib/dal";
import { PERMISSOES } from "@/lib/permissoes";
import { emailValido } from "@/lib/format";
import { configEvolution, destinoWhatsapp, estadoDaInstancia, formatarDestino, listarGrupos } from "@/lib/evolution";
import { enviarWhatsapp } from "@/lib/whatsapp";
import { lerAvisosWhatsapp, salvarAvisosWhatsapp, salvarCopiaInterna, salvarResponderPara, type DestinoAviso } from "@/lib/repo/configuracoes";
import { mudancasDe, registrarAuditoria } from "@/lib/repo/auditoria";

const MAX_COPIAS = 10;
const MAX_DESTINOS = 10;

export interface EmailsState {
  salvo?: boolean;
  erros?: Partial<Record<"copias" | "responderPara", string>>;
  valores?: { copias: string; responderPara: string };
}

/** Cópia interna dos e-mails (administrativo, financeiro, gestor) e o endereço que recebe as respostas dos clientes. */
export async function salvarEmails(_: EmailsState, fd: FormData): Promise<EmailsState> {
  const usuario = await exigirPermissaoAcao(PERMISSOES.relatoriosGerenciar);
  const copiasTexto = String(fd.get("copias") ?? "");
  const responderPara = String(fd.get("responderPara") ?? "").trim().toLowerCase();
  // Um por linha (também aceita vírgula ou ponto e vírgula), sem repetidos.
  const copias = [...new Set(copiasTexto.split(/[\n,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];

  const erros: NonNullable<EmailsState["erros"]> = {};
  const invalidos = copias.filter((e) => !emailValido(e));
  if (invalidos.length) erros.copias = `E-mail inválido: ${invalidos.slice(0, 3).join(", ")}.`;
  else if (copias.length > MAX_COPIAS) erros.copias = `Informe no máximo ${MAX_COPIAS} e-mails.`;
  if (responderPara && !emailValido(responderPara)) erros.responderPara = "E-mail inválido.";
  if (Object.keys(erros).length) return { erros, valores: { copias: copiasTexto, responderPara } };

  await salvarCopiaInterna(copias);
  await salvarResponderPara(responderPara || null);
  await registrarAuditoria({
    autor: usuario, entidade: "configuracao", rotulo: "E-mails do ReportS (cópia interna e respostas)", acao: "editar",
    mudancas: mudancasDe([
      { campo: "Cópia interna", antes: undefined, depois: copias.join(", ") || "—" },
      { campo: "Respostas para", antes: undefined, depois: responderPara || "—" },
    ]),
  });
  revalidatePath("/admin/configuracoes");
  return { salvo: true, valores: { copias: copias.join("\n"), responderPara } };
}

/** Destinos dos avisos internos no WhatsApp (celulares com DDD ou grupos). Devolve o erro, ou null. */
export async function salvarAvisos(destinos: DestinoAviso[]): Promise<string | null> {
  const usuario = await exigirPermissaoAcao(PERMISSOES.relatoriosGerenciar);
  const limpos: DestinoAviso[] = [];
  for (const d of destinos) {
    const numero = String(d?.numero ?? "").trim();
    const nome = String(d?.nome ?? "").trim().slice(0, 80);
    const destino = destinoWhatsapp(numero);
    if (!destino) return `Destino inválido: “${numero}”. Use o celular com DDD ou escolha um grupo da lista.`;
    if (!limpos.some((x) => destinoWhatsapp(x.numero) === destino)) limpos.push({ numero: numero.includes("@") ? numero : numero.replace(/\D/g, ""), nome: nome || formatarDestino(destino) });
  }
  if (limpos.length > MAX_DESTINOS) return `Informe no máximo ${MAX_DESTINOS} destinos.`;
  await salvarAvisosWhatsapp(limpos);
  await registrarAuditoria({
    autor: usuario, entidade: "configuracao", rotulo: "Avisos internos no WhatsApp", acao: "editar",
    mudancas: mudancasDe([{ campo: "Destinos", antes: undefined, depois: limpos.map((d) => d.nome).join(", ") || "—" }]),
  });
  revalidatePath("/admin/configuracoes");
  return null;
}

/** Grupos de que o número da instância participa, para escolher o grupo dos avisos pelo nome. */
export async function buscarGrupos(): Promise<{ grupos: { id: string; nome: string }[] } | { erro: string }> {
  await exigirPermissaoAcao(PERMISSOES.relatoriosGerenciar);
  const c = configEvolution();
  if (!c) return { erro: "A Evolution API não está configurada no servidor." };
  try {
    return { grupos: await listarGrupos(c) };
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "Não foi possível buscar os grupos." };
  }
}

/** Confere a conexão com a Evolution e manda uma mensagem de teste a cada destino dos avisos. */
export async function enviarTesteWhatsapp(): Promise<{ ok: boolean; texto: string }> {
  await exigirPermissaoAcao(PERMISSOES.relatoriosGerenciar);
  const c = configEvolution();
  if (!c) return { ok: false, texto: "A Evolution API não está configurada no servidor: veja o que falta acima." };
  let estado: string;
  try {
    estado = await estadoDaInstancia(c);
  } catch (e) {
    return { ok: false, texto: e instanceof Error ? e.message : "Não foi possível falar com a Evolution API." };
  }
  if (estado !== "open") return { ok: false, texto: `A instância está "${estado}": o número precisa estar conectado ao WhatsApp (leia o QR code na Evolution).` };
  const destinos = await lerAvisosWhatsapp();
  if (!destinos.length) return { ok: true, texto: "Conexão funcionando. Cadastre e salve um destino para enviar a mensagem de teste." };
  let falhas = 0;
  for (const d of destinos) {
    const m = await enviarWhatsapp({
      tipo: "teste",
      para: d,
      texto: "Teste do ReportS: os avisos de relatório enviado, aprovado e com ajuste pedido chegam aqui.",
      documento: null,
      relatorioId: null,
    });
    if (m.situacao === "falhou") falhas++;
  }
  revalidatePath("/admin/emails");
  return falhas
    ? { ok: false, texto: `Conexão funcionando, mas ${falhas} de ${destinos.length} envios falharam. Veja o motivo na Caixa de saída.` }
    : { ok: true, texto: `Conexão funcionando: mensagem de teste enviada a ${destinos.length} destino(s).` };
}
