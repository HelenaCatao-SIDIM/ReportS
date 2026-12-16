"use client";

import { AlertCircle, Loader2, Trash2 } from "lucide-react";
import { useState } from "react";
import { excluirRelatorioAcao, type ExclusaoRelatorioState } from "../actions";
import { useAcao } from "@/components/form/use-acao";
import { Campo } from "@/components/form/campo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { StatusRelatorio } from "@/lib/types";

/** O que o cliente e a equipe perdem ao excluir, conforme a situação do relatório. */
function aviso(status: StatusRelatorio, versoes: number): string {
  if (status === "aprovado") return "Este relatório está APROVADO. Excluir apaga também a aprovação, as versões emitidas e os links; as visitas ficam livres. Não dá para desfazer.";
  if (status === "enviado" || status === "ajuste_solicitado") return "Este relatório já foi enviado ao cliente. Excluir apaga as versões emitidas e os links de aprovação (os e-mails já enviados deixam de funcionar); as visitas ficam livres. Não dá para desfazer.";
  if (versoes > 0) return "Apaga as versões emitidas (v1" + (versoes > 1 ? ` a v${versoes}` : "") + ") e libera as visitas para outro relatório. Não dá para desfazer.";
  return "Apaga este rascunho e libera as visitas para outro relatório.";
}

/** Botão "Excluir relatório", em qualquer situação, com janela que pede a palavra EXCLUIR (apaga de vez, sem desfazer). */
export function ExcluirRelatorio({ id, status, versoes, resumo }: { id: string; status: StatusRelatorio; versoes: number; resumo: string }) {
  const [aberta, setAberta] = useState(false);
  const [state, onSubmit, pending] = useAcao<ExclusaoRelatorioState>(excluirRelatorioAcao.bind(null, id), {});

  return (
    <>
      <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setAberta(true)}>
        <Trash2 />
        Excluir relatório
      </Button>
      <Dialog open={aberta} onOpenChange={(o) => !o && !pending && setAberta(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir relatório</DialogTitle>
            <DialogDescription>{aviso(status, versoes)}</DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} noValidate className="grid gap-4">
            {state.erro && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>{state.erro}</AlertDescription>
              </Alert>
            )}
            <p className="rounded-lg bg-muted/60 p-3 text-sm">{resumo}</p>
            <Campo id="x-confirmar-relatorio" label="Para confirmar, digite EXCLUIR">
              <Input id="x-confirmar-relatorio" name="confirmar" autoComplete="off" placeholder="EXCLUIR" className="h-9" />
            </Campo>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending} onClick={() => setAberta(false)}>
                Voltar
              </Button>
              <Button type="submit" variant="destructive" disabled={pending}>
                {pending && <Loader2 className="animate-spin" />}
                Excluir relatório
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
