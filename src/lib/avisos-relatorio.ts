import "server-only";
import { enviarEmail, type Anexo } from "@/lib/email";
import { enviarWhatsapp } from "@/lib/whatsapp";
import { formatarDataHora } from "@/lib/datas";
import { lerAvisosWhatsapp, lerCopiaInterna } from "@/lib/repo/configuracoes";

/*
 * Avisos à equipe da SIDIM sobre um relatório: quando ele é enviado ao cliente e quando o cliente aprova ou pede ajuste.
 *  - Cópia interna por e-mail (Administração → Configurações): um e-mail próprio para cada endereço, com o PDF e o botão para o
 *    relatório na Administração. Nunca vai em cópia (CC) do e-mail do cliente: esse leva o link pessoal de aprovação, que
 *    deixaria quem está em cópia aprovar no lugar do cliente.
 *  - Aviso no WhatsApp para os números e grupos configurados.
 * Falha num aviso nunca desfaz o envio nem a decisão: cada mensagem fica registrada com a situação.
 */

const esc = (t: string) => t.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
const urlBase = () => process.env.APP_URL ?? "http://localhost:3000";

export interface ResumoRelatorio {
  relatorioId: string;
  cliente: string;
  sistema: string;
  /** "01/11/2026 a 30/11/2026" */
  periodo: string;
  versao: number;
}

const linkAdmin = (r: ResumoRelatorio) => `${urlBase()}/admin/relatorios/${r.relatorioId}`;
const titulo = (r: ResumoRelatorio) => `${r.cliente} (${r.sistema}) — ${r.periodo}`;

async function copiaPorEmail(r: ResumoRelatorio, assunto: string, html: string, anexos: Anexo[]) {
  for (const email of await lerCopiaInterna()) {
    await enviarEmail({
      para: { nome: "Cópia interna", email },
      assunto,
      html: `<p style="font-size:12px;color:#64748b">Cópia interna do ReportS (sem o link de aprovação do cliente).</p>${html}`,
      anexos,
      botao: { texto: "Abrir no ReportS", url: linkAdmin(r) },
      relatorioId: r.relatorioId,
    });
  }
}

async function avisoNoWhatsapp(r: ResumoRelatorio, texto: string) {
  for (const d of await lerAvisosWhatsapp()) {
    await enviarWhatsapp({ tipo: "interno", para: { nome: d.nome, numero: d.numero }, texto, documento: null, relatorioId: r.relatorioId });
  }
}

/** Avisa a equipe de que o relatório foi enviado ao cliente (por e-mail e, para quem tem telefone, pelo WhatsApp). */
export async function avisarEnvio(
  r: ResumoRelatorio,
  d: { emails: { nome: string; email: string }[]; whatsapp: { nome: string; numero: string }[]; anexo: Anexo | null },
) {
  try {
    const lista = [
      ...d.emails.map((p) => `<li>${esc(p.nome)} — ${esc(p.email)} (e-mail)</li>`),
      ...d.whatsapp.map((p) => `<li>${esc(p.nome)} — ${esc(p.numero)} (WhatsApp)</li>`),
    ].join("");
    await copiaPorEmail(
      r,
      `Relatório enviado: ${titulo(r)} (v${r.versao})`,
      `<p>O relatório de <b>${esc(r.cliente)}</b>, sistema <b>${esc(r.sistema)}</b>, período de <b>${r.periodo}</b> (v${r.versao}), foi enviado para aprovação a:</p><ul>${lista}</ul>${d.anexo ? "<p>O PDF segue em anexo.</p>" : ""}`,
      d.anexo ? [d.anexo] : [],
    );
    const nomes = [...new Set([...d.emails, ...d.whatsapp].map((p) => p.nome))].join(", ");
    await avisoNoWhatsapp(r, `📨 *Relatório enviado ao cliente*\n${r.cliente} · ${r.sistema}\nPeríodo: ${r.periodo} (v${r.versao})\nPara: ${nomes}\n${linkAdmin(r)}`);
  } catch (e) {
    console.error("[avisos] envio:", e instanceof Error ? e.message : e);
  }
}

/** Avisa a equipe da decisão do cliente: aprovado (o financeiro pode faturar) ou ajuste pedido (com o motivo). */
export async function avisarDecisao(r: ResumoRelatorio, d: { tipo: "aprovado" | "ajuste"; aprovadorNome: string; motivo: string | null; em: string }) {
  try {
    const quando = formatarDataHora(d.em);
    if (d.tipo === "aprovado") {
      await copiaPorEmail(
        r,
        `Relatório aprovado: ${titulo(r)} (v${r.versao})`,
        `<p>O relatório de <b>${esc(r.cliente)}</b>, sistema <b>${esc(r.sistema)}</b>, período de <b>${r.periodo}</b> (v${r.versao}), foi <b>aprovado</b> por ${esc(d.aprovadorNome)} em ${quando}.</p>`,
        [],
      );
      await avisoNoWhatsapp(r, `✅ *Relatório aprovado*\n${r.cliente} · ${r.sistema}\nPeríodo: ${r.periodo} (v${r.versao})\nAprovado por ${d.aprovadorNome} em ${quando}\n${linkAdmin(r)}`);
    } else {
      await copiaPorEmail(
        r,
        `Ajuste pedido no relatório: ${titulo(r)} (v${r.versao})`,
        `<p>${esc(d.aprovadorNome)} pediu um <b>ajuste</b> no relatório de <b>${esc(r.cliente)}</b>, sistema <b>${esc(r.sistema)}</b>, período de <b>${r.periodo}</b> (v${r.versao}), em ${quando}:</p><p><i>“${esc(d.motivo ?? "")}”</i></p>`,
        [],
      );
      await avisoNoWhatsapp(r, `✏️ *Ajuste pedido no relatório*\n${r.cliente} · ${r.sistema}\nPeríodo: ${r.periodo} (v${r.versao})\nPor ${d.aprovadorNome} em ${quando}:\n“${d.motivo ?? ""}”\n${linkAdmin(r)}`);
    }
  } catch (e) {
    console.error("[avisos] decisão:", e instanceof Error ? e.message : e);
  }
}
