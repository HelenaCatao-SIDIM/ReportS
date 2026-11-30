"use server";

import { revalidatePath } from "next/cache";
import { exigirPermissaoAcao } from "@/lib/dal";
import { PERMISSOES } from "@/lib/permissoes";
import { mudancasDe, registrarAuditoria } from "@/lib/repo/auditoria";
import { atualizarPainel, buscarPainel, criarPainel, definirPainelAtivo, listarPaineis, painelRepetido } from "@/lib/repo/paineis";
import { colunaValida, embedIdValido, testarConexaoSuperset } from "@/lib/superset";

/*
 * Cadastro dos painéis do Superset (Configurações). Quem gerencia os relatórios cadastra; quem tem `reports.paineis.ver` vê.
 */

export interface PainelFormState {
  ok?: boolean;
  erros?: Partial<Record<"nome" | "embedId" | "colunaCliente" | "geral", string>>;
  valores?: { nome: string; embedId: string; colunaCliente: string };
}

/** Cria (painelId null) ou edita um painel. */
export async function salvarPainel(painelId: string | null, _: PainelFormState, fd: FormData): Promise<PainelFormState> {
  const usuario = await exigirPermissaoAcao(PERMISSOES.relatoriosGerenciar);
  const d = {
    nome: String(fd.get("nome") ?? "").replace(/\s+/g, " ").trim(),
    embedId: String(fd.get("embedId") ?? "").trim().toLowerCase(),
    colunaCliente: String(fd.get("colunaCliente") ?? "").trim(),
  };

  const erros: NonNullable<PainelFormState["erros"]> = {};
  if (d.nome.length < 2) erros.nome = "Informe o nome do painel (ex.: Evidências).";
  else if (d.nome.length > 60) erros.nome = "Use até 60 caracteres.";
  if (!embedIdValido(d.embedId)) erros.embedId = "Cole o id que aparece em “Embed dashboard” no Superset (formato 8-4-4-4-12, com hífens).";
  if (!colunaValida(d.colunaCliente)) {
    erros.colunaCliente = "Use o nome da coluna como está no Superset: letras sem acento, números e _ (ex.: municipio); com maiúsculas, acento ou espaço, entre aspas duplas (ex.: \"Município\").";
  }
  if (!Object.keys(erros).length) {
    const repetido = await painelRepetido(d, painelId ?? undefined);
    if (repetido === "nome") erros.nome = "Já existe um painel com este nome.";
    if (repetido === "embedId") erros.embedId = "Este id de embed já está em outro painel.";
  }
  if (Object.keys(erros).length) return { erros, valores: d };

  const campos = (antes: typeof d | null) => [
    { campo: "Nome", antes: antes?.nome, depois: d.nome },
    { campo: "Id de embed", antes: antes?.embedId, depois: d.embedId },
    { campo: "Coluna do cliente", antes: antes?.colunaCliente, depois: d.colunaCliente },
  ];
  if (painelId) {
    const antes = await buscarPainel(painelId);
    if (!antes) return { erros: { geral: "Painel não encontrado." }, valores: d };
    await atualizarPainel(painelId, d);
    await registrarAuditoria({ autor: usuario, entidade: "painel", entidadeId: painelId, rotulo: d.nome, acao: "editar", mudancas: mudancasDe(campos(antes)) });
  } else {
    const p = await criarPainel(d);
    await registrarAuditoria({ autor: usuario, entidade: "painel", entidadeId: p.id, rotulo: d.nome, acao: "criar", mudancas: mudancasDe(campos(null)) });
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
  paineis?: { nome: string; ok: boolean; texto: string }[];
}

/** Entra no Superset com o usuário de serviço e confere se cada painel ativo pode ser embutido. */
export async function testarSuperset(): Promise<TesteSupersetState> {
  await exigirPermissaoAcao(PERMISSOES.relatoriosGerenciar);
  const paineis = await listarPaineis({ ativos: true });
  const r = await testarConexaoSuperset(paineis.map((p) => p.embedId));
  if (!r.conexao.ok) return { conexao: { ok: false, texto: r.conexao.erro } };
  return {
    conexao: { ok: true, texto: "Conexão funcionando: o ReportS entrou no Superset com o usuário de serviço." },
    paineis: paineis.map((p) => {
      const t = r.paineis[p.embedId];
      return { nome: p.nome, ok: !!t?.ok, texto: t?.ok ? "Pode ser embutido." : t && !t.ok ? t.erro : "Não testado." };
    }),
  };
}
