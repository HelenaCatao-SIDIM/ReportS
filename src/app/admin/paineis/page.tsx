import { Suspense } from "react";
import Link from "next/link";
import { BarChart3, TriangleAlert } from "lucide-react";
import { exigirAdministracao } from "@/lib/dal";
import { PERMISSOES } from "@/lib/permissoes";
import { listarClientes } from "@/lib/repo/clientes";
import { listarPaineis, listarPaineisDeClientes } from "@/lib/repo/paineis";
import { faltaNaConfiguracao, supersetUrl } from "@/lib/superset";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/shell/placeholder";
import { selectClass } from "@/components/form/campo";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PainelEmbutido } from "./painel-embutido";

const TITULO = "Painéis";
const DESCRICAO = "Os painéis do Superset de cada cliente, ao vivo.";

export default function PaineisPage({ searchParams }: PageProps<"/admin/paineis">) {
  return (
    <>
      <PageHeader titulo={TITULO} descricao={DESCRICAO} />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <Conteudo searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function Aviso({ children }: { children: React.ReactNode }) {
  return (
    <Alert className="max-w-3xl border-amber-300 bg-amber-50 text-amber-900">
      <TriangleAlert />
      <AlertDescription className="text-amber-900">{children}</AlertDescription>
    </Alert>
  );
}

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

async function Conteudo({ searchParams }: Pick<PageProps<"/admin/paineis">, "searchParams">) {
  const [usuario, sp] = await Promise.all([exigirAdministracao(PERMISSOES.paineisVer), searchParams]);
  const podeConfigurar = usuario.permissoes.includes(PERMISSOES.relatoriosGerenciar);
  const podeEditarCliente = usuario.permissoes.includes(PERMISSOES.clientesCadastrar);

  const falta = faltaNaConfiguracao();
  const url = supersetUrl();
  if (falta.length || !url) {
    return (
      <Aviso>
        A conexão com o Superset ainda não foi configurada no servidor do ReportS. Falta: {falta.join("; ")}. O passo a passo está no
        guia do Superset (<code>docs/superset.md</code>).
      </Aviso>
    );
  }

  const [paineis, clientes, deClientes] = await Promise.all([listarPaineis({ ativos: true }), listarClientes(), listarPaineisDeClientes({ ativos: true })]);
  if (!paineis.length) {
    return (
      <Aviso>
        Nenhum painel cadastrado ainda.{" "}
        {podeConfigurar ? (
          <>
            Cadastre em{" "}
            <Link href="/admin/configuracoes" className="font-medium underline">
              Configurações → Painéis do Superset
            </Link>
            .
          </>
        ) : (
          "Peça a quem gerencia os relatórios para cadastrá-los em Configurações."
        )}
      </Aviso>
    );
  }

  // Cliente → tipo de painel → id de embed do painel daquele cliente.
  const embeds = new Map<string, Map<string, string>>();
  for (const p of deClientes) {
    if (!embeds.has(p.clienteId)) embeds.set(p.clienteId, new Map());
    embeds.get(p.clienteId)!.set(p.painelId, p.embedId);
  }
  const ordenados = [...clientes].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const cliente = ordenados.find((c) => c.id === str(sp.cliente));
  const doCliente = cliente ? paineis.filter((p) => embeds.get(cliente.id)?.has(p.id)) : [];
  const painel = doCliente.find((p) => p.id === str(sp.painel)) ?? doCliente[0];
  const embedId = cliente && painel ? embeds.get(cliente.id)?.get(painel.id) : undefined;

  return (
    <div className="space-y-4">
      <form className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-muted-foreground">
          Cliente
          <select name="cliente" defaultValue={cliente?.id ?? ""} className={cn(selectClass, "block w-80 max-w-full bg-background")}>
            <option value="" disabled>
              Escolha o cliente…
            </option>
            {ordenados.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
                {embeds.has(c.id) ? "" : " (sem painéis)"}
                {c.ativo ? "" : " (inativo)"}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="outline" className="h-9">
          Abrir
        </Button>
      </form>

      {!cliente ? (
        <div className="flex max-w-3xl items-center gap-3 rounded-xl border border-dashed bg-muted/30 p-6 text-sm text-muted-foreground">
          <BarChart3 className="size-5 shrink-0" />
          Escolha um cliente para abrir os painéis dele: {paineis.map((p) => p.nome).join(", ")}.
        </div>
      ) : !painel || !embedId ? (
        <Aviso>
          Nenhum painel do Superset cadastrado para {cliente.nome}.{" "}
          {podeEditarCliente ? (
            <>
              Informe os ids em{" "}
              <Link href={`/admin/clientes/${cliente.id}/editar`} className="font-medium underline">
                Clientes → Editar → Painéis do Superset
              </Link>
              .
            </>
          ) : (
            "Peça a quem cadastra clientes para informar os ids dos painéis dele."
          )}
        </Aviso>
      ) : (
        <>
          <nav className="flex flex-wrap gap-2" aria-label="Painéis">
            {doCliente.map((p) => (
              <Button
                key={p.id}
                size="sm"
                variant={p.id === painel.id ? "default" : "outline"}
                nativeButton={false}
                render={<Link href={`/admin/paineis?cliente=${cliente.id}&painel=${p.id}`} aria-current={p.id === painel.id ? "page" : undefined} />}
              >
                {p.nome}
              </Button>
            ))}
          </nav>
          <PainelEmbutido
            key={`${painel.id}-${cliente.id}`}
            painelId={painel.id}
            clienteId={cliente.id}
            embedId={embedId}
            supersetUrl={url}
            titulo={`${painel.nome} — ${cliente.nome}`}
          />
        </>
      )}
    </div>
  );
}
