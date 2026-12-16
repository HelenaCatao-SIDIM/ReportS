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
      <Campo id="p-nome" label="Nome do painel" erro={e.nome} dica="Como aparece na tela Painéis e no cadastro do cliente (ex.: Evidências, Consultas).">
        <Input id="p-nome" name="nome" defaultValue={v?.nome} className="h-9" aria-invalid={!!e.nome} />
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
            <DialogDescription>Cada cliente tem o próprio painel deste tipo no Superset; o id dele é informado no cadastro do cliente.</DialogDescription>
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
          Painéis do Superset (evidências, consultas…) abertos dentro do ReportS, na tela Painéis. Aqui ficam os tipos de painel; o id do painel de cada
          cliente fica em Clientes → Editar. O endereço, o usuário e a senha do Superset ficam no servidor do ReportS (.env.local); o passo a passo está
          em docs/superset.md.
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
          <Resultado ok={teste.conexao.ok && !teste.problemas?.length}>
            {teste.conexao.texto}
            {teste.paineis && (
              <p className="mt-1">
                {teste.paineis.total === 0
                  ? "Nenhum cliente com painel cadastrado ainda."
                  : teste.paineis.ok === teste.paineis.total
                    ? `Painéis dos clientes: os ${teste.paineis.total} podem ser embutidos.`
                    : `Painéis dos clientes: ${teste.paineis.ok} de ${teste.paineis.total} podem ser embutidos. Com problema:`}
              </p>
            )}
            {teste.problemas && teste.problemas.length > 0 && (
              <ul className="mt-1 list-disc pl-4 text-destructive">
                {teste.problemas.map((p) => (
                  <li key={p}>{p}</li>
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
                <TableHead>Clientes com o painel</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead className="pr-4 text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paineis.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                    Nenhum painel cadastrado.
                  </TableCell>
                </TableRow>
              )}
              {paineis.map((p) => (
                <TableRow key={p.id} className={cn(!p.ativo && "text-muted-foreground")}>
                  <TableCell className="pl-4 font-medium">{p.nome}</TableCell>
                  <TableCell>{p.clientes}</TableCell>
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
