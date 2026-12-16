"use client";

import { useActionState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { salvarEmails, type EmailsState } from "./mensagens-actions";
import { Campo } from "@/components/form/campo";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/** Cópia interna dos e-mails e o endereço que recebe as respostas dos clientes. */
export function EmailsConfig({ copias, responderPara }: { copias: string[]; responderPara: string | null }) {
  const [state, action, pending] = useActionState<EmailsState, FormData>(salvarEmails, {});
  const e = state.erros ?? {};
  const v = state.valores ?? { copias: copias.join("\n"), responderPara: responderPara ?? "" };

  return (
    <form action={action} noValidate className="max-w-2xl">
      <Card>
        <CardHeader>
          <CardTitle>E-mails do ReportS</CardTitle>
          <CardDescription>Quem da SIDIM acompanha os relatórios por e-mail e para onde vão as respostas dos clientes.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4" key={JSON.stringify(state.valores ?? null)}>
          <Campo
            id="copias"
            label="Cópia interna"
            erro={e.copias}
            dica="Um e-mail por linha (administrativo, financeiro, gestor). Cada um recebe um e-mail próprio, com o PDF, quando o relatório é enviado e quando o cliente aprova ou pede ajuste. Não vai em cópia do e-mail do cliente, que leva o link pessoal de aprovação."
          >
            <Textarea id="copias" name="copias" rows={3} defaultValue={v.copias} placeholder={"administrativo@sidimsistemas.com.br\nfinanceiro@sidimsistemas.com.br"} aria-invalid={!!e.copias} />
          </Campo>
          <Campo
            id="responderPara"
            label="Respostas dos clientes vão para"
            erro={e.responderPara}
            dica="Quando o cliente clicar em “Responder” num e-mail do ReportS, a resposta vai para este endereço. Em branco, vai para o remetente."
          >
            <Input id="responderPara" name="responderPara" type="email" defaultValue={v.responderPara} placeholder="administrativo@sidimsistemas.com.br" aria-invalid={!!e.responderPara} />
          </Campo>
          {state.salvo && (
            <Alert className="border-emerald-200 bg-emerald-50 text-emerald-800">
              <CheckCircle2 />
              <AlertDescription className="text-emerald-800">Salvo.</AlertDescription>
            </Alert>
          )}
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Salvar
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
