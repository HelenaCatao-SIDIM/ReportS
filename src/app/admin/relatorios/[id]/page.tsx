import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, Eye, FileText, Lock, Mail, MessageSquareWarning } from "lucide-react";
import { montarConteudo, relatoriosQueCruzam } from "@/lib/repo/relatorios";
import { conteudoParaEmitir, podeAtualizarRelatorio } from "@/lib/regras-relatorio";
import { dataLocal, formatarDataHora } from "@/lib/datas";
import { formatarDataCurta, formatarMinutos } from "@/lib/visitas";
import { StatusRelatorioBadge } from "@/components/relatorio/status";
import { ConteudoRelatorio, type DadosConteudo } from "@/components/relatorio/conteudo";
import { Mudancas } from "@/components/relatorio/mudancas";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { emailReal } from "@/lib/config";
import { whatsappReal } from "@/lib/whatsapp";
import { buscarResumoSuporte } from "@/lib/suporte";
import { buscarSistema } from "@/lib/repo/sistemas";
import { congelarCronograma } from "@/lib/repo/cronograma";
import { agendarCepPendente, locaisPendentes } from "@/lib/cep-visitas";
import { horaDoServidor } from "@/lib/agora";
import { AtualizarEnquantoPendente } from "@/components/visita/atualizar-enquanto-pendente";
import { AcoesRelatorio } from "./acoes-relatorio";
import { ExcluirRelatorio } from "./excluir-relatorio";

export default function RelatorioPage({ params, searchParams }: PageProps<"/admin/relatorios/[id]">) {
  return (
    <>
      <Link href="/admin/relatorios" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />
        Relatórios
      </Link>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <Conteudo params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function Mensagem({ sp }: { sp: Record<string, string | string[] | undefined> }) {
  let texto: string | null = null;
  if (sp.ok === "criado") texto = "Rascunho criado. Revise o conteúdo antes de emitir.";
  if (sp.ok === "atualizado") {
    const antes = Number(sp.antes);
    const depois = Number(sp.depois);
    texto = antes === depois ? `Visitas conferidas: nenhuma mudança (${depois}).` : `Visitas atualizadas: ${antes} → ${depois}.`;
  }
  const falhas = Number(sp.falhas) || 0;
  if (sp.ok === "emitido") {
    texto = `Versão v${Number(sp.versao) || ""} emitida: PDF gerado. Nada foi enviado por e-mail: baixe o PDF na lista de versões abaixo ou use “Enviar por e-mail”.`;
  }
  if (sp.ok === "enviado") {
    const total = Number(sp.destinatarios) || 0;
    texto = emailReal()
      ? `Versão v${Number(sp.versao) || ""} enviada: e-mail para ${total - falhas} de ${total} aprovador(es). Veja na Caixa de saída.`
      : `Versão v${Number(sp.versao) || ""} enviada: e-mail simulado para ${total} aprovador(es) (envio real desligado). Veja na Caixa de saída.`;
    const zap = Number(sp.whatsapp) || 0;
    if (zap) {
      texto += whatsappReal()
        ? ` WhatsApp para ${zap - (Number(sp.falhasWhatsapp) || 0)} de ${zap}.`
        : ` WhatsApp registrado para ${zap} (Evolution não configurada).`;
    }
  }
  const falhasWhatsapp = Number(sp.falhasWhatsapp) || 0;
  if (!texto) return null;
  return (
    <>
      <Alert className="border-emerald-200 bg-emerald-50 text-emerald-800">
        <CheckCircle2 />
        <AlertDescription className="text-emerald-800">{texto}</AlertDescription>
      </Alert>
      {sp.ok === "enviado" && falhas > 0 && (
        <Alert className="border-amber-300 bg-amber-50 text-amber-900">
          <AlertTriangle />
          <AlertDescription className="text-amber-900">
            O envio falhou para {falhas} aprovador(es). A versão está emitida e os links existem; veja o motivo na Caixa de saída e use “Reenviar”.
          </AlertDescription>
        </Alert>
      )}
      {sp.ok === "enviado" && falhasWhatsapp > 0 && (
        <Alert className="border-amber-300 bg-amber-50 text-amber-900">
          <AlertTriangle />
          <AlertDescription className="text-amber-900">
            O WhatsApp falhou para {falhasWhatsapp} aprovador(es); o e-mail seguiu normalmente. Veja o motivo na Caixa de saída.
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}

async function Conteudo({ params, searchParams }: Pick<PageProps<"/admin/relatorios/[id]">, "params" | "searchParams">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const c = await montarConteudo(id);
  if (!c) notFound();
  const { relatorio: r, cliente, contrato } = c;
  // Até a aprovação o relatório pode ser atualizado e ganhar uma versão nova (v2, v3…); a página mostra os dados de agora.
  const editavel = podeAtualizarRelatorio(r.status);
  const ultima = r.versoes.at(-1);
  // Outros relatórios do contrato cujo período cruza este: as visitas ficam em um só relatório, então vale avisar.
  const cruzam = await relatoriosQueCruzam(r);

  // Aprovado: mostra o conteúdo congelado da versão aprovada (o CEP já foi congelado junto). Antes disso, ou sem conteúdo
  // congelado (como o relatório de exemplo), mostra os dados atuais: as visitas sem CEP começam a ser
  // convertidas agora, e a tela se atualiza sozinha.
  const congelado = !editavel && !!ultima?.conteudo;
  const agora = await horaDoServidor();
  if (!congelado) for (const v of c.visitas) agendarCepPendente(v, agora);
  const pendentes = congelado ? 0 : locaisPendentes(c.visitas);

  const dados: DadosConteudo =
    congelado && ultima?.conteudo
      ? ultima.conteudo
      : {
          cliente: { nome: cliente.nome, cnpj: cliente.cnpj, contrato: contrato.texto },
          sistema: { codigo: contrato.sistema, nome: contrato.sistemaNome },
          de: r.de,
          ate: r.ate,
          visitas: c.visitas,
          deOutroPeriodo: [...c.deOutroPeriodo],
          minutosPresenciais: c.minutosPresenciais,
          minutosOnline: c.minutosOnline,
          // Prévia, buscada agora; na emissão estes números são congelados na versão.
          relatorioAtendimentos: contrato.relatorioAtendimentos,
          suporte: await buscarResumoSuporte(cliente, r.de, r.ate, (await buscarSistema(contrato.sistema))?.nomeFortics),
          // Cronograma de implantação do contrato, na situação de hoje; na emissão também é congelado.
          cronograma: await congelarCronograma(contrato.id, dataLocal(agora)),
        };

  return (
    <div className="space-y-6">
      <AtualizarEnquantoPendente pendente={pendentes > 0} tentativas={Math.min(40, 8 + pendentes)} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
            {cliente.nome}
            <span className="font-normal text-muted-foreground">· {contrato.sistemaNome}</span>
            <StatusRelatorioBadge status={r.status} />
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatarDataCurta(r.de)} a {formatarDataCurta(r.ate)}
            {r.versoes.length > 0 && ` · versão v${r.versoes.length}`} · atualizado em {formatarDataHora(r.atualizadoEm)}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          {editavel && (
            <AcoesRelatorio
              id={r.id}
              proximaVersao={r.versoes.length + 1}
              ultimaVersao={r.versoes.length}
              jaEnviada={r.status === "enviado"}
              aprovadores={contrato.aprovadores.filter((a) => a.ativo).map((a) => ({ nome: a.nome, email: a.email, telefone: a.telefone }))}
              whatsappReal={whatsappReal()}
              visitas={c.visitas.length}
              horas={formatarMinutos(c.minutosPresenciais)}
              bloqueio={(() => {
                const pode = conteudoParaEmitir(c.visitas.length, dados.suporte);
                return pode.ok ? null : pode.motivo;
              })()}
            />
          )}
          <ExcluirRelatorio
            id={r.id}
            status={r.status}
            versoes={r.versoes.length}
            resumo={`${cliente.nome} · ${contrato.sistemaNome} · ${formatarDataCurta(r.de)} a ${formatarDataCurta(r.ate)}${r.versoes.length ? ` · v${r.versoes.length}` : ""}`}
          />
        </div>
      </div>

      <Mensagem sp={sp} />

      {cruzam.length > 0 && (
        <Alert>
          <AlertTriangle />
          <AlertDescription>
            Este período cruza {cruzam.length === 1 ? "outro relatório" : "outros relatórios"} deste contrato:{" "}
            {cruzam.map((o, i) => (
              <span key={o.id}>
                {i > 0 && ", "}
                <Link href={`/admin/relatorios/${o.id}`} className="font-medium underline underline-offset-2">
                  {formatarDataCurta(o.de)} a {formatarDataCurta(o.ate)}
                </Link>
              </span>
            ))}
            . Cada visita fica em um relatório só: as que já estão no outro continuam lá (para movê-las, exclua o outro relatório e use “Atualizar” aqui). Os chamados de suporte vêm
            do período e aparecem nos dois.
          </AlertDescription>
        </Alert>
      )}

      {r.status === "ajuste_solicitado" && ultima?.decisao?.tipo === "ajuste" && (
        <Alert className="border-amber-300 bg-amber-50 text-amber-900">
          <MessageSquareWarning />
          <AlertDescription className="text-amber-900">
            <div className="font-medium">
              {ultima.decisao.aprovadorNome} pediu ajuste na v{ultima.numero} em {formatarDataHora(ultima.decisao.em)}:
            </div>
            <p className="mt-1 italic">“{ultima.decisao.motivo}”</p>
            <p className="mt-2 text-xs">
              Abra as visitas abaixo e use “Corrigir” (o motivo fica no histórico). Se faltou ou sobrou visita, use “Atualizar”. Depois, emita a v{r.versoes.length + 1} e
              envie: os links da v{ultima.numero} deixam de valer.
            </p>
          </AlertDescription>
        </Alert>
      )}
      {r.status === "aprovado" && (
        <Alert className="border-emerald-200 bg-emerald-50 text-emerald-800">
          <Lock />
          <AlertDescription className="text-emerald-800">
            Aprovado por {ultima?.decisao?.aprovadorNome} em {ultima?.decisao ? formatarDataHora(ultima.decisao.em) : "—"}. O
            relatório e as visitas estão travados.
          </AlertDescription>
        </Alert>
      )}

      {editavel && ultima?.conteudo && (
        <Mudancas
          titulo={`O que mudou desde a v${ultima.numero} (entrará na v${r.versoes.length + 1})`}
          visitas={c.visitas}
          idsAnteriores={ultima.visitaIds}
          visitasAnteriores={ultima.conteudo.visitas}
          desde={ultima.emitidoEm}
        />
      )}

      {r.versoes.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="size-4" />
              Histórico de versões
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {[...r.versoes].reverse().map((v) => (
                <li key={v.numero} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="text-sm">
                    <div className="font-medium">
                      v{v.numero} · emitida em {formatarDataHora(v.emitidoEm)} · {v.visitaIds.length} visita(s)
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                      <Mail className="size-3" />
                      {v.enviadoPara.length ? `Enviada para ${v.enviadoPara.map((p) => p.nome).join(", ")}` : "Ainda não enviada por e-mail"}
                    </div>
                    <div className="mt-1 text-xs">
                      {v.decisao ? (
                        v.decisao.tipo === "aprovado" ? (
                          <span className="text-emerald-700">
                            Aprovada por {v.decisao.aprovadorNome} em {formatarDataHora(v.decisao.em)}
                          </span>
                        ) : (
                          <span className="text-amber-700">
                            Ajuste pedido por {v.decisao.aprovadorNome} em {formatarDataHora(v.decisao.em)}: “{v.decisao.motivo}”
                          </span>
                        )
                      ) : v.numero < r.versoes.length ? (
                        <span className="text-muted-foreground">Substituída pela v{v.numero + 1}.</span>
                      ) : v.enviadoPara.length ? (
                        <span className="text-muted-foreground">Aguardando decisão do cliente.</span>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {v.conteudo && (
                      <Link
                        href={`/admin/relatorios/${r.id}/versoes/${v.numero}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm hover:bg-muted"
                      >
                        <Eye className="size-4" />
                        Ver
                      </Link>
                    )}
                    {v.pdfUrl && (
                      <a
                        href={`/admin/relatorios/${r.id}/versoes/${v.numero}/pdf`}
                        download
                        className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm hover:bg-muted"
                      >
                        <Download className="size-4" />
                        PDF ({Math.max(1, Math.round(v.pdfTamanho / 1024))} KB)
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <ConteudoRelatorio
        c={dados}
        tituloVisitas={editavel ? (r.versoes.length ? `Visitas para a v${r.versoes.length + 1}` : "Visitas incluídas") : `Visitas da versão v${ultima?.numero}`}
        linkVisitas
      />
      <p className="text-xs text-muted-foreground">
        {editavel
          ? "Prévia do conteúdo como o cliente verá (CPF mascarado). Para corrigir uma visita, abra-a e use “Corrigir”. “Atualizar” busca de novo as visitas e os chamados."
          : "Conteúdo exatamente como foi aprovado pelo cliente."}
      </p>
    </div>
  );
}
