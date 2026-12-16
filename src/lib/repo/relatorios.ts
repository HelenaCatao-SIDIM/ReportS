import "server-only";
import { Prisma } from "@/generated/reports/client";
import { idPlataforma, idTexto, reports } from "@/lib/db";
import { dataLocal, fimDoDia, inicioDoDia } from "@/lib/datas";
import { ehPresencialVisita } from "@/lib/visitas";
import { podeAtualizarRelatorio, podeEnviarRelatorio, visitaCabeNoRelatorio, type PeriodoDoRelatorio } from "@/lib/regras-relatorio";
import type { Cliente, ConteudoCongelado, DecisaoRelatorio, Relatorio, StatusRelatorio, TokenAprovacao, VersaoRelatorio } from "@/lib/types";
import { buscarCliente } from "./clientes";
import { aprovadoresAtivosDoContrato, buscarContrato, listarContratos, type ContratoDetalhado } from "./contratos";
import { buscarVisitasDetalhadas, candidatasParaRelatorio, vincularAoRelatorio, type VisitaDetalhada } from "./visitas";

/*
 * Relatórios, versões emitidas e links de aprovação — banco do ReportS.
 * As visitas do relatório são as ligadas a ele em relatorio_visitas (a mesma visita pode estar em vários); cada versão guarda as suas e o
 * conteúdo congelado na emissão. O período é guardado como data (AAAA-MM-DD, horário de Brasília).
 */

const INCLUIR = {
  versoes: { orderBy: { numero: "asc" } },
  visitas: { select: { visitaId: true }, orderBy: { visita: { entrada: "asc" } } },
} as const;

type Linha = Prisma.RelatorioGetPayload<{ include: typeof INCLUIR }>;

const data = (d: string) => new Date(`${d}T00:00:00.000Z`);
const dia = (d: Date) => d.toISOString().slice(0, 10);

const paraVersao = (v: Linha["versoes"][number]): VersaoRelatorio => ({
  numero: v.numero,
  emitidoEm: v.emitidoEm.toISOString(),
  visitaIds: v.visitaIds as string[],
  pdfUrl: v.pdfUrl,
  pdfTamanho: v.pdfTamanho,
  enviadoPara: v.enviadoPara as VersaoRelatorio["enviadoPara"],
  conteudo: v.conteudo as unknown as ConteudoCongelado | null,
  decisao: v.decisao as unknown as DecisaoRelatorio | null,
});

const paraRelatorio = (r: Linha): Relatorio => ({
  id: r.id,
  clienteId: idTexto(r.clienteId),
  contratoId: r.contratoId,
  de: dia(r.de),
  ate: dia(r.ate),
  status: r.status as StatusRelatorio,
  visitaIds: r.visitas.map((v) => v.visitaId),
  versoes: r.versoes.map(paraVersao),
  criadoEm: r.criadoEm.toISOString(),
  atualizadoEm: r.atualizadoEm.toISOString(),
});

const paraLink = (t: { token: string; relatorioId: string; versao: number; aprovadorId: string | null; aprovadorNome: string; aprovadorCargo: string; aprovadorEmail: string; criadoEm: Date; invalidadoEm: Date | null }): TokenAprovacao => ({
  token: t.token,
  relatorioId: t.relatorioId,
  versao: t.versao,
  aprovadorId: t.aprovadorId,
  aprovadorNome: t.aprovadorNome,
  aprovadorCargo: t.aprovadorCargo,
  aprovadorEmail: t.aprovadorEmail,
  criadoEm: t.criadoEm.toISOString(),
  invalidadoEm: t.invalidadoEm?.toISOString() ?? null,
});

export interface RelatorioResumo extends Relatorio {
  clienteNome: string;
  sistemaNome: string;
  versaoAtual: number;
}

export interface FiltroRelatorios {
  clienteId?: string;
  contratoId?: string;
  /** AAAA-MM-DD: relatórios cujo período cruza o intervalo. */
  de?: string;
  ate?: string;
}

/** Painel: mais recentes (última movimentação) primeiro. */
export async function listarRelatorios(f: FiltroRelatorios = {}): Promise<RelatorioResumo[]> {
  const [linhas, contratos] = await Promise.all([
    reports.relatorio.findMany({
      where: {
        ...(f.clienteId ? { clienteId: idPlataforma(f.clienteId) ?? BigInt(-1) } : {}),
        ...(f.contratoId ? { contratoId: f.contratoId } : {}),
        ...(f.de ? { ate: { gte: data(f.de) } } : {}),
        ...(f.ate ? { de: { lte: data(f.ate) } } : {}),
      },
      include: INCLUIR,
      orderBy: { atualizadoEm: "desc" },
    }),
    listarContratos(),
  ]);
  const contratoDe = new Map(contratos.map((c) => [c.id, c]));
  return linhas.map((linha) => {
    const r = paraRelatorio(linha);
    const contrato = contratoDe.get(r.contratoId);
    return { ...r, clienteNome: contrato?.clienteNome ?? "—", sistemaNome: contrato?.sistemaNome ?? "—", versaoAtual: r.versoes.length };
  });
}

export async function buscarRelatorio(id: string): Promise<Relatorio | null> {
  const r = await reports.relatorio.findUnique({ where: { id }, include: INCLUIR });
  return r ? paraRelatorio(r) : null;
}

/** Período e situação de todos os relatórios do contrato (para saber de qual relatório é cada visita). */
const periodosDoContrato = async (contratoId: string): Promise<PeriodoDoRelatorio[]> =>
  (await reports.relatorio.findMany({ where: { contratoId }, select: { id: true, de: true, ate: true, status: true } })).map((r) => ({
    id: r.id,
    de: dia(r.de),
    ate: dia(r.ate),
    status: r.status as StatusRelatorio,
  }));

/** Visitas que entram no relatório (ver `visitaCabeNoRelatorio`), com o dia de cada uma, e os períodos do contrato. */
const selecionarVisitas = async (r: Pick<Relatorio, "contratoId" | "de" | "ate" | "id">) => {
  const [candidatas, todos] = await Promise.all([candidatasParaRelatorio(r.contratoId, fimDoDia(r.ate)), periodosDoContrato(r.contratoId)]);
  const este: PeriodoDoRelatorio = { id: r.id, de: r.de, ate: r.ate, status: "rascunho" };
  const visitas = candidatas
    .map((v) => ({ id: v.id, dia: dataLocal(new Date(v.entrada).getTime()), relatorioIds: v.relatorioIds }))
    .filter((v) => visitaCabeNoRelatorio(v, este, todos));
  return { visitas, todos };
};

/**
 * Grava as visitas do relatório. Quem tinha uma delas só como "Período anterior" a devolve, porque agora há um relatório que cobre o
 * dia dela; relatório aprovado não muda. Quem também cobre o dia continua com ela.
 */
async function gravarVisitas(r: Pick<Relatorio, "id" | "de">, { visitas, todos }: Awaited<ReturnType<typeof selecionarVisitas>>, tx: Prisma.TransactionClient) {
  await vincularAoRelatorio(r.id, visitas.map((v) => v.id), tx);
  for (const outro of todos.filter((p) => p.id !== r.id)) {
    const sobras = visitas.filter((v) => v.dia >= r.de && v.dia < outro.de && v.relatorioIds.includes(outro.id)).map((v) => v.id);
    if (sobras.length) await tx.relatorioVisita.deleteMany({ where: { relatorioId: outro.id, visitaId: { in: sobras }, relatorio: { status: { not: "aprovado" } } } });
  }
}

/**
 * Cria o rascunho com as visitas. O período pode cruzar o de outro relatório do contrato (ex.: um de setembro a dezembro e depois um
 * por mês): todo relatório que cobre o dia de uma visita a leva. Período sem visitas é permitido (cliente que só teve chamados de
 * suporte): quem barra a emissão é `conteudoParaEmitir`.
 */
export async function criarRascunho(contratoId: string, de: string, ate: string): Promise<{ relatorio: Relatorio } | { erro: string }> {
  const contrato = await buscarContrato(contratoId);
  if (!contrato) return { erro: "Contrato não encontrado." };

  const id = crypto.randomUUID();
  const selecao = await selecionarVisitas({ contratoId, de, ate, id });

  await reports.$transaction(async (tx) => {
    await tx.relatorio.create({ data: { id, clienteId: idPlataforma(contrato.clienteId)!, contratoId, de: data(de), ate: data(ate), status: "rascunho" } });
    await gravarVisitas({ id, de }, selecao, tx);
  });
  return { relatorio: (await buscarRelatorio(id))! };
}

/** Recalcula as visitas do relatório (ex.: uma visita esquecida foi encerrada depois). Vale até a aprovação. */
export async function atualizarVisitasDoRascunho(id: string): Promise<{ antes: number; depois: number }> {
  const r = await buscarRelatorio(id);
  if (!r || !podeAtualizarRelatorio(r.status)) throw new Error("Relatório aprovado não pode ser atualizado");
  const antes = r.visitaIds.length;
  const selecao = await selecionarVisitas(r);
  await reports.$transaction(async (tx) => {
    await gravarVisitas(r, selecao, tx);
    await tx.relatorio.update({ where: { id }, data: { atualizadoEm: new Date() } });
  });
  return { antes, depois: selecao.visitas.length };
}

/** Relatórios do mesmo contrato cujo período cruza o deste (para avisar na tela). */
export async function relatoriosQueCruzam(r: Pick<Relatorio, "id" | "contratoId" | "de" | "ate">): Promise<Relatorio[]> {
  const linhas = await reports.relatorio.findMany({
    where: { contratoId: r.contratoId, NOT: { id: r.id }, de: { lte: data(r.ate) }, ate: { gte: data(r.de) } },
    include: INCLUIR,
    orderBy: { de: "asc" },
  });
  return linhas.map(paraRelatorio);
}

/**
 * Exclui o relatório em qualquer situação (rascunho, emitido, enviado, ajuste pedido ou aprovado): apaga as versões e os links de
 * aprovação. As visitas não são apagadas (e continuam nos outros relatórios em que estão). Devolve false se ele não existe mais. Não dá
 * para desfazer; quem chama confirma antes.
 */
export async function excluirRelatorio(id: string): Promise<boolean> {
  return reports.$transaction(async (tx) => {
    if (!(await tx.relatorio.findUnique({ where: { id }, select: { id: true } }))) return false;
    await vincularAoRelatorio(id, [], tx);
    await tx.relatorio.delete({ where: { id } });
    return true;
  });
}

// ---------- Conteúdo ----------

export interface ConteudoRelatorio {
  relatorio: Relatorio;
  cliente: Cliente;
  contrato: ContratoDetalhado;
  visitas: VisitaDetalhada[];
  /** Visitas com data anterior ao início do período (ficaram de fora do relatório anterior). */
  deOutroPeriodo: Set<string>;
  minutosPresenciais: number;
  minutosOnline: number;
}

const minutos = (v: VisitaDetalhada) => (v.saida ? Math.round((new Date(v.saida).getTime() - new Date(v.entrada).getTime()) / 60000) : 0);

export async function montarConteudo(id: string): Promise<ConteudoRelatorio | null> {
  const relatorio = await buscarRelatorio(id);
  if (!relatorio) return null;
  const [cliente, contrato, visitas] = await Promise.all([
    buscarCliente(relatorio.clienteId),
    buscarContrato(relatorio.contratoId),
    buscarVisitasDetalhadas(relatorio.visitaIds),
  ]);
  if (!cliente || !contrato) return null;
  const inicio = inicioDoDia(relatorio.de);
  return {
    relatorio,
    cliente,
    contrato,
    visitas,
    deOutroPeriodo: new Set(visitas.filter((v) => v.entrada < inicio).map((v) => v.id)),
    minutosPresenciais: visitas.filter((v) => ehPresencialVisita(v.tipos)).reduce((s, v) => s + minutos(v), 0),
    minutosOnline: visitas.filter((v) => !ehPresencialVisita(v.tipos)).reduce((s, v) => s + minutos(v), 0),
  };
}

// ---------- Emissão ----------

/** Congela o conteúdo atual (cópia serializável) para a versão que será emitida. */
export function congelar(c: ConteudoRelatorio): ConteudoCongelado {
  return structuredClone({
    cliente: { nome: c.cliente.nome, cnpj: c.cliente.cnpj, contrato: c.contrato.texto },
    sistema: { codigo: c.contrato.sistema, nome: c.contrato.sistemaNome },
    de: c.relatorio.de,
    ate: c.relatorio.ate,
    visitas: c.visitas,
    deOutroPeriodo: [...c.deOutroPeriodo],
    minutosPresenciais: c.minutosPresenciais,
    minutosOnline: c.minutosOnline,
    relatorioAtendimentos: c.contrato.relatorioAtendimentos,
  });
}

/** Token do link de aprovação: 64 caracteres aleatórios. */
const novoToken = () => crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");

/**
 * Registra a nova versão (v1, v2…) e muda o status para "emitido". Não envia nada e não exige aprovador: o PDF pode ser baixado e
 * enviado por fora. Os links de aprovação da versão anterior deixam de valer (a versão antiga fica "substituída").
 */
export async function registrarEmissao(
  id: string,
  dados: { conteudo: ConteudoCongelado; pdfUrl: string; pdfTamanho: number; emitidoEm: string },
): Promise<{ versao: VersaoRelatorio }> {
  const r = await buscarRelatorio(id);
  if (!r || !podeAtualizarRelatorio(r.status)) throw new Error("Este relatório não pode ser emitido agora");

  const emitidoEm = new Date(dados.emitidoEm);
  const versao: VersaoRelatorio = {
    numero: r.versoes.length + 1,
    emitidoEm: dados.emitidoEm,
    visitaIds: [...r.visitaIds],
    pdfUrl: dados.pdfUrl,
    pdfTamanho: dados.pdfTamanho,
    enviadoPara: [],
    conteudo: dados.conteudo,
    decisao: null,
  };

  try {
    await reports.$transaction(async (tx) => {
      // Aprovado entre a conferência e aqui: não emite. Duas emissões ao mesmo tempo: a segunda bate no número da versão.
      const { count } = await tx.relatorio.updateMany({
        where: { id, status: { not: "aprovado" } },
        data: { status: "emitido", atualizadoEm: emitidoEm },
      });
      if (!count) throw new Error("Este relatório não pode ser emitido agora");
      await tx.versaoRelatorio.create({
        data: {
          id: crypto.randomUUID(),
          relatorioId: id,
          numero: versao.numero,
          emitidoEm,
          visitaIds: versao.visitaIds,
          pdfUrl: versao.pdfUrl,
          pdfTamanho: versao.pdfTamanho,
          enviadoPara: [],
          conteudo: dados.conteudo as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.linkAprovacao.updateMany({ where: { relatorioId: id, invalidadoEm: null }, data: { invalidadoEm: emitidoEm } });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new Error("Este relatório acabou de ganhar uma versão nova. Recarregue a página.");
    throw e;
  }
  return { versao };
}

/**
 * Prepara o envio da última versão aos aprovadores ativos do contrato: muda o status para "enviado", guarda para quem foi e devolve
 * um link por aprovador. Reenviar mantém os links que ainda valem (o e-mail anterior continua funcionando) e cria os que faltam.
 */
export async function registrarEnvio(id: string): Promise<{ versao: VersaoRelatorio; links: TokenAprovacao[] }> {
  const r = await buscarRelatorio(id);
  if (!r || !podeEnviarRelatorio(r.status)) throw new Error("Emita a versão antes de enviar");
  const versao = r.versoes.at(-1);
  if (!versao) throw new Error("Emita a versão antes de enviar");
  const aprovadores = await aprovadoresAtivosDoContrato(r.contratoId);
  if (!aprovadores.length) throw new Error("O contrato não tem aprovadores ativos");

  const agora = new Date();
  const enviadoPara = aprovadores.map((a) => ({ nome: a.nome, email: a.email }));
  const links = await reports.$transaction(async (tx) => {
    const { count } = await tx.relatorio.updateMany({ where: { id, status: { in: ["emitido", "enviado"] } }, data: { status: "enviado", atualizadoEm: agora } });
    if (!count) throw new Error("Este relatório não pode ser enviado agora");
    // Só vale enviar a última versão: confere de novo dentro da transação.
    const ultima = await tx.versaoRelatorio.count({ where: { relatorioId: id } });
    if (ultima !== versao.numero) throw new Error("Saiu uma versão nova. Recarregue a página.");
    await tx.versaoRelatorio.updateMany({ where: { relatorioId: id, numero: versao.numero }, data: { enviadoPara } });
    const vigentes = await tx.linkAprovacao.findMany({ where: { relatorioId: id, versao: versao.numero, invalidadoEm: null } });
    const porAprovador = new Map(vigentes.map((l) => [l.aprovadorId, l]));
    const resultado = [];
    for (const a of aprovadores) {
      const existente = porAprovador.get(a.id);
      if (existente) {
        resultado.push(existente);
        continue;
      }
      const novo = { token: novoToken(), relatorioId: id, versao: versao.numero, aprovadorId: a.id, aprovadorNome: a.nome, aprovadorCargo: a.cargo, aprovadorEmail: a.email, criadoEm: agora, invalidadoEm: null };
      await tx.linkAprovacao.create({ data: novo });
      resultado.push(novo);
    }
    return resultado;
  });
  return { versao: { ...versao, enviadoPara }, links: links.map(paraLink) };
}

// ---------- Aprovação pelo link ----------

export interface AcessoPorLink {
  link: TokenAprovacao;
  relatorio: Relatorio;
  versao: VersaoRelatorio;
  /** Número da versão mais recente (se maior que a do link, este link é de versão anterior). */
  ultimaVersao: number;
  /** O link ainda permite decidir. */
  podeDecidir: boolean;
}

export async function buscarPorLink(token: string): Promise<AcessoPorLink | null> {
  const link = await reports.linkAprovacao.findUnique({ where: { token } });
  if (!link) return null;
  const relatorio = await buscarRelatorio(link.relatorioId);
  const versao = relatorio?.versoes.find((v) => v.numero === link.versao);
  if (!relatorio || !versao) return null;
  const ultimaVersao = relatorio.versoes.length;
  const podeDecidir = !link.invalidadoEm && link.versao === ultimaVersao && !versao.decisao && relatorio.status === "enviado";
  return { link: paraLink(link), relatorio, versao, ultimaVersao, podeDecidir };
}

/** Endereços de arquivos que fazem parte da versão (PDF, fotos, prints e assinaturas). */
export function arquivosDaVersao(v: VersaoRelatorio): Set<string> {
  const urls = new Set<string>();
  if (v.pdfUrl) urls.add(v.pdfUrl);
  for (const vis of v.conteudo?.visitas ?? []) {
    for (const f of [vis.fotoAmbiente, vis.printTela, ...vis.fotosExtras]) if (f) urls.add(f.url);
    for (const p of vis.presencas) if (p.assinatura) urls.add(p.assinatura);
    // Visita conjunta: fotos (chegada e extras) de cada técnico.
    for (const t of vis.tecnicos ?? []) for (const f of [t.fotoAmbiente, t.printTela, ...t.fotosExtras]) if (f) urls.add(f.url);
  }
  return urls;
}

/**
 * Registra a decisão do aprovador. Vale a primeira: invalida os links de todos os aprovadores
 * desta versão. Aprovado → as visitas ficam travadas.
 */
export async function registrarDecisao(
  token: string,
  tipo: "aprovado" | "ajuste",
  motivo: string | null,
): Promise<{ ok: true; acesso: AcessoPorLink; outros: TokenAprovacao[] } | { ok: false; erro: string }> {
  const acesso = await buscarPorLink(token);
  if (!acesso) return { ok: false, erro: "Link inválido." };
  const jaDecidido = { ok: false as const, erro: "Este relatório já teve uma decisão ou foi substituído por uma versão mais nova." };
  if (!acesso.podeDecidir) return jaDecidido;

  const agora = new Date();
  const { link, relatorio, versao } = acesso;
  const decisao: DecisaoRelatorio = { tipo, aprovadorNome: link.aprovadorNome, aprovadorEmail: link.aprovadorEmail, motivo, em: agora.toISOString() };

  const valeu = await reports.$transaction(async (tx) => {
    // Dois aprovadores ao mesmo tempo: só o primeiro tira o relatório de "enviado".
    const { count } = await tx.relatorio.updateMany({
      where: { id: relatorio.id, status: "enviado" },
      data: { status: tipo === "aprovado" ? "aprovado" : "ajuste_solicitado", atualizadoEm: agora },
    });
    if (!count) return false;
    await tx.versaoRelatorio.updateMany({ where: { relatorioId: relatorio.id, numero: versao.numero }, data: { decisao: decisao as unknown as Prisma.InputJsonValue } });
    await tx.linkAprovacao.updateMany({ where: { relatorioId: relatorio.id, versao: versao.numero, invalidadoEm: null }, data: { invalidadoEm: agora } });
    return true;
  });
  if (!valeu) return jaDecidido;

  const daVersao = await reports.linkAprovacao.findMany({ where: { relatorioId: relatorio.id, versao: versao.numero, NOT: { token } } });
  return {
    ok: true,
    acesso: { ...acesso, relatorio: { ...relatorio, status: tipo === "aprovado" ? "aprovado" : "ajuste_solicitado" }, versao: { ...versao, decisao }, podeDecidir: false },
    outros: daVersao.map(paraLink),
  };
}
