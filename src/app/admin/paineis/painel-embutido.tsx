"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";

interface Props {
  painelId: string;
  clienteId: string;
  embedId: string;
  /** Endereço do Superset (o navegador abre o painel numa janela desse endereço). */
  supersetUrl: string;
  titulo: string;
}

/** Pede ao servidor do ReportS o acesso de convidado (o painel do cliente é escolhido lá, pelo cadastro). Lança Error com a mensagem para a tela. */
async function pedirToken(painelId: string, clienteId: string): Promise<string> {
  let r: Response;
  try {
    r = await fetch("/admin/paineis/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ painelId, clienteId }),
      cache: "no-store",
    });
  } catch {
    throw new Error("Sem conexão com o ReportS. Confira a internet e tente de novo.");
  }
  const dados = (await r.json().catch(() => null)) as { token?: unknown; erro?: unknown } | null;
  if (r.ok && typeof dados?.token === "string") return dados.token;
  throw new Error(typeof dados?.erro === "string" ? dados.erro : `Erro ${r.status} ao pedir o acesso ao painel.`);
}

/**
 * Painel do Superset ao vivo, numa janela (iframe) do Superset criada pelo SDK oficial. O SDK pede um acesso novo antes de o
 * anterior vencer. O componente é montado de novo (key) quando muda o painel ou o cliente.
 */
export function PainelEmbutido({ painelId, clienteId, embedId, supersetUrl, titulo }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [situacao, setSituacao] = useState<{ tipo: "carregando" } | { tipo: "pronto" } | { tipo: "erro"; texto: string }>({ tipo: "carregando" });

  useEffect(() => {
    const alvo = ref.current;
    if (!alvo) return;
    let cancelado = false;
    let desmontar: (() => void) | undefined;

    (async () => {
      try {
        // O primeiro acesso é pedido antes de abrir a janela: se o servidor recusar, a tela mostra o motivo em vez de um quadro vazio.
        let primeiro: string | null = await pedirToken(painelId, clienteId);
        if (cancelado) return;
        const { embedDashboard } = await import("@superset-ui/embedded-sdk");
        if (cancelado) return;
        const painel = await embedDashboard({
          id: embedId,
          supersetDomain: supersetUrl,
          mountPoint: alvo,
          fetchGuestToken: async () => {
            if (primeiro) {
              const t = primeiro;
              primeiro = null;
              return t;
            }
            try {
              return await pedirToken(painelId, clienteId);
            } catch (e) {
              if (!cancelado) setSituacao({ tipo: "erro", texto: e instanceof Error ? e.message : String(e) });
              throw e;
            }
          },
          dashboardUiConfig: { hideTitle: true, filters: { expanded: true } },
          iframeTitle: titulo,
        });
        if (cancelado) {
          painel.unmount();
          return;
        }
        desmontar = () => painel.unmount();
        setSituacao({ tipo: "pronto" });
      } catch (e) {
        if (!cancelado) setSituacao({ tipo: "erro", texto: e instanceof Error ? e.message : "Não foi possível abrir o painel." });
      }
    })();

    return () => {
      cancelado = true;
      desmontar?.();
      alvo.replaceChildren();
    };
  }, [painelId, clienteId, embedId, supersetUrl, titulo]);

  return (
    <div className="space-y-3">
      {situacao.tipo === "erro" && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertDescription>{situacao.texto}</AlertDescription>
        </Alert>
      )}
      <div className="relative h-[calc(100svh-15rem)] min-h-[560px] overflow-hidden rounded-xl border bg-background">
        {situacao.tipo === "carregando" && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Abrindo o painel no Superset…
          </div>
        )}
        <div ref={ref} className="size-full [&_iframe]:size-full [&_iframe]:border-0" />
      </div>
    </div>
  );
}
