"use client";

import { useState, useTransition } from "react";
import { AlertCircle, CheckCircle2, Loader2, Plus, Search, Send, TriangleAlert, X } from "lucide-react";
import type { DestinoAviso } from "@/lib/repo/configuracoes";
import { formatarTelefone } from "@/lib/format";
import { buscarGrupos, enviarTesteWhatsapp, salvarAvisos } from "./mensagens-actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type Resultado = { ok: boolean; texto: string } | null;

const rotulo = (d: DestinoAviso) => (d.numero.endsWith("@g.us") ? `${d.nome} (grupo)` : `${d.nome}${d.nome.replace(/\D/g, "") === d.numero ? "" : ` · ${formatarTelefone(d.numero)}`}`);

/** WhatsApp pela Evolution API: situação da configuração no servidor e os destinos dos avisos internos. */
export function WhatsappConfig({ falta, trava, destinos: iniciais }: { falta: string[]; trava: string | null; destinos: DestinoAviso[] }) {
  const configurado = falta.length === 0;
  const [destinos, setDestinos] = useState(iniciais);
  const [numero, setNumero] = useState("");
  const [grupos, setGrupos] = useState<{ id: string; nome: string }[] | null>(null);
  const [resultado, setResultado] = useState<Resultado>(null);
  const [alterado, setAlterado] = useState(false);
  const [pendente, start] = useTransition();

  function mudar(novos: DestinoAviso[]) {
    setDestinos(novos);
    setAlterado(true);
    setResultado(null);
  }
  function acrescentarNumero() {
    const d = numero.replace(/\D/g, "");
    if (d.length < 10) return setResultado({ ok: false, texto: "Informe o celular com DDD." });
    if (!destinos.some((x) => x.numero === d)) mudar([...destinos, { numero: d, nome: formatarTelefone(d) }]);
    setNumero("");
  }
  const salvar = () =>
    start(async () => {
      const erro = await salvarAvisos(destinos);
      setResultado(erro ? { ok: false, texto: erro } : { ok: true, texto: "Destinos salvos." });
      if (!erro) setAlterado(false);
    });
  const procurar = () =>
    start(async () => {
      const r = await buscarGrupos();
      if ("erro" in r) setResultado({ ok: false, texto: r.erro });
      else setGrupos(r.grupos);
    });
  const testar = () => start(async () => setResultado(await enviarTesteWhatsapp()));

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>WhatsApp (Evolution API)</CardTitle>
        <CardDescription>
          O relatório vai também pelo WhatsApp aos aprovadores que têm celular no cadastro, com o PDF e o link de aprovação. A equipe recebe avisos aqui quando
          um relatório é enviado, aprovado ou tem ajuste pedido.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {configurado ? (
          <p className="flex items-center gap-1.5 text-sm text-emerald-700">
            <CheckCircle2 className="size-4" /> Configurado no servidor.
          </p>
        ) : (
          <Alert className="border-amber-300 bg-amber-50 text-amber-900">
            <TriangleAlert />
            <AlertDescription className="text-amber-900">
              Ainda não configurado no servidor: as mensagens ficam só registradas na Caixa de saída. Falta no .env.local: {falta.join("; ")}.
            </AlertDescription>
          </Alert>
        )}
        {trava && (
          <p className="text-sm text-amber-800">Trava de teste ligada: toda mensagem vai só para {trava}, com o destino original no início.</p>
        )}

        <div className="space-y-2">
          <div className="text-sm font-medium">Avisos internos vão para</div>
          {destinos.length ? (
            <ul className="divide-y rounded-lg border">
              {destinos.map((d) => (
                <li key={d.numero} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  {rotulo(d)}
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Tirar ${d.nome}`} onClick={() => mudar(destinos.filter((x) => x.numero !== d.numero))}>
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nenhum destino: os avisos internos não são enviados.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Input
              value={numero}
              onChange={(e) => setNumero(formatarTelefone(e.target.value))}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), acrescentarNumero())}
              placeholder="Celular com DDD"
              inputMode="tel"
              aria-label="Celular com DDD"
              className="h-9 max-w-52"
            />
            <Button type="button" variant="outline" onClick={acrescentarNumero}>
              <Plus /> Número
            </Button>
            <Button type="button" variant="outline" onClick={procurar} disabled={pendente || !configurado}>
              <Search /> Escolher grupo
            </Button>
          </div>
          {grupos && (
            <ul className="max-h-56 divide-y overflow-y-auto rounded-lg border">
              {grupos.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">O número da instância não participa de nenhum grupo.</li>}
              {grupos.map((g) => {
                const ja = destinos.some((x) => x.numero === g.id);
                return (
                  <li key={g.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
                    {g.nome || g.id}
                    <Button type="button" size="sm" variant="ghost" disabled={ja} onClick={() => mudar([...destinos, { numero: g.id, nome: g.nome || "Grupo" }])}>
                      {ja ? "Escolhido" : "Escolher"}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {resultado && (
          <Alert className={resultado.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-destructive/40 bg-destructive/5 text-destructive"}>
            {resultado.ok ? <CheckCircle2 /> : <AlertCircle />}
            <AlertDescription className={resultado.ok ? "text-emerald-800" : "text-destructive"}>{resultado.texto}</AlertDescription>
          </Alert>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={testar} disabled={pendente || alterado} title={alterado ? "Salve os destinos antes de testar" : undefined}>
            <Send /> Enviar teste
          </Button>
          <Button type="button" onClick={salvar} disabled={pendente || !alterado}>
            {pendente && <Loader2 className="animate-spin" />}
            Salvar destinos
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
