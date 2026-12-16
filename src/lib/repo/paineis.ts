import "server-only";
import { idPlataforma, idTexto, reports } from "@/lib/db";
import { normalizar } from "@/lib/format";
import type { PainelDoCliente, PainelSuperset } from "@/lib/types";

/*
 * Painéis do Superset (banco do ReportS): os tipos de painel (Evidências, Consultas…) e o painel de cada cliente. Cada cliente tem o
 * próprio painel de cada tipo no Superset (o banco de cada cliente é separado), então o id de embed é por cliente.
 * A conexão (endereço, usuário e senha) fica no .env.local; ver src/lib/superset.ts.
 */

/** Tipos de painel em ordem alfabética, com quantos clientes têm cada um; `ativos` = só os que aparecem na tela Painéis. */
export async function listarPaineis(filtro: { ativos?: boolean } = {}): Promise<PainelSuperset[]> {
  const paineis = await reports.painelSuperset.findMany({
    where: filtro.ativos ? { ativo: true } : undefined,
    select: { id: true, nome: true, ativo: true, _count: { select: { clientes: true } } },
  });
  return paineis
    .map(({ _count, ...p }) => ({ ...p, clientes: _count.clientes }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export async function buscarPainel(id: string): Promise<Pick<PainelSuperset, "id" | "nome" | "ativo"> | null> {
  return reports.painelSuperset.findUnique({ where: { id }, select: { id: true, nome: true, ativo: true } });
}

/** Outro tipo de painel com o mesmo nome (sem acento e sem caixa). */
export async function nomeDePainelEmUso(nome: string, excetoId?: string): Promise<boolean> {
  const outros = await reports.painelSuperset.findMany({ where: excetoId ? { id: { not: excetoId } } : undefined, select: { nome: true } });
  return outros.some((p) => normalizar(p.nome) === normalizar(nome));
}

export async function criarPainel(nome: string): Promise<{ id: string }> {
  return reports.painelSuperset.create({ data: { id: crypto.randomUUID(), nome }, select: { id: true } });
}

export async function renomearPainel(id: string, nome: string): Promise<void> {
  await reports.painelSuperset.update({ where: { id }, data: { nome } });
}

export async function definirPainelAtivo(id: string, ativo: boolean): Promise<void> {
  await reports.painelSuperset.update({ where: { id }, data: { ativo } });
}

// ---------- O painel de cada cliente ----------

const comoPainelDoCliente = (l: { painelId: string; clienteId: bigint; embedId: string }): PainelDoCliente => ({
  painelId: l.painelId,
  clienteId: idTexto(l.clienteId),
  embedId: l.embedId,
});

/** Id de embed do painel do cliente (null = o cliente ainda não tem este painel cadastrado). */
export async function buscarEmbedDoCliente(painelId: string, clienteId: string): Promise<string | null> {
  const id = idPlataforma(clienteId);
  if (id === null) return null;
  const l = await reports.painelCliente.findUnique({ where: { painelId_clienteId: { painelId, clienteId: id } }, select: { embedId: true } });
  return l?.embedId ?? null;
}

/** Painéis cadastrados do cliente: id do tipo de painel → id de embed. */
export async function embedsDoCliente(clienteId: string): Promise<Record<string, string>> {
  const id = idPlataforma(clienteId);
  if (id === null) return {};
  const linhas = await reports.painelCliente.findMany({ where: { clienteId: id }, select: { painelId: true, embedId: true } });
  return Object.fromEntries(linhas.map((l) => [l.painelId, l.embedId]));
}

/** Todos os painéis de clientes cadastrados (para a tela Painéis e o teste de conexão). */
export async function listarPaineisDeClientes(filtro: { ativos?: boolean } = {}): Promise<PainelDoCliente[]> {
  const linhas = await reports.painelCliente.findMany({
    where: filtro.ativos ? { painel: { ativo: true } } : undefined,
    select: { painelId: true, clienteId: true, embedId: true },
  });
  return linhas.map(comoPainelDoCliente);
}

/** Onde um id de embed já está cadastrado, fora do cliente informado (para não abrir o painel de um cliente no de outro). */
export async function embedEmUso(embedIds: string[], excetoClienteId: string): Promise<PainelDoCliente[]> {
  const id = idPlataforma(excetoClienteId);
  if (!embedIds.length || id === null) return [];
  const linhas = await reports.painelCliente.findMany({
    where: { embedId: { in: embedIds }, clienteId: { not: id } },
    select: { painelId: true, clienteId: true, embedId: true },
  });
  return linhas.map(comoPainelDoCliente);
}

/**
 * Grava os painéis do cliente: id do tipo de painel → id de embed (texto vazio apaga: o painel deixa de abrir para o cliente).
 * Só mexe nos tipos informados.
 */
export async function salvarEmbedsDoCliente(clienteId: string, embeds: Record<string, string>): Promise<void> {
  const id = idPlataforma(clienteId);
  if (id === null) throw new Error(`Cliente inválido: ${clienteId}`);
  const entradas = Object.entries(embeds);
  if (!entradas.length) return;
  await reports.$transaction([
    // Apaga e grava de novo: trocar os ids de dois painéis do mesmo cliente não esbarra no id único.
    reports.painelCliente.deleteMany({ where: { clienteId: id, painelId: { in: entradas.map(([painelId]) => painelId) } } }),
    reports.painelCliente.createMany({
      data: entradas.filter(([, embedId]) => embedId).map(([painelId, embedId]) => ({ painelId, clienteId: id, embedId })),
    }),
  ]);
}
