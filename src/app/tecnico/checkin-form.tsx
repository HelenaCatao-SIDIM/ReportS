"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AlertCircle, Check, Clock, Loader2, LocateFixed, MapPin, Monitor, Plus, Users, X } from "lucide-react";
import type { ClienteCheckin } from "@/lib/repo/contratos";
import type { MeioRegistro, TipoVisita } from "@/lib/types";
import { detectarMeio } from "@/lib/meio";
import { chaveRascunhoCheckin, sugereTemasPorEquipe } from "@/lib/regras-visita";
import type { PendenciaCronograma } from "@/lib/cronograma";
import { ehPresencial, ehPresencialVisita, TIPO_ONLINE, TIPOS_VISITA } from "@/lib/visitas";
import { cn } from "@/lib/utils";
import { fazerCheckin, criarEstabelecimentoNoLocal, type CheckinState } from "./actions";
import { useAcao } from "@/components/form/use-acao";
import { selectClass } from "@/components/form/campo";
import { CampoBusca } from "@/components/form/campo-busca";
import { PendenciasCronograma } from "@/components/cronograma/pendencias-cronograma";
import { FotoCampo } from "@/components/tecnico/foto-campo";
import { guardarRascunho, lerRascunho } from "@/components/tecnico/rascunho";
import { useGps } from "@/components/tecnico/use-gps";
import { usePreviaCep } from "@/components/tecnico/use-previa-cep";
import { TextoLocal } from "@/components/tecnico/texto-local";
import { formatarCep } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";

const select = cn(selectClass, "h-11 bg-background text-base");

// O aparelho só é conhecido no navegador; no servidor fica vazio e o valor entra após a hidratação.
const semAssinatura = () => () => {};
const meioNoNavegador = (): MeioRegistro | null => detectarMeio();
const meioNoServidor = (): MeioRegistro | null => null;

/** O que o técnico já tinha escolhido no check-in. A foto e a localização não são guardadas: são pedidas de novo. */
interface RascunhoCheckin {
  clienteId: string;
  /** Contrato (sistema). Rascunhos antigos não têm. */
  contratoId?: string;
  unidadeId: string;
  /** Equipes marcadas. Rascunhos muito antigos podem não ter. */
  equipeIds?: string[];
  /** Tipos marcados. Rascunhos antigos têm só `tipo`. */
  tipos?: TipoVisita[];
  tipo?: TipoVisita | "";
  link: string;
}

function Erro({ msg }: { msg?: string }) {
  return msg ? <p className="mt-1.5 text-xs text-destructive">{msg}</p> : null;
}

function Secao({ numero, titulo, children }: { numero: number; titulo: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">{numero}</span>
          {titulo}
        </h2>
        {children}
      </CardContent>
    </Card>
  );
}

/** Linhas escritas no rodapé da foto do ambiente (nunca coordenadas). */
function linhasCarimbo(cep: string | null, cidade: string | null, uf: string | null) {
  const quando = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date());
  const local = cep ? `CEP ${formatarCep(cep)} (aprox.)${cidade ? ` · ${[cidade, uf].filter(Boolean).join("/")}` : ""}` : "CEP não identificado";
  return [quando, local];
}

export function CheckinForm({
  clientes,
  equipes = [],
  tecnicos = [],
  cronograma = [],
  porCep = false,
  carimbo = false,
}: {
  clientes: ClienteCheckin[];
  /** Equipes ativas, que podem ser marcadas. */
  equipes?: { id: string; nome: string }[];
  /** Outros técnicos que podem ser convidados para uma visita conjunta. */
  tecnicos?: { id: string; nome: string }[];
  cronograma?: PendenciaCronograma[];
  porCep?: boolean;
  carimbo?: boolean;
}) {
  const [state, onSubmit, pending] = useAcao<CheckinState>(fazerCheckin, {});
  const e = state.erros ?? {};

  const [clienteId, setClienteId] = useState("");
  const [contratoId, setContratoId] = useState("");
  const [unidadeId, setUnidadeId] = useState("");
  const [equipeIds, setEquipeIds] = useState<string[]>([]);
  const [tipos, setTipos] = useState<TipoVisita[]>([]);
  /** Visita prevista no cronograma que o técnico escolheu (preenche a atividade e as equipes). */
  const [previstaId, setPrevistaId] = useState<string | null>(null);
  const [temFoto, setTemFoto] = useState(false);
  const [link, setLink] = useState("");
  const { estado: gps, capturar } = useGps();
  const meio = useSyncExternalStore(semAssinatura, meioNoNavegador, meioNoServidor);
  const restaurado = useRef(false);

  // Visita conjunta: o principal marca e escolhe o(s) outro(s) técnico(s), que depois fazem o próprio check-in.
  const [conjunta, setConjunta] = useState(false);
  const [convidadoIds, setConvidadoIds] = useState<string[]>([]);
  const alternarConvidado = (id: string) => setConvidadoIds((atual) => (atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id]));

  // Cadastro de estabelecimento que não está na lista: nome + GPS do local (o técnico está ali).
  const { estado: gpsNovo, capturar: capturarNovo } = useGps();
  const [novasUnidades, setNovasUnidades] = useState<{ id: string; nome: string; endereco: string; clienteId: string }[]>([]);
  const [cadastrando, setCadastrando] = useState(false);
  const [nomeNovo, setNomeNovo] = useState("");
  const [erroNovo, setErroNovo] = useState<string | null>(null);
  const [salvandoNovo, setSalvandoNovo] = useState(false);

  // Ao reabrir a tela (aba fechada, celular travado), devolve o que já tinha sido escolhido.
  useEffect(() => {
    if (restaurado.current) return;
    const t = setTimeout(() => {
      const r = lerRascunho<RascunhoCheckin>(chaveRascunhoCheckin);
      const c = clientes.find((x) => x.id === r?.clienteId);
      if (r && c) {
        const u = c.unidades.find((x) => x.id === r.unidadeId);
        // Sistema com um só contrato já vem escolhido.
        const ct = c.contratos.find((x) => x.id === r.contratoId) ?? (c.contratos.length === 1 ? c.contratos[0] : undefined);
        // Rascunho novo tem `tipos`; o antigo, só `tipo`.
        const brutos = r.tipos ?? (r.tipo ? [r.tipo] : []);
        const tiposValidos = brutos.filter((t): t is TipoVisita => TIPOS_VISITA.some((x) => x.valor === t));
        setClienteId(c.id);
        setContratoId(ct?.id ?? "");
        setUnidadeId(u?.id ?? "");
        setEquipeIds((r.equipeIds ?? []).filter((id) => equipes.some((e) => e.id === id)));
        if (tiposValidos.length) {
          setTipos(tiposValidos);
          if (ehPresencialVisita(tiposValidos)) capturar();
          else setLink(r.link);
        }
      }
      restaurado.current = true;
    }, 0);
    return () => clearTimeout(t);
  }, [clientes, equipes, capturar]);

  // Guarda as escolhas a cada mudança, só depois da recuperação (senão apagaria o rascunho ao abrir).
  useEffect(() => {
    if (!restaurado.current) return;
    guardarRascunho(chaveRascunhoCheckin, { clienteId, contratoId, unidadeId, equipeIds, tipos, link } satisfies RascunhoCheckin);
  }, [clienteId, contratoId, unidadeId, equipeIds, tipos, link]);
  const previa = usePreviaCep(gps, porCep);
  const p = previa.fase === "pronto" ? previa.previa : null;

  const cliente = clientes.find((c) => c.id === clienteId);
  // Estabelecimentos do cliente + os que o técnico acabou de cadastrar no local.
  const unidadesDoCliente = cliente ? [...cliente.unidades, ...novasUnidades.filter((u) => u.clienteId === clienteId)] : [];
  const unidade = unidadesDoCliente.find((u) => u.id === unidadeId);
  const presencial = tipos.length ? ehPresencialVisita(tipos) : null;

  const contrato = cliente?.contratos.find((k) => k.id === contratoId);
  // As equipes que vão ser treinadas (implantação e treinamentos). Obrigatórias quando há equipe cadastrada.
  const opcoesEquipe = contrato && sugereTemasPorEquipe(tipos) ? equipes : [];
  const equipesOk = !opcoesEquipe.length || equipeIds.some((id) => opcoesEquipe.some((e) => e.id === id));
  const localOk = !!clienteId && !!contratoId && !!unidadeId && equipesOk;
  const alternarEquipe = (id: string) => setEquipeIds((atual) => (atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id]));
  const comprovacaoOk = presencial === null ? false : presencial ? gps.fase === "ok" && temFoto : temFoto && !!link.trim();
  const pronto = localOk && comprovacaoOk;

  /** Marca/desmarca um tipo. "Treinamento online" é exclusivo: ao marcá-lo, limpa os presenciais, e vice-versa. */
  function alternarTipo(t: TipoVisita) {
    const online = t === TIPO_ONLINE;
    const novos = tipos.includes(t)
      ? tipos.filter((x) => x !== t)
      : online
        ? [t]
        : [...tipos.filter((x) => x !== TIPO_ONLINE), t];
    setTipos(novos);
    // Mudou presencial × online: a foto é pedida de novo (a comprovação é outra).
    if (ehPresencialVisita(novos) !== ehPresencialVisita(tipos)) setTemFoto(false);
    if (ehPresencial(t) && !novos.includes(TIPO_ONLINE) && gps.fase === "parado") capturar();
  }

  const previstasDe = (cId: string, uId: string) => cronograma.filter((i) => i.contratoId === cId && i.unidadeId === uId);

  /** Escolhe a visita prevista: a atividade e as equipes dela vêm preenchidas (o técnico ainda pode ajustar). null = desfaz. */
  function escolherPrevista(item: PendenciaCronograma | null) {
    const anterior = cronograma.find((i) => i.id === previstaId);
    setPrevistaId(item?.id ?? null);
    if (!item) {
      // Desfazer a escolha tira as equipes que vieram da visita prevista (as que o técnico marcou à parte ficam).
      if (anterior) setEquipeIds((atuais) => atuais.filter((id) => !anterior.equipeIds.includes(id)));
      return;
    }
    if (!tipos.includes(item.tipo)) alternarTipo(item.tipo);
    setEquipeIds(item.equipeIds.filter((id) => equipes.some((e) => e.id === id)));
  }

  /**
   * Mudou o cliente, o sistema ou o estabelecimento. O que o técnico já escolheu (tipo, equipes, foto) fica: a ordem dos
   * campos é livre. Só sai o que tinha vindo da visita prevista do local anterior. A visita prevista de hoje (quando é uma só)
   * vem escolhida sozinha apenas se o técnico ainda não escolheu o tipo, para não trocar o que ele já marcou.
   */
  function aoMudarLocal(cId: string, uId: string) {
    const anterior = cronograma.find((i) => i.id === previstaId);
    setPrevistaId(null);
    if (anterior) setEquipeIds((atuais) => atuais.filter((id) => !anterior.equipeIds.includes(id)));
    const deHoje = previstasDe(cId, uId).filter((i) => i.diasParaPrazo === 0);
    if (deHoje.length === 1 && (!tipos.length || anterior)) escolherPrevista(deHoje[0]);
  }

  /** Cadastra, no local, o estabelecimento que não está na lista e já o deixa escolhido. */
  async function cadastrarEstab() {
    setErroNovo(null);
    const nome = nomeNovo.trim();
    if (nome.length < 2) {
      setErroNovo("Digite o nome do estabelecimento.");
      return;
    }
    if (gpsNovo.fase !== "ok") {
      setErroNovo("Toque em “Usar minha localização” para marcar o ponto.");
      return;
    }
    setSalvandoNovo(true);
    const r = await criarEstabelecimentoNoLocal({ clienteId, nome, latitude: gpsNovo.latitude, longitude: gpsNovo.longitude }).catch(
      () => ({ ok: false, erro: "Não foi possível cadastrar. Tente de novo." }) as const,
    );
    setSalvandoNovo(false);
    if (!r.ok) {
      setErroNovo(r.erro);
      return;
    }
    setNovasUnidades((atuais) => [...atuais, { ...r.unidade, clienteId }]);
    setUnidadeId(r.unidade.id);
    aoMudarLocal(contratoId, r.unidade.id);
    setCadastrando(false);
    setNomeNovo("");
  }

  if (!clientes.length) {
    return (
      <Alert>
        <AlertCircle />
        <AlertDescription>Nenhum cliente disponível para check-in. Fale com a coordenação.</AlertDescription>
      </Alert>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <input type="hidden" name="meio" value={meio ?? ""} />
      {e.geral && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertDescription>{e.geral}</AlertDescription>
        </Alert>
      )}

      <Secao numero={1} titulo="Onde você está">
        <div>
          <Label htmlFor="clienteId" className="mb-1.5">
            Cliente
          </Label>
          <select
            id="clienteId"
            name="clienteId"
            value={clienteId}
            onChange={(ev) => {
              setClienteId(ev.target.value);
              const c = clientes.find((x) => x.id === ev.target.value);
              // Sistema e estabelecimento únicos já vêm escolhidos.
              const cId = c?.contratos.length === 1 ? c.contratos[0].id : "";
              const uId = c?.unidades.length === 1 ? c.unidades[0].id : "";
              setContratoId(cId);
              setUnidadeId(uId);
              aoMudarLocal(cId, uId);
            }}
            className={select}
          >
            <option value="">Escolha o cliente</option>
            {clientes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
          <Erro msg={e.cliente} />
        </div>
        <div>
          <Label htmlFor="contratoId" className="mb-1.5">
            Sistema
          </Label>
          <select id="contratoId" name="contratoId" value={contratoId} disabled={!cliente} onChange={(ev) => {
              setContratoId(ev.target.value);
              aoMudarLocal(ev.target.value, unidadeId);
            }} className={select}>
            <option value="">{cliente ? "Escolha o sistema" : "Escolha o cliente primeiro"}</option>
            {cliente?.contratos.map((k) => (
              <option key={k.id} value={k.id}>
                {k.sistemaNome}
              </option>
            ))}
          </select>
          <Erro msg={e.contrato} />
        </div>
        <div>
          <Label htmlFor="unidadeId" className="mb-1.5">
            Estabelecimento
          </Label>
          <CampoBusca
            id="unidadeId"
            name="unidadeId"
            opcoes={unidadesDoCliente.map((u) => ({ id: u.id, nome: u.nome }))}
            valor={unidadeId}
            desabilitado={!cliente}
            invalido={!!e.unidade}
            placeholder="Busque o estabelecimento pelo nome"
            placeholderDesabilitado="Escolha o cliente primeiro"
            textoVazio="Nenhum estabelecimento encontrado."
            onEscolher={(uId) => {
              setUnidadeId(uId);
              aoMudarLocal(contratoId, uId);
            }}
          />
          {unidade?.endereco && (
            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="size-3" />
              {unidade.endereco}
            </p>
          )}

          {cliente && !cadastrando && (
            <button
              type="button"
              onClick={() => {
                setCadastrando(true);
                setErroNovo(null);
                if (gpsNovo.fase === "parado") capturarNovo();
              }}
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <Plus className="size-3.5" />
              Não está na lista? Cadastrar no local
            </button>
          )}
          {cliente && cadastrando && (
            <div className="mt-2 space-y-2 rounded-lg border border-dashed p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Novo estabelecimento</span>
                <button
                  type="button"
                  onClick={() => {
                    setCadastrando(false);
                    setErroNovo(null);
                  }}
                  className="text-muted-foreground hover:text-foreground"
                  aria-label="Cancelar"
                >
                  <X className="size-4" />
                </button>
              </div>
              <p className="text-xs text-muted-foreground">Cadastre estando no local: a localização do aparelho vira o ponto do estabelecimento.</p>
              <Input
                value={nomeNovo}
                onChange={(ev) => setNomeNovo(ev.target.value)}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter") {
                    ev.preventDefault();
                    cadastrarEstab();
                  }
                }}
                placeholder="Nome do estabelecimento"
                className="h-11 text-base"
                aria-invalid={!!erroNovo}
              />
              <div className="flex items-center gap-2 rounded-md border p-2">
                <div
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-full",
                    gpsNovo.fase === "ok" ? "bg-emerald-100 text-emerald-700" : "bg-muted text-muted-foreground",
                  )}
                >
                  {gpsNovo.fase === "buscando" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : gpsNovo.fase === "ok" ? (
                    <Check className="size-4" />
                  ) : (
                    <LocateFixed className="size-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1 text-sm">
                  {gpsNovo.fase === "ok" ? (
                    <span className="text-xs text-emerald-700">Localização marcada (aprox. {Math.round(gpsNovo.precisao)} m)</span>
                  ) : gpsNovo.fase === "buscando" ? (
                    <span className="text-xs text-muted-foreground">Obtendo a localização…</span>
                  ) : gpsNovo.fase === "erro" ? (
                    <span className="text-xs text-destructive">{gpsNovo.mensagem}</span>
                  ) : (
                    <span className="text-xs text-muted-foreground">Toque para marcar onde você está.</span>
                  )}
                </div>
                <Button type="button" size="sm" variant="outline" onClick={capturarNovo} disabled={gpsNovo.fase === "buscando"}>
                  {gpsNovo.fase === "ok" ? "Atualizar" : "Usar minha localização"}
                </Button>
              </div>
              {erroNovo && <p className="text-xs text-destructive">{erroNovo}</p>}
              <Button type="button" onClick={cadastrarEstab} disabled={salvandoNovo} className="h-10 w-full">
                {salvandoNovo ? <Loader2 className="animate-spin" /> : <Plus />}
                Cadastrar e escolher
              </Button>
            </div>
          )}
          {contratoId && unidade && <PendenciasCronograma itens={previstasDe(contratoId, unidade.id)} escolhidoId={previstaId} onEscolher={escolherPrevista} />}
          <Erro msg={e.unidade} />
        </div>
      </Secao>

      <Secao numero={2} titulo="Tipo de visita">
        <p className="text-xs text-muted-foreground">Pode marcar mais de um (ex.: visita técnica + treinamento). “Treinamento online” é à parte.</p>
        <div className="grid grid-cols-2 gap-2">
          {TIPOS_VISITA.map((t) => (
            <label
              key={t.valor}
              className={cn(
                "flex min-h-12 cursor-pointer items-center justify-center rounded-lg border px-2 text-center text-sm transition-colors",
                tipos.includes(t.valor) ? "border-primary bg-primary/10 font-medium text-primary" : "hover:bg-muted/50",
              )}
            >
              <input type="checkbox" name="tipos" value={t.valor} checked={tipos.includes(t.valor)} onChange={() => {
                  alternarTipo(t.valor);
                  // Marcou/desmarcou algo diferente da visita prevista: deixa de ser a prevista escolhida.
                  if (cronograma.find((i) => i.id === previstaId)?.tipo !== t.valor) setPrevistaId(null);
                }} className="sr-only" />
              {t.label}
            </label>
          ))}
        </div>
        <Erro msg={e.tipo} />
        {opcoesEquipe.length > 0 && (
          <fieldset className="space-y-2 pt-1">
            <legend className="mb-1.5 text-sm font-medium">Equipes que vão ser treinadas</legend>
            <div className="grid gap-2">
              {opcoesEquipe.map((eq) => {
                const marcada = equipeIds.includes(eq.id);
                return (
                  <label
                    key={eq.id}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 text-sm transition-colors",
                      marcada ? "border-primary bg-primary/10 font-medium text-primary" : "hover:bg-muted/50",
                    )}
                  >
                    <input type="checkbox" name="equipeIds" value={eq.id} checked={marcada} onChange={() => alternarEquipe(eq.id)} className="size-4 accent-primary" />
                    {eq.nome}
                  </label>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">Dá para mudar durante a visita, até o check-out.</p>
            <Erro msg={e.equipes} />
          </fieldset>
        )}
      </Secao>

      {presencial === true && meio === "computador" && (
        <Alert>
          <Monitor />
          <AlertDescription>
            Você está no computador. Em visita presencial, o ideal é fazer o check-in pelo celular: a localização do computador costuma ser pouco precisa. Você
            pode continuar; o relatório mostrará que o registro foi feito pelo computador.
          </AlertDescription>
        </Alert>
      )}

      {presencial === true && (
        <Secao numero={3} titulo="Comprovação no local">
          <div className="rounded-lg border p-3">
            <input type="hidden" name="latitude" value={gps.fase === "ok" ? gps.latitude : ""} />
            <input type="hidden" name="longitude" value={gps.fase === "ok" ? gps.longitude : ""} />
            <input type="hidden" name="precisao" value={gps.fase === "ok" ? gps.precisao : ""} />
            <input type="hidden" name="capturadoEm" value={gps.fase === "ok" ? gps.capturadoEm : ""} />
            <div className="flex items-start gap-3">
              <div
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-full",
                  gps.fase === "ok" ? "bg-emerald-100 text-emerald-700" : "bg-muted text-muted-foreground",
                )}
              >
                {gps.fase === "buscando" ? <Loader2 className="size-4 animate-spin" /> : gps.fase === "ok" ? <Check className="size-4" /> : <LocateFixed className="size-4" />}
              </div>
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-medium">Localização</div>
                {gps.fase === "parado" && <p className="text-xs text-muted-foreground">Registrada só agora e no check-out.</p>}
                {gps.fase === "buscando" && <p className="text-xs text-muted-foreground">Obtendo a localização…</p>}
                {gps.fase === "ok" && <TextoLocal gps={gps} porCep={porCep} previa={previa} />}
                {gps.fase === "erro" && <p className="text-xs text-destructive">{gps.mensagem}</p>}
              </div>
              {(gps.fase === "parado" || gps.fase === "erro") && (
                <Button type="button" size="sm" variant="outline" onClick={capturar}>
                  {gps.fase === "erro" ? "Tentar de novo" : "Capturar"}
                </Button>
              )}
            </div>
            <Erro msg={e.gps} />
          </div>
          <div>
            <div className="mb-1.5 text-sm font-medium">Foto do ambiente</div>
            <FotoCampo
              key={`foto-${presencial}`}
              name="fotoAmbiente"
              rotulo="Foto do ambiente"
              invalido={!!e.foto}
              onMudar={setTemFoto}
              carimbo={carimbo ? () => linhasCarimbo(p?.status === "ok" ? p.cep : null, p?.cidade ?? null, p?.uf ?? null) : undefined}
            />
            <Erro msg={e.foto} />
          </div>
        </Secao>
      )}

      {presencial === false && (
        <Secao numero={3} titulo="Comprovação da reunião online">
          <div>
            <Label htmlFor="linkReuniao" className="mb-1.5">
              Link da reunião
            </Label>
            <Input
              id="linkReuniao"
              name="linkReuniao"
              type="url"
              inputMode="url"
              value={link}
              onChange={(ev) => setLink(ev.target.value)}
              placeholder="https://"
              className="h-11 text-base"
              aria-invalid={!!e.link}
            />
            <Erro msg={e.link} />
          </div>
          <div>
            <div className="mb-1.5 text-sm font-medium">Print da tela</div>
            <FotoCampo key={`print-${presencial}`} name="printTela" origem="galeria" rotulo="Print da tela" invalido={!!e.print} onMudar={setTemFoto} />
            <Erro msg={e.print} />
          </div>
        </Secao>
      )}

      {tecnicos.length > 0 && (
        <Card>
          <CardContent className="space-y-3">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={conjunta}
                onChange={(ev) => {
                  setConjunta(ev.target.checked);
                  if (!ev.target.checked) setConvidadoIds([]);
                }}
                className="mt-0.5 size-4 accent-primary"
              />
              <span>
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  <Users className="size-4" />
                  Visita conjunta
                </span>
                <span className="text-xs text-muted-foreground">Marque se outro(s) técnico(s) vão trabalhar nesta visita com você.</span>
              </span>
            </label>
            {conjunta && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  Escolha quem mais vai participar. Cada um vê a visita no próprio app e faz o próprio check-in ao chegar.
                </p>
                <input type="hidden" name="conjunta" value="1" />
                <div className="grid gap-2">
                  {tecnicos.map((t) => {
                    const marcado = convidadoIds.includes(t.id);
                    return (
                      <label
                        key={t.id}
                        className={cn(
                          "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 text-sm transition-colors",
                          marcado ? "border-primary bg-primary/10 font-medium text-primary" : "hover:bg-muted/50",
                        )}
                      >
                        <input type="checkbox" name="convidadoIds" value={t.id} checked={marcado} onChange={() => alternarConvidado(t.id)} className="size-4 accent-primary" />
                        {t.nome}
                      </label>
                    );
                  })}
                </div>
                {convidadoIds.length === 0 && <p className="text-xs text-amber-700">Escolha ao menos um técnico ou desmarque “Visita conjunta”.</p>}
                <Erro msg={e.convidados} />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <div className="space-y-2 pb-2">
        <Button type="submit" disabled={!pronto || (conjunta && convidadoIds.length === 0) || pending} className="h-12 w-full text-base">
          {pending ? <Loader2 className="animate-spin" /> : <Clock />}
          Fazer check-in
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          {pronto ? "A data e a hora de entrada são registradas pelo servidor." : "Preencha os passos acima para liberar o check-in."}
        </p>
      </div>
    </form>
  );
}
