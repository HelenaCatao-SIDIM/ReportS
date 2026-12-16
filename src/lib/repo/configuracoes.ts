import "server-only";
import { reports } from "@/lib/db";

/*
 * Configurações editadas na Administração (tabela `configuracoes`, chave → valor): o endereço do webhook do n8n dos chamados de
 * suporte, a cópia interna dos e-mails, o endereço que recebe as respostas dos clientes e os destinos dos avisos internos no
 * WhatsApp. Nada aqui é senha ou chave: as credenciais ficam no .env.local do servidor.
 */

const N8N_URL = "n8n.resumo_chamados.url";
/** Chave que uma versão anterior guardava (cifrada); não é mais usada e é apagada ao salvar. */
const N8N_CHAVE_ANTIGA = "n8n.resumo_chamados.chave";

/** Endereço do webhook do n8n, ou null se ainda não foi informado. */
export async function lerUrlN8n(): Promise<string | null> {
  return (await reports.configuracao.findUnique({ where: { chave: N8N_URL } }))?.valor ?? null;
}

export async function salvarUrlN8n(url: string) {
  await reports.$transaction([
    reports.configuracao.upsert({ where: { chave: N8N_URL }, create: { chave: N8N_URL, valor: url }, update: { valor: url } }),
    reports.configuracao.deleteMany({ where: { chave: N8N_CHAVE_ANTIGA } }),
  ]);
}

const COPIA_INTERNA = "email.copia_interna";
const RESPONDER_PARA = "email.responder_para";
const AVISOS_WHATSAPP = "whatsapp.avisos_internos";

async function ler(chave: string) {
  return (await reports.configuracao.findUnique({ where: { chave } }))?.valor ?? null;
}

async function salvar(chave: string, valor: string | null) {
  if (valor === null) await reports.configuracao.deleteMany({ where: { chave } });
  else await reports.configuracao.upsert({ where: { chave }, create: { chave, valor }, update: { valor } });
}

function lista<T>(valor: string | null): T[] {
  try {
    const v = valor ? JSON.parse(valor) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** E-mails internos (administrativo, financeiro, gestor) que recebem uma cópia de cada envio e de cada decisão. */
export async function lerCopiaInterna(): Promise<string[]> {
  return lista<string>(await ler(COPIA_INTERNA)).filter((e) => typeof e === "string");
}

export async function salvarCopiaInterna(emails: string[]) {
  await salvar(COPIA_INTERNA, emails.length ? JSON.stringify(emails) : null);
}

/** Endereço que recebe as respostas dos clientes aos e-mails do ReportS (Reply-To), ou null. */
export async function lerResponderPara(): Promise<string | null> {
  return ler(RESPONDER_PARA);
}

export async function salvarResponderPara(email: string | null) {
  await salvar(RESPONDER_PARA, email || null);
}

export interface DestinoAviso {
  /** Telefone com DDD (só dígitos) ou grupo (`...@g.us`). */
  numero: string;
  /** Nome para mostrar (o do grupo, quando escolhido na lista). */
  nome: string;
}

/** Números ou grupos que recebem os avisos internos (relatório enviado, aprovado, ajuste pedido). */
export async function lerAvisosWhatsapp(): Promise<DestinoAviso[]> {
  return lista<DestinoAviso>(await ler(AVISOS_WHATSAPP)).filter((d) => d && typeof d.numero === "string");
}

export async function salvarAvisosWhatsapp(destinos: DestinoAviso[]) {
  await salvar(AVISOS_WHATSAPP, destinos.length ? JSON.stringify(destinos) : null);
}
