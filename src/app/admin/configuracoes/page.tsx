import { Suspense } from "react";
import { lerAvisosWhatsapp, lerCopiaInterna, lerResponderPara, lerUrlN8n } from "@/lib/repo/configuracoes";
import { faltaNaConfiguracaoEvolution, formatarDestino } from "@/lib/evolution";
import { whatsappRedirecionarPara } from "@/lib/whatsapp";
import { listarPaineis } from "@/lib/repo/paineis";
import { faltaNaConfiguracao, supersetUrl } from "@/lib/superset";
import { PageHeader } from "@/components/shell/placeholder";
import { ConexaoN8nForm } from "./conexao-n8n-form";
import { PaineisSuperset } from "./paineis-superset";
import { EmailsConfig } from "./emails-config";
import { WhatsappConfig } from "./whatsapp-config";

const TITULO = "Configurações";
const DESCRICAO = "Conexões do ReportS com outros sistemas da SIDIM, e-mails e WhatsApp.";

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
  const [url, paineis, copias, responderPara, avisos] = await Promise.all([lerUrlN8n(), listarPaineis(), lerCopiaInterna(), lerResponderPara(), lerAvisosWhatsapp()]);
  const trava = whatsappRedirecionarPara();
  return (
    <>
      <PageHeader titulo={TITULO} descricao={DESCRICAO} />
      <div className="space-y-6">
        <EmailsConfig copias={copias} responderPara={responderPara} />
        <WhatsappConfig falta={faltaNaConfiguracaoEvolution()} trava={trava ? formatarDestino(trava) : null} destinos={avisos} />
        <ConexaoN8nForm url={url ?? ""} />
        <PaineisSuperset falta={faltaNaConfiguracao()} url={supersetUrl()} paineis={paineis} />
      </div>
    </>
  );
}
