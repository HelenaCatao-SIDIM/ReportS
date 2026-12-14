"use client";

import { useId, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { normalizar } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export interface OpcaoBusca {
  id: string;
  nome: string;
}

/**
 * Escolha de uma opção de uma lista **já carregada**, com busca por texto (digita e filtra). Serve bem no celular, onde o
 * `<select>` nativo abre o seletor do sistema e não deixa digitar — aí, com muitas opções, só rolando a lista inteira.
 * Controlado: `valor` é o id escolhido (""=nenhum) e `onEscolher` avisa a troca. Envia o id no campo oculto `name`.
 */
export function CampoBusca({
  id,
  name,
  opcoes,
  valor,
  onEscolher,
  desabilitado,
  invalido,
  placeholder = "Digite para buscar",
  placeholderDesabilitado,
  textoVazio = "Nada encontrado.",
}: {
  id: string;
  name: string;
  opcoes: OpcaoBusca[];
  valor: string;
  onEscolher: (id: string) => void;
  desabilitado?: boolean;
  invalido?: boolean;
  placeholder?: string;
  /** Texto do campo quando está desabilitado (ex.: "Escolha o cliente primeiro"). */
  placeholderDesabilitado?: string;
  textoVazio?: string;
}) {
  const [termo, setTermo] = useState("");
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(0);
  const listaId = useId();
  const caixa = useRef<HTMLDivElement>(null);

  const escolhida = opcoes.find((o) => o.id === valor) ?? null;

  // Filtra na lista em memória, sem diferenciar acento nem caixa; teto para não desenhar listas enormes.
  const filtradas = useMemo(() => {
    const n = normalizar(termo.trim());
    const base = n ? opcoes.filter((o) => normalizar(o.nome).includes(n)) : opcoes;
    return base.slice(0, 50);
  }, [termo, opcoes]);

  function escolher(o: OpcaoBusca) {
    onEscolher(o.id);
    setTermo("");
    setAberto(false);
  }

  // Já escolhido (e não editando): mostra o nome com um X para trocar.
  if (escolhida && !aberto) {
    return (
      <div
        className={cn(
          "flex h-11 items-center justify-between gap-2 rounded-lg border border-input bg-transparent px-3 text-base",
          invalido && "border-destructive",
          desabilitado && "opacity-50",
        )}
      >
        <input type="hidden" name={name} value={escolhida.id} />
        <span className="truncate">{escolhida.nome}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Trocar"
          disabled={desabilitado}
          onClick={() => {
            onEscolher("");
            setTermo("");
            setAberto(true);
          }}
        >
          <X />
        </Button>
      </div>
    );
  }

  return (
    <div
      className="relative"
      ref={caixa}
      onBlur={(e) => {
        if (!caixa.current?.contains(e.relatedTarget as Node | null)) setAberto(false);
      }}
    >
      <input type="hidden" name={name} value={valor} />
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        id={id}
        role="combobox"
        aria-expanded={aberto}
        aria-controls={listaId}
        aria-invalid={invalido}
        autoComplete="off"
        disabled={desabilitado}
        placeholder={desabilitado ? (placeholderDesabilitado ?? placeholder) : placeholder}
        value={termo}
        onFocus={() => setAberto(true)}
        onChange={(e) => {
          setTermo(e.target.value);
          setAberto(true);
          setAtivo(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setAberto(true);
            setAtivo((a) => Math.min(a + 1, filtradas.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setAtivo((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (filtradas[ativo]) escolher(filtradas[ativo]);
          } else if (e.key === "Escape") {
            setAberto(false);
          }
        }}
        className="h-11 pl-9 text-base"
      />
      {aberto && !desabilitado && (
        <ul
          id={listaId}
          role="listbox"
          className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border bg-popover p-1 text-base shadow-md"
        >
          {filtradas.length === 0 ? (
            <li className="px-2 py-2 text-muted-foreground">{textoVazio}</li>
          ) : (
            filtradas.map((o, i) => (
              <li
                key={o.id}
                role="option"
                aria-selected={i === ativo}
                // mousedown antes do blur do input: mantém o foco e escolhe sem fechar antes da hora.
                onMouseDown={(ev) => {
                  ev.preventDefault();
                  escolher(o);
                }}
                onMouseEnter={() => setAtivo(i)}
                className={cn("cursor-pointer rounded-md px-2 py-2", (i === ativo || o.id === valor) && "bg-muted")}
              >
                {o.nome}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
