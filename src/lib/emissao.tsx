import "server-only";
import { renderToBuffer } from "@react-pdf/renderer";
import { enviarEmail } from "@/lib/email";
import { enviarWhatsapp } from "@/lib/whatsapp";
import { avisarEnvio } from "@/lib/avisos-relatorio";
import { buscarAprovadoresPorIds } from "@/lib/repo/aprovadores";
import { buscarResumoSuporte } from "@/lib/suporte";
import { buscarSistema } from "@/lib/repo/sistemas";
import { congelarCronograma } from "@/lib/repo/cronograma";
import { dataLocal, formatarData } from "@/lib/datas";
import { formatarDataCurta } from "@/lib/visitas";
import { conteudoParaEmitir, podeAtualizarRelatorio, podeEnviarRelatorio } from "@/lib/regras-relatorio";
import { nomeDoArquivoPdf, nomeDoRelatorio } from "@/lib/nome-pdf";
import { RelatorioPdf, RelatorioVisitasPdf, type ImagensPdf } from "@/lib/pdf/relatorio-pdf";
import { carregarMarcaPdf } from "@/lib/pdf/marca";
import { lerImagemPorUrl, salvarArquivo } from "@/lib/repo/arquivos";
import { buscarRelatorio, congelar, montarConteudo, registrarEmissao, registrarEnvio, type ConteudoRelatorio } from "@/lib/repo/relatorios";
import { preencherCepsPendentes } from "@/lib/cep-visitas";
import type { ConteudoCongelado, ResumoSuporte, VisitaDetalhada } from "@/lib/types";

/** Acima disto, o e-mail vai sem anexo (só com o botão "Ver relatório"); o download continua disponível. */
export const LIMITE_ANEXO = 8 * 1024 * 1024;

/** Escapa texto digitado (nomes) antes de entrar no HTML do e-mail. */
const esc = (t: string) => t.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

const urlBase = () => process.env.APP_URL ?? "http://localhost:3000";

function formato(b: Buffer): "png" | "jpg" | null {
  if (b[0] === 0x89 && b[1] === 0x50) return "png";
  if (b[0] === 0xff && b[1] === 0xd8) return "jpg";
  return null; // outros formatos (ex.: webp) não entram no PDF
}

async function carregarImagensDeVisitas(visitas: VisitaDetalhada[]): Promise<ImagensPdf> {
  const urls = new Set<string>();
  for (const v of visitas) {
    for (const f of [v.fotoAmbiente, v.printTela, ...v.fotosExtras]) if (f) urls.add(f.url);
    for (const p of v.presencas) if (p.assinatura) urls.add(p.assinatura);
    // Visita conjunta: as fotos (chegada e extras) de cada técnico.
    for (const t of v.tecnicos ?? []) for (const f of [t.fotoAmbiente, t.printTela, ...t.fotosExtras]) if (f) urls.add(f.url);
  }
  const mapa: ImagensPdf = new Map();
  await Promise.all(
    [...urls].map(async (url) => {
      const data = await lerImagemPorUrl(url);
      const fmt = data && formato(data);
      if (data && fmt) mapa.set(url, { data, format: fmt });
    }),
  );
  return mapa;
}

const carregarImagens = (c: ConteudoCongelado): Promise<ImagensPdf> => carregarImagensDeVisitas(c.visitas);

/** Chamados de suporte do período, do sistema do contrato (o "Nome no Fortics" do sistema vai como filtro). */
async function buscarSuporte(c: ConteudoRelatorio, atualizar: boolean): Promise<ResumoSuporte> {
  return buscarResumoSuporte(c.cliente, c.relatorio.de, c.relatorio.ate, (await buscarSistema(c.contrato.sistema))?.nomeFortics, atualizar);
}

/** Conteúdo do relatório como o PDF e a página do aprovador mostram: visitas, chamados e cronograma de agora. */
async function montarCongelado(c: ConteudoRelatorio, suporte: ResumoSuporte, agora: Date): Promise<ConteudoCongelado> {
  const conteudo = congelar(c);
  conteudo.suporte = suporte;
  // Cronograma de implantação do contrato, na situação do dia: o cliente vê o mesmo na página e no PDF.
  conteudo.cronograma = await congelarCronograma(c.contrato.id, dataLocal(agora.getTime()));
  return conteudo;
}

/**
 * Gera o PDF da versão e a registra (v1, v2…). Não envia nada e não exige aprovador nem CNPJ: o PDF pode ser baixado e enviado por
 * fora. Pode ser feito de novo a qualquer momento antes da aprovação, e cada vez vira uma versão nova. O envio por e-mail é à parte.
 */
export async function emitirRelatorio(id: string) {
  let c = await montarConteudo(id);
  if (!c) throw new Error("Relatório não encontrado");
  if (!podeAtualizarRelatorio(c.relatorio.status)) throw new Error("Este relatório não pode ser emitido agora");

  // Os chamados são buscados de novo na emissão: o número congelado na versão é o de agora.
  const suporte = await buscarSuporte(c, true);
  // Sem visitas, o relatório sai só com os chamados de suporte; só não sai se não deu para consultá-los.
  const pode = conteudoParaEmitir(c.visitas.length, suporte);
  if (!pode.ok) return { erro: pode.motivo };

  // A versão congelada é o que o cliente vê: converte antes os locais que ainda estão sem CEP.
  if ((await preencherCepsPendentes(c.visitas)) > 0) {
    c = await montarConteudo(id);
    if (!c) throw new Error("Relatório não encontrado");
  }

  const agora = new Date();
  const conteudo = await montarCongelado(c, suporte, agora);
  const numero = c.relatorio.versoes.length + 1;
  const pdf = await renderToBuffer(
    <RelatorioPdf conteudo={conteudo} versao={numero} emitidoEm={agora.toISOString()} imagens={await carregarImagens(conteudo)} marca={await carregarMarcaPdf()} />,
  );
  const arquivo = await salvarArquivo(pdf, "application/pdf");
  const { versao } = await registrarEmissao(id, { conteudo, pdfUrl: arquivo.url, pdfTamanho: pdf.length, emitidoEm: agora.toISOString() });
  return { versao: versao.numero, tamanho: pdf.length };
}

/** PDF de prévia do relatório com os dados de agora, sem registrar versão nenhuma. Nunca é bloqueado: mostra o que houver. */
export async function gerarPrevia(id: string): Promise<{ pdf: Buffer; nome: string } | null> {
  const c = await montarConteudo(id);
  if (!c) return null;
  const agora = new Date();
  const conteudo = await montarCongelado(c, await buscarSuporte(c, false), agora);
  const versao = c.relatorio.versoes.length + 1;
  const pdf = await renderToBuffer(
    <RelatorioPdf conteudo={conteudo} versao={versao} emitidoEm={agora.toISOString()} imagens={await carregarImagens(conteudo)} marca={await carregarMarcaPdf()} previa />,
  );
  return { pdf, nome: nomeDoArquivoPdf({ tipo: conteudo.relatorioAtendimentos, cliente: conteudo.cliente.nome, sistema: conteudo.sistema.nome, de: conteudo.de, ate: conteudo.ate, versao, previa: true }) };
}

/**
 * Relatório avulso (Administração, tela de Visitas): PDF só com as visitas escolhidas, sem atendimentos do suporte nem
 * cronograma, sem registrar versão nem salvar nada. As visitas já vêm validadas e ordenadas por quem chama; devolve o PDF e o
 * nome do arquivo (ou null se a lista veio vazia).
 */
export async function gerarRelatorioDeVisitas(visitas: VisitaDetalhada[], autorNome: string): Promise<{ pdf: Buffer; nome: string } | null> {
  if (!visitas.length) return null;
  const geradoEm = new Date().toISOString();
  const pdf = await renderToBuffer(
    <RelatorioVisitasPdf visitas={visitas} geradoEm={geradoEm} autorNome={autorNome} imagens={await carregarImagensDeVisitas(visitas)} marca={await carregarMarcaPdf()} />,
  );
  const periodo = `${formatarData(visitas[0].entrada)} a ${formatarData(visitas[visitas.length - 1].entrada)}`.replace(/\//g, "-");
  return { pdf, nome: `Relatório de visitas - ${periodo}.pdf` };
}

/**
 * Envia a última versão emitida aos aprovadores ativos do contrato: por e-mail (com o PDF e o botão "Ver relatório") e, com
 * `whatsapp`, também pelo WhatsApp a quem tem telefone (o mesmo link pessoal e o PDF). Depois avisa a equipe da SIDIM (cópia
 * interna por e-mail e aviso no WhatsApp). Pode reenviar.
 */
export async function enviarRelatorio(id: string, opcoes: { whatsapp: boolean } = { whatsapp: true }) {
  const r = await buscarRelatorio(id);
  if (!r) throw new Error("Relatório não encontrado");
  if (!podeEnviarRelatorio(r.status)) return { erro: "Emita a versão antes de enviar." };
  const ultima = r.versoes.at(-1);
  if (!ultima?.conteudo || !ultima.pdfUrl) return { erro: "A última versão não tem PDF. Emita de novo." };

  let enviado;
  try {
    enviado = await registrarEnvio(id);
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "Não foi possível enviar." };
  }
  const { versao, links } = enviado;
  const conteudo = ultima.conteudo;
  const periodo = `${formatarDataCurta(conteudo.de)} a ${formatarDataCurta(conteudo.ate)}`;
  const anexa = ultima.pdfTamanho <= LIMITE_ANEXO;
  const nomePdf = nomeDoArquivoPdf({ tipo: conteudo.relatorioAtendimentos, cliente: conteudo.cliente.nome, sistema: conteudo.sistema.nome, de: conteudo.de, ate: conteudo.ate, versao: versao.numero });
  let falhas = 0;
  for (const l of links) {
    const resultado = await enviarEmail({
      para: { nome: l.aprovadorNome, email: l.aprovadorEmail },
      assunto: `${nomeDoRelatorio({ tipo: conteudo.relatorioAtendimentos, cliente: conteudo.cliente.nome, sistema: conteudo.sistema.nome, de: conteudo.de, ate: conteudo.ate, versao: versao.numero })}`,
      html: [
        `<p>Olá, ${esc(l.aprovadorNome)}.</p>`,
        `<p>Segue o relatório de atendimento da SIDIM referente ao sistema <b>${esc(conteudo.sistema.nome)}</b>, período de <b>${periodo}</b>${versao.numero > 1 ? `, versão <b>v${versao.numero}</b> (atualizada)` : ""}.</p>`,
        `<p>${conteudo.visitas.length === 0 ? "Nenhuma visita registrada no período; o relatório traz os chamados de suporte atendidos" : conteudo.visitas.length === 1 ? "1 visita registrada" : `${conteudo.visitas.length} visitas registradas`}. ${anexa ? "O PDF segue em anexo." : "O PDF ficou grande para anexar; baixe-o pela página do relatório."}</p>`,
        `<p>Use o botão abaixo para ver o relatório completo e <b>aprovar</b> ou <b>pedir ajuste</b>. Basta a decisão de um dos aprovadores.</p>`,
      ].join(""),
      anexos: anexa ? [{ nome: nomePdf, url: ultima.pdfUrl, tamanho: ultima.pdfTamanho }] : [],
      botao: { texto: "Ver relatório", url: `${urlBase()}/aprovacao/${l.token}` },
      relatorioId: id,
    });
    if (resultado.situacao === "falhou") falhas++;
  }

  // WhatsApp, complementar ao e-mail: só para quem tem telefone no cadastro.
  const porWhatsapp: { nome: string; numero: string }[] = [];
  let falhasWhatsapp = 0;
  if (opcoes.whatsapp) {
    const ids = links.map((l) => l.aprovadorId).filter((x): x is string => !!x);
    const telefones = new Map((await buscarAprovadoresPorIds(ids)).map((a) => [a.id, a.telefone]));
    for (const l of links) {
      const telefone = l.aprovadorId ? telefones.get(l.aprovadorId) : null;
      if (!telefone) continue;
      const m = await enviarWhatsapp({
        tipo: "cliente",
        para: { nome: l.aprovadorNome, numero: telefone },
        texto: textoWhatsappCliente({ nome: l.aprovadorNome, sistema: conteudo.sistema.nome, periodo, versao: versao.numero, link: `${urlBase()}/aprovacao/${l.token}` }),
        documento: { nome: nomePdf, url: ultima.pdfUrl, tamanho: ultima.pdfTamanho },
        relatorioId: id,
      });
      porWhatsapp.push({ nome: l.aprovadorNome, numero: telefone });
      if (m.situacao === "falhou") falhasWhatsapp++;
    }
  }

  await avisarEnvio(
    { relatorioId: id, cliente: conteudo.cliente.nome, sistema: conteudo.sistema.nome, periodo, versao: versao.numero },
    {
      emails: links.map((l) => ({ nome: l.aprovadorNome, email: l.aprovadorEmail })),
      whatsapp: porWhatsapp,
      anexo: anexa ? { nome: nomePdf, url: ultima.pdfUrl, tamanho: ultima.pdfTamanho } : null,
    },
  );
  return { versao: versao.numero, destinatarios: links.length, falhas, anexado: anexa, whatsapp: porWhatsapp.length, falhasWhatsapp };
}

/** Mensagem ao aprovador pelo WhatsApp (o PDF vai logo depois, como documento). */
function textoWhatsappCliente(d: { nome: string; sistema: string; periodo: string; versao: number; link: string }) {
  return [
    `Olá, ${d.nome}.`,
    `Segue o relatório de atendimento da SIDIM do sistema *${d.sistema}*, período de *${d.periodo}*${d.versao > 1 ? `, versão v${d.versao} (atualizada)` : ""}.`,
    `Para ver o relatório completo e *aprovar* ou *pedir ajuste*, acesse:\n${d.link}`,
    `Basta a decisão de um dos aprovadores.`,
  ].join("\n\n");
}
