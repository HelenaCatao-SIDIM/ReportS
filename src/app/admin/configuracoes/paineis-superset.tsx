"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { AlertCircle, CheckCircle2, Loader2, Plus, TriangleAlert } from "lucide-react";
import type { PainelSuperset } from "@/lib/types";
import { alternarPainel, salvarPainel, testarSuperset, type PainelFormState, type TesteSupersetState } from "./paineis-actions";
import { BotaoAtivo } from "@/components/form/botao-ativo";
import { Campo } from "@/components/form/campo";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

function PainelForm({ painel, onSalvo }: { painel?: PainelSuperset; onSalvo: () => void }) {
  const [state, action, pending] = useActionState<PainelFormState, FormData>(salvarPainel.bind(null, painel?.id ?? null), {});
  const e = state.erros ?? {};
  const v = state.valores ?? painel;

  useEffect(() => {
    if (state.ok) onSalvo();
  }, [state, onSalvo]);

  return (
    <form action={action} noValidate key={JSON.stringify(state.valores ?? null)} className="grid gap-4">
      {e.geral && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertDescription>{e.geral}</AlertDescription>
        </Alert>
      )}
      <Campo id="p-nome" label="Nome do painel" erro={e.nome} dica="Como aparece na tela Painéis (ex.: Evidências, Consultas).">
        <Input id="p-nome" name="nome" defaultValue={v?.nome} className="h-9" aria-invalid={!!e.nome} />
      </Campo>
      <Campo id="p-embed" label="Id de embed" erro={e.embedId} dica="No Superset: abra o painel → ⋯ → Embed dashboard → copie o id mostrado ali.">
        <Input id="p-embed" name="embedId" defaultValue={v?.embedId} placeholder="a02a6290-8831-4237-a405-aa306a97e25d" className="h-9 font-mono text-xs" autoComplete="off" aria-invalid={!!e.embedId} />
      </Campo>
      <Campo
        id="p-coluna"
        label="Coluna do cliente"
        erro={e.colunaCliente}
        dica="Coluna que diz de qual cliente é cada linha, com o mesmo nome em todas as tabelas do painel (ex.: municipio). O filtro do cliente usa esta coluna."
      >
        <Input id="p-coluna" name="colunaCliente" defaultValue={v?.colunaCliente} placeholder="municipio" className="h-9 font-mono text-xs" autoComplete="off" aria-invalid={!!e.colunaCliente} />
      </Campo>
      <DialogFooter>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {painel ? "Salvar" : "Cadastrar painel"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function PainelDialogo({ painel }: { painel?: PainelSuperset }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      {painel ? (
        <Button variant="ghost" size="sm" onClick={() => setAberto(true)}>
          Editar
        </Button>
      ) : (
        <Button variant="outline" onClick={() => setAberto(true)}>
          <Plus />
          Novo painel
        </Button>
      )}
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{painel ? "Editar painel" : "Novo painel do Superset"}</DialogTitle>
            <DialogDescription>O painel abre na tela Painéis, sempre filtrado pelo cliente escolhido.</DialogDescription>
          </DialogHeader>
          {/* Remonta a cada abertura para começar sem erros antigos */}
          {aberto && <PainelForm painel={painel} onSalvo={() => setAberto(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Resultado({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <Alert className={ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-destructive/40 bg-destructive/5 text-destructive"}>
      {ok ? <CheckCircle2 /> : <AlertCircle />}
      <AlertDescription className={ok ? "text-emerald-800" : "text-destructive"}>{children}</AlertDescription>
    </Alert>
  );
}

/**
 * Painéis do Superset em Configurações: a situação da conexão (lida do .env.local do servidor, sem mostrar senha), o teste e o
 * cadastro dos painéis.
 */
export function PaineisSuperset({ falta, url, paineis }: { falta: string[]; url: string | null; paineis: PainelSuperset[] }) {
  const [teste, setTeste] = useState<TesteSupersetState | null>(null);
  const [testando, iniciar] = useTransition();
  const configurado = falta.length === 0;

  return (
    <Card className="max-w-4xl">
      <CardHeader>
        <CardTitle>Painéis do Superset</CardTitle>
        <CardDescription>
          Painéis do Superset (evidências, consultas…) abertos dentro do ReportS, na tela Painéis, sempre filtrados pelo cliente. O endereço, o usuário e a senha
          do Superset ficam no servidor do ReportS (.env.local); o passo a passo está em docs/superset.md.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {configurado ? (
          <p className="text-sm">
            Superset: <span className="font-mono text-xs">{url}</span>
          </p>
        ) : (
          <Alert className="border-amber-300 bg-amber-50 text-amber-900">
            <TriangleAlert />
            <AlertDescription className="text-amber-900">Conexão ainda não configurada no servidor do ReportS. Falta: {falta.join("; ")}.</AlertDescription>
          </Alert>
        )}

        {teste?.conexao && (
          <Resultado ok={teste.conexao.ok}>
            {teste.conexao.texto}
            {teste.paineis && teste.paineis.length > 0 && (
              <ul className="mt-1 list-disc pl-4">
                {teste.paineis.map((p) => (
                  <li key={p.nome}>
                    {p.nome}: {p.texto}
                  </li>
                ))}
              </ul>
            )}
          </Resultado>
        )}

        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Painel</TableHead>
                <TableHead>Id de embed</TableHead>
                <TableHead>Coluna do cliente</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead className="pr-4 text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paineis.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    Nenhum painel cadastrado.
                  </TableCell>
                </TableRow>
              )}
              {paineis.map((p) => (
                <TableRow key={p.id} className={cn(!p.ativo && "text-muted-foreground")}>
                  <TableCell className="pl-4 font-medium">{p.nome}</TableCell>
                  <TableCell className="font-mono text-xs">{p.embedId}</TableCell>
                  <TableCell className="font-mono text-xs">{p.colunaCliente}</TableCell>
                  <TableCell>
                    <Badge variant={p.ativo ? "outline" : "destructive"}>{p.ativo ? "Ativo" : "Inativo"}</Badge>
                  </TableCell>
                  <TableCell className="pr-4 text-right whitespace-nowrap">
                    <PainelDialogo painel={p} />
                    <BotaoAtivo ativo={p.ativo} confirmacao={`Inativar o painel "${p.nome}"? Ele deixa de aparecer na tela Painéis.`} acao={alternarPainel.bind(null, p.id, !p.ativo)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <PainelDialogo />
          <Button disabled={!configurado || testando} onClick={() => iniciar(async () => setTeste(await testarSuperset()))}>
            {testando && <Loader2 className="animate-spin" />}
            Testar conexão
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
