"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { mensagemDeErroDaCamera, PEDIDO_CAMERA, usarCameraNaPagina } from "@/lib/camera";
import { Button } from "@/components/ui/button";

/** Chamar só no navegador (num toque do usuário): diz se este aparelho tira a foto dentro da página. */
export const temCameraNaPagina = () => usarCameraNaPagina(navigator.userAgent, !!navigator.mediaDevices?.getUserMedia);

/**
 * Câmera em tela cheia, dentro da página. Monte só enquanto estiver aberta: ao desmontar, a câmera é desligada.
 * É um `<dialog>` modal, então o "voltar" do Android fecha a câmera em vez de sair da tela.
 * `onUsarCameraDoAparelho` é o plano B (permissão negada, câmera que não abre) e é chamado dentro do toque do usuário.
 */
export function CameraNaPagina({
  onFoto,
  onFechar,
  onUsarCameraDoAparelho,
}: {
  onFoto: (foto: File) => void;
  onFechar: () => void;
  onUsarCameraDoAparelho: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [pronta, setPronta] = useState(false);
  const [capturando, setCapturando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    const d = dialogo.current;
    d?.showModal();
    return () => d?.close();
  }, []);

  useEffect(() => {
    let encerrada = false;
    let fluxo: MediaStream | null = null;
    const desligar = () => fluxo?.getTracks().forEach((t) => t.stop());

    navigator.mediaDevices
      .getUserMedia(PEDIDO_CAMERA)
      .then(async (s) => {
        fluxo = s;
        if (encerrada || !video.current) return desligar();
        video.current.srcObject = s;
        await video.current.play();
      })
      .catch((e) => {
        desligar();
        if (!encerrada) setErro(mensagemDeErroDaCamera(e));
      });

    return () => {
      encerrada = true;
      desligar();
    };
  }, []);

  // Saiu do navegador com a câmera ligada (ligação, outro app): fecha, para não voltar com a imagem travada.
  useEffect(() => {
    if (!pronta) return;
    const aoEsconder = () => {
      if (document.hidden) onFechar();
    };
    document.addEventListener("visibilitychange", aoEsconder);
    return () => document.removeEventListener("visibilitychange", aoEsconder);
  }, [pronta, onFechar]);

  function capturar() {
    const v = video.current;
    if (!v?.videoWidth || capturando) return;
    setCapturando(true);
    const falhou = () => {
      setCapturando(false);
      setErro("Não foi possível tirar a foto. Use a câmera do celular.");
    };
    const tela = document.createElement("canvas");
    tela.width = v.videoWidth;
    tela.height = v.videoHeight;
    const ctx = tela.getContext("2d");
    if (!ctx) return falhou();
    ctx.drawImage(v, 0, 0);
    tela.toBlob((b) => (b ? onFoto(new File([b], "foto.jpg", { type: "image/jpeg" })) : falhou()), "image/jpeg", 0.92);
  }

  function usarCameraDoAparelho() {
    // O diálogo modal deixa o resto da página inerte: fecha antes de abrir o seletor de arquivo.
    dialogo.current?.close();
    onUsarCameraDoAparelho();
  }

  return (
    <dialog
      ref={dialogo}
      aria-label="Câmera"
      onCancel={(e) => {
        e.preventDefault();
        onFechar();
      }}
      // Fechamento que não passou pelo `cancel` (o navegador pode fechar direto no segundo "voltar").
      onClose={(e) => {
        if (!e.currentTarget.open) onFechar();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none flex-col border-0 bg-black p-0 text-white backdrop:bg-black open:flex"
    >
      <div className="relative min-h-0 flex-1">
        <video ref={video} autoPlay playsInline muted onPlaying={() => setPronta(true)} className="absolute inset-0 size-full object-contain" />
        {(erro || !pronta) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black px-6 text-center text-sm">
            {erro ? (
              <p role="alert">{erro}</p>
            ) : (
              <>
                <Loader2 className="size-7 animate-spin" />
                <p role="status">Abrindo a câmera…</p>
              </>
            )}
          </div>
        )}
      </div>
      <div className="grid grid-cols-3 items-center gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button type="button" variant="ghost" className="h-11 justify-self-start text-white hover:bg-white/10 hover:text-white" onClick={onFechar}>
          Cancelar
        </Button>
        <button
          type="button"
          onClick={capturar}
          disabled={!pronta || capturando || !!erro}
          aria-label="Capturar foto"
          className="size-18 justify-self-center rounded-full border-4 border-white bg-white/90 bg-clip-content p-1 transition-transform active:scale-95 disabled:opacity-40"
        >
          {capturando && <Loader2 className="mx-auto size-7 animate-spin text-black" />}
        </button>
        <Button
          type="button"
          variant="ghost"
          className="h-auto min-h-11 justify-self-end text-right leading-tight whitespace-normal text-white hover:bg-white/10 hover:text-white"
          onClick={usarCameraDoAparelho}
        >
          Câmera do celular
        </Button>
      </div>
    </dialog>
  );
}
