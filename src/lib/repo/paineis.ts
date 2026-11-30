import "server-only";
import { idPlataforma, idTexto, reports } from "@/lib/db";
import { normalizar } from "@/lib/format";
import type { PainelSuperset } from "@/lib/types";

/*
 * Painéis do Superset (banco do ReportS): o catálogo dos painéis embutidos e como cada cliente aparece nos dados do Superset.
 * A conexão (endereço, usuário e senha) fica no .env.local; ver src/lib/superset.ts.
 */

const SELECAO = { id: true, nome: true, embedId: true, colunaCliente: true, ativo: true } as const;

/** Painéis em ordem alfabética; `ativos` = só os que aparecem na tela Painéis. */
export async function listarPaineis(filtro: { ativos?: boolean } = {}): Promise<PainelSuperset[]> {
  const paineis = await reports.painelSuperset.findMany({ where: filtro.ativos ? { ativo: true } : undefined, select: SELECAO });
  return paineis.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export async function buscarPainel(id: string): Promise<PainelSuperset | null> {
  return reports.painelSuperset.findUnique({ where: { id }, select: SELECAO });
}

export type DadosPainel = Pick<PainelSuperset, "nome" | "embedId" | "colunaCliente">;

/** Outro painel com o mesmo nome (sem acento e maiúsculas) ou o mesmo id de embed. */
export async function painelRepetido(d: DadosPainel, excetoId?: string): Promise<"nome" | "embedId" | null> {
  const outros = (await reports.painelSuperset.findMany({ select: { id: true, nome: true, embedId: true } })).filter((p) => p.id !== excetoId);
  if (outros.some((p) => normalizar(p.nome) === normalizar(d.nome))) return "nome";
  if (outros.some((p) => p.embedId.toLowerCase() === d.embedId.toLowerCase())) return "embedId";
  return null;
}

export async function criarPainel(d: DadosPainel): Promise<PainelSuperset> {
  return reports.painelSuperset.create({ data: { id: crypto.randomUUID(), ...d }, select: SELECAO });
}

export async function atualizarPainel(id: string, d: DadosPainel): Promise<void> {
  await reports.painelSuperset.update({ where: { id }, data: d });
}

export async function definirPainelAtivo(id: string, ativo: boolean): Promise<void> {
  await reports.painelSuperset.update({ where: { id }, data: { ativo } });
}

// ---------- Nomes do cliente no Superset ----------

const comoLista = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Como o cliente aparece no Superset (vazio = ainda não informado). */
export async function lerNomesSuperset(clienteId: string): Promise<string[]> {
  const id = idPlataforma(clienteId);
  if (id === null) return [];
  return comoLista((await reports.clienteSuperset.findUnique({ where: { clienteId: id }, select: { nomes: true } }))?.nomes);
}

/** Nomes no Superset de todos os clientes que têm (id do cliente → nomes). */
export async function nomesSupersetPorCliente(): Promise<Map<string, string[]>> {
  const linhas = await reports.clienteSuperset.findMany({ select: { clienteId: true, nomes: true } });
  return new Map(linhas.map((l) => [idTexto(l.clienteId), comoLista(l.nomes)]).filter(([, nomes]) => nomes.length > 0) as [string, string[]][]);
}

/** Grava os nomes (lista vazia apaga o registro: os painéis deixam de abrir para o cliente). */
export async function salvarNomesSuperset(clienteId: string, nomes: string[]): Promise<void> {
  const id = idPlataforma(clienteId);
  if (id === null) throw new Error(`Cliente inválido: ${clienteId}`);
  if (!nomes.length) {
    await reports.clienteSuperset.deleteMany({ where: { clienteId: id } });
    return;
  }
  await reports.clienteSuperset.upsert({ where: { clienteId: id }, create: { clienteId: id, nomes }, update: { nomes } });
}
