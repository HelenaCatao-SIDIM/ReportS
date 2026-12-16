"use server";

import { revalidatePath } from "next/cache";
import { exigirPermissaoAcao } from "@/lib/dal";
import { PERMISSOES } from "@/lib/permissoes";
import { mudancasDe, registrarAuditoria } from "@/lib/repo/auditoria";
import { listarClientes } from "@/lib/repo/clientes";
import { buscarPainel, criarPainel, definirPainelAtivo, listarPaineis, listarPaineisDeClientes, nomeDePainelEmUso, renomearPainel } from "@/lib/repo/paineis";
import { testarConexaoSuperset } from "@/lib/superset";

/*
 * Tipos de painel do Superset (Configurações). Quem gerencia os relatórios cadastra os tipos (Evidências, Consultas…); o id do painel
 * de cada cliente fica no cadastro do cliente; quem tem `reports.paineis.ver` vê.
 */

export interface PainelFormState {
  ok?: boolean;
  erros?: Partial<Record<"nome" | "geral", string>>;
  valores?: { nome: string };
}

/** Cria (painelId null) ou renomeia um tipo de painel. */
export async function salvarPainel(painelId: string | null, _: PainelFormState, fd: FormData): Promise<PainelFormState> {
  const usuario = await exigirPermissaoAcao(PERMISSOES.relatoriosGerenciar);
  const nome = String(fd.get("nome") ?? "").replace(/\s+/g, " ").trim();

  let erro: string | undefined;
  if (nome.length < 2) erro = "Informe o nome do painel (ex.: Evidências).";
  else if (nome.length > 60) erro = "Use até 60 caracteres.";
  else if (await nomeDePainelEmUso(nome, painelId ?? undefined)) erro = "Já existe um painel com este nome.";
  if (erro) return { erros: { nome: erro }, valores: { nome } };

  if (painelId) {
    const antes = await buscarPainel(painelId);
    if (!antes) return { erros: { geral: "Painel não encontrado." }, valores: { nome } };
    await renomearPainel(painelId, nome);
    await registrarAuditoria({
      autor: usuario, entidade: "painel", entidadeId: painelId, rotulo: nome, acao: "editar",
      mudancas: mudancasDe([{ campo: "Nome", antes: antes.nome, depois: nome }]),
    });
  } else {
    const p = await criarPainel(nome);
    await registrarAuditoria({
      autor: usuario, entidade: "painel", entidadeId: p.id, rotulo: nome, acao: "criar",
      mudancas: mudancasDe([{ campo: "Nome", antes: undefined, depois: nome }]),
    });
  }
  revalidatePath("/admin/configuracoes");
  revalidatePath("/admin/paineis");
  return { ok: true };
}

export async function alternarPainel(id: string, ativo: boolean) {
  const usuario = await exigirPermissaoAcao(PERMISSOES.relatoriosGerenciar);
  const painel = await buscarPainel(id);
  if (!painel) return;
  await definirPainelAtivo(id, ativo);
  await registrarAuditoria({ autor: usuario, entidade: "painel", entidadeId: id, rotulo: painel.nome, acao: ativo ? "ativar" : "inativar" });
  revalidatePath("/admin/configuracoes");
  revalidatePath("/admin/paineis");
}

export interface TesteSupersetState {
  conexao?: { ok: boolean; texto: string };
  /** Resumo dos painéis dos clientes conferidos. */
  paineis?: { total: number; ok: number };
  /** Só os painéis com problema: "Evidências — Mariana: motivo". */
  problemas?: string[];
}

/** Entra no Superset com o usuário de serviço e confere se o painel de cada cliente (dos tipos ativos) pode ser embutido. */
export async function testarSuperset(): Promise<TesteSupersetState> {
  await exigirPermissaoAcao(PERMISSOES.relatoriosGerenciar);
  const [paineis, deClientes, clientes] = await Promise.all([listarPaineis({ ativos: true }), listarPaineisDeClientes({ ativos: true }), listarClientes()]);
  const r = await testarConexaoSuperset([...new Set(deClientes.map((p) => p.embedId))]);
  if (!r.conexao.ok) return { conexao: { ok: false, texto: r.conexao.erro } };

  const nomePainel = new Map(paineis.map((p) => [p.id, p.nome]));
  const nomeCliente = new Map(clientes.map((c) => [c.id, c.nome]));
  const problemas = deClientes
    .map((p) => ({ p, t: r.paineis[p.embedId] }))
    .filter(({ t }) => !t?.ok)
    .map(({ p, t }) => `${nomePainel.get(p.painelId) ?? "Painel"} — ${nomeCliente.get(p.clienteId) ?? `cliente ${p.clienteId}`}: ${t && !t.ok ? t.erro : "não testado."}`)
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
  return {
    conexao: { ok: true, texto: "Conexão funcionando: o ReportS entrou no Superset com o usuário de serviço." },
    paineis: { total: deClientes.length, ok: deClientes.length - problemas.length },
    problemas,
  };
}
