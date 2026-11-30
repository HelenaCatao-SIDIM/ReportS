import { Suspense } from "react";
import Link from "next/link";
import { BarChart3, TriangleAlert } from "lucide-react";
import { exigirAdministracao } from "@/lib/dal";
import { PERMISSOES } from "@/lib/permissoes";
import { listarClientes } from "@/lib/repo/clientes";
import { listarPaineis, nomesSupersetPorCliente } from "@/lib/repo/paineis";
import { faltaNaConfiguracao, supersetUrl } from "@/lib/superset";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/shell/placeholder";
import { selectClass } from "@/components/form/campo";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PainelEmbutido } from "./painel-embutido";

const TITULO = "Painéis";
const DESCRICAO = "Painéis do Superset ao vivo, sempre filtrados pelo cliente escolhido.";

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

  const [paineis, clientes, nomes] = await Promise.all([listarPaineis({ ativos: true }), listarClientes(), nomesSupersetPorCliente()]);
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

  const ordenados = [...clientes].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const cliente = ordenados.find((c) => c.id === str(sp.cliente));
  const painel = paineis.find((p) => p.id === str(sp.painel)) ?? paineis[0];
  const nomesDoCliente = cliente ? nomes.get(cliente.id) ?? [] : [];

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
                {nomes.has(c.id) ? "" : " (sem nome no Superset)"}
                {c.ativo ? "" : " (inativo)"}
              </option>
            ))}
          </select>
        </label>
        <input type="hidden" name="painel" value={painel.id} />
        <Button type="submit" variant="outline" className="h-9">
          Abrir
        </Button>
      </form>

      {!cliente ? (
        <div className="flex max-w-3xl items-center gap-3 rounded-xl border border-dashed bg-muted/30 p-6 text-sm text-muted-foreground">
          <BarChart3 className="size-5 shrink-0" />
          Escolha um cliente para abrir os painéis dele: {paineis.map((p) => p.nome).join(", ")}.
        </div>
      ) : (
        <>
          <nav className="flex flex-wrap gap-2" aria-label="Painéis">
            {paineis.map((p) => (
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

          {!nomesDoCliente.length ? (
            <Aviso>
              Ainda não sabemos como {cliente.nome} aparece nos dados do Superset, então os painéis não abrem para ele (nunca abrem sem o
              filtro do cliente).{" "}
              {podeEditarCliente ? (
                <>
                  Informe em{" "}
                  <Link href={`/admin/clientes/${cliente.id}/editar`} className="font-medium underline">
                    Clientes → Editar → Nomes no Superset
                  </Link>
                  .
                </>
              ) : (
                "Peça a quem cadastra clientes para informar os nomes no Superset."
              )}
            </Aviso>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                Filtro do cliente: {painel.colunaCliente} = {nomesDoCliente.join(" ou ")}
              </p>
              <PainelEmbutido
                key={`${painel.id}-${cliente.id}`}
                painelId={painel.id}
                clienteId={cliente.id}
                embedId={painel.embedId}
                supersetUrl={url}
                titulo={`${painel.nome} — ${cliente.nome}`}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
