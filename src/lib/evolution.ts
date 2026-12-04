import "server-only";

/*
 * Conversa com a Evolution API, a API de WhatsApp da SIDIM. Só HTTP: o registro das mensagens fica em `src/lib/whatsapp.ts`.
 *
 * Configuração no .env.local (a chave nunca vai para o navegador nem para o banco):
 *  - EVOLUTION_URL: endereço da API (https; http só no próprio computador);
 *  - EVOLUTION_INSTANCIA: nome da instância (o número de WhatsApp conectado);
 *  - EVOLUTION_CHAVE: a apikey;
 *  - EVOLUTION_VERSAO: 2 (padrão) ou 1 — os corpos das mensagens mudam entre as versões.
 */

export interface ConfigEvolution {
  url: string;
  instancia: string;
  chave: string;
  versao: 1 | 2;
}

const TIMEOUT_MS = 20_000;
/** Documento maior que isto não vai pelo WhatsApp (o aprovador abre o PDF pelo link). */
export const LIMITE_DOCUMENTO = 15 * 1024 * 1024;

export function urlEvolutionPermitida(url: string, producao: boolean = process.env.NODE_ENV === "production"): boolean {
  try {
    const u = new URL(url);
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && (!producao || ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname));
  } catch {
    return false;
  }
}

/** O que falta no .env.local para o WhatsApp funcionar (vazio = configurado). Nunca mostra valores. */
export function faltaNaConfiguracaoEvolution(env: Record<string, string | undefined> = process.env, producao?: boolean): string[] {
  const falta: string[] = [];
  const url = env.EVOLUTION_URL?.trim();
  if (!url) falta.push("EVOLUTION_URL (endereço da Evolution API)");
  else if (!urlEvolutionPermitida(url, producao)) falta.push("EVOLUTION_URL precisa começar com https://");
  if (!env.EVOLUTION_INSTANCIA?.trim()) falta.push("EVOLUTION_INSTANCIA (nome da instância)");
  if (!env.EVOLUTION_CHAVE?.trim()) falta.push("EVOLUTION_CHAVE (apikey)");
  const versao = env.EVOLUTION_VERSAO?.trim();
  if (versao && versao !== "1" && versao !== "2") falta.push("EVOLUTION_VERSAO precisa ser 1 ou 2");
  return falta;
}

/** Configuração lida do .env.local, ou null se falta algo. */
export function configEvolution(env: Record<string, string | undefined> = process.env): ConfigEvolution | null {
  if (faltaNaConfiguracaoEvolution(env).length) return null;
  return {
    url: env.EVOLUTION_URL!.trim().replace(/\/+$/, ""),
    instancia: env.EVOLUTION_INSTANCIA!.trim(),
    chave: env.EVOLUTION_CHAVE!.trim(),
    versao: env.EVOLUTION_VERSAO?.trim() === "1" ? 1 : 2,
  };
}

const GRUPO = /^\d{10,30}(-\d{6,15})?@g\.us$/;

/**
 * Destino no formato da Evolution: grupo (`1203...@g.us`) como veio; telefone brasileiro com DDD (10 ou 11 dígitos) ganha o 55;
 * com o 55 (12 ou 13 dígitos) fica como está. Null se não for nenhum dos dois.
 */
export function destinoWhatsapp(entrada: string): string | null {
  const t = entrada.trim();
  if (GRUPO.test(t)) return t;
  const d = t.replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return d;
  return null;
}

export const ehGrupo = (destino: string) => destino.endsWith("@g.us");

/** Para mostrar: (31) 99999-9999 ou "grupo". */
export function formatarDestino(destino: string): string {
  if (ehGrupo(destino)) return "grupo";
  const d = destino.replace(/^55/, "");
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : destino;
}

/** Corpo da mensagem de texto, conforme a versão da API. */
export function corpoTexto(versao: 1 | 2, numero: string, texto: string) {
  return versao === 2 ? { number: numero, text: texto } : { number: numero, options: { delay: 0 }, textMessage: { text: texto } };
}

/** Corpo do documento (PDF em base64), conforme a versão da API. */
export function corpoDocumento(versao: 1 | 2, numero: string, doc: { nome: string; base64: string; legenda: string }) {
  return versao === 2
    ? { number: numero, mediatype: "document", mimetype: "application/pdf", fileName: doc.nome, caption: doc.legenda, media: doc.base64 }
    : { number: numero, options: { delay: 0 }, mediaMessage: { mediatype: "document", fileName: doc.nome, caption: doc.legenda, media: doc.base64 } };
}

export class ErroEvolution extends Error {}

/** Mensagem curta e sem dados sensíveis (nunca inclui a chave). */
function explicar(status: number, corpo: unknown): string {
  const texto = JSON.stringify(corpo ?? "").slice(0, 300);
  if (status === 401 || status === 403) return "A Evolution API recusou a chave (apikey).";
  if (status === 404) return "Instância não encontrada na Evolution API. Confira EVOLUTION_INSTANCIA.";
  // v2: número sem WhatsApp → 400 com { response: { message: [{ exists: false, ... }] } }.
  if (status === 400 && /"exists":\s*false/.test(texto)) return "Este número não tem WhatsApp.";
  return `A Evolution API respondeu ${status}: ${texto}`;
}

async function chamar(c: ConfigEvolution, metodo: "GET" | "POST", caminho: string, corpo?: unknown): Promise<unknown> {
  let r: Response;
  try {
    r = await fetch(`${c.url}${caminho}`, {
      method: metodo,
      headers: { apikey: c.chave, ...(corpo ? { "Content-Type": "application/json" } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (e) {
    const causa = (e as { cause?: { code?: string }; name?: string }).cause?.code ?? (e as { name?: string }).name ?? "";
    throw new ErroEvolution(`Não foi possível falar com a Evolution API${causa ? ` (${causa})` : ""}. Confira EVOLUTION_URL e a rede.`);
  }
  const json = (await r.json().catch(() => null)) as unknown;
  if (!r.ok) throw new ErroEvolution(explicar(r.status, json));
  return json;
}

const instancia = (c: ConfigEvolution) => encodeURIComponent(c.instancia);
const idDaMensagem = (r: unknown) => String((r as { key?: { id?: unknown } } | null)?.key?.id ?? "") || null;

export async function enviarTexto(c: ConfigEvolution, numero: string, texto: string): Promise<string | null> {
  return idDaMensagem(await chamar(c, "POST", `/message/sendText/${instancia(c)}`, corpoTexto(c.versao, numero, texto)));
}

export async function enviarDocumento(c: ConfigEvolution, numero: string, doc: { nome: string; dados: Buffer; legenda: string }): Promise<string | null> {
  const corpo = corpoDocumento(c.versao, numero, { nome: doc.nome, base64: doc.dados.toString("base64"), legenda: doc.legenda });
  return idDaMensagem(await chamar(c, "POST", `/message/sendMedia/${instancia(c)}`, corpo));
}

/** Grupos de que o número da instância participa (para escolher o grupo dos avisos pelo nome). */
export async function listarGrupos(c: ConfigEvolution): Promise<{ id: string; nome: string }[]> {
  const r = await chamar(c, "GET", `/group/fetchAllGroups/${instancia(c)}?getParticipants=false`);
  const lista = Array.isArray(r) ? r : [];
  return lista
    .map((g) => ({ id: String((g as { id?: unknown }).id ?? ""), nome: String((g as { subject?: unknown }).subject ?? "") }))
    .filter((g) => GRUPO.test(g.id))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/** Situação da instância: "open" é conectada ao WhatsApp. */
export async function estadoDaInstancia(c: ConfigEvolution): Promise<string> {
  const r = (await chamar(c, "GET", `/instance/connectionState/${instancia(c)}`)) as { instance?: { state?: unknown }; state?: unknown } | null;
  return String(r?.instance?.state ?? r?.state ?? "desconhecido");
}
