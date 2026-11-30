import { Suspense } from "react";
import { lerUrlN8n } from "@/lib/repo/configuracoes";
import { listarPaineis } from "@/lib/repo/paineis";
import { faltaNaConfiguracao, supersetUrl } from "@/lib/superset";
import { PageHeader } from "@/components/shell/placeholder";
import { ConexaoN8nForm } from "./conexao-n8n-form";
import { PaineisSuperset } from "./paineis-superset";

const TITULO = "Configurações";
const DESCRICAO = "Conexões do ReportS com outros sistemas da SIDIM.";

export default function ConfiguracoesPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader titulo={TITULO} descricao={DESCRICAO} />
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
        </>
      }
    >
      <Conteudo />
    </Suspense>
  );
}

async function Conteudo() {
  const [url, paineis] = await Promise.all([lerUrlN8n(), listarPaineis()]);
  return (
    <>
      <PageHeader titulo={TITULO} descricao={DESCRICAO} />
      <div className="space-y-6">
        <ConexaoN8nForm url={url ?? ""} />
        <PaineisSuperset falta={faltaNaConfiguracao()} url={supersetUrl()} paineis={paineis} />
      </div>
    </>
  );
}
