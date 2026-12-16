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

/**
 * Botão "Excluir relatório": apaga de vez o relatório e todas as versões (vale até para o aprovado), com janela que
 * pede a palavra EXCLUIR. As visitas não são apagadas — só soltam deste relatório e voltam a poder ser alteradas.
 */
export function ExcluirRelatorio({ id, resumo, emitido }: { id: string; resumo: string; emitido: boolean }) {
  const [aberta, setAberta] = useState(false);
  const [state, onSubmit, pending] = useAcao<ExclusaoRelatorioState>(excluirRelatorioAcao.bind(null, id), {});

  return (
    <>
      <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setAberta(true)}>
        <Trash2 />
        Excluir relatório
      </Button>
      <Dialog open={aberta} onOpenChange={(o) => !o && setAberta(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir relatório</DialogTitle>
            <DialogDescription>
              Apaga de vez este relatório{emitido ? ", com todas as versões emitidas" : ""} e o histórico. Não dá para desfazer. As
              visitas não são apagadas: soltam deste relatório e voltam a poder ser corrigidas ou excluídas.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} noValidate className="grid gap-4">
            {state.erro && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>{state.erro}</AlertDescription>
              </Alert>
            )}
            <p className="rounded-lg bg-muted/60 p-3 text-sm">{resumo}</p>
            <Campo id="xr-confirmar" label="Para confirmar, digite EXCLUIR">
              <Input id="xr-confirmar" name="confirmar" autoComplete="off" placeholder="EXCLUIR" className="h-9" />
            </Campo>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAberta(false)}>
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
