import type { ResumoSuporte, StatusRelatorio } from "@/lib/types";

/**
 * Regra de emissão do relatório, compartilhada entre servidor e navegador (não acessa banco).
 *
 * O relatório sai com ou sem visitas: cliente que passou o mês sem visita recebe os chamados de suporte (e o cronograma). Sem
 * visitas, só não dá para emitir se os chamados não puderam ser consultados, porque o relatório sairia sem nada.
 */
export type PodeEmitir = { ok: true } | { ok: false; motivo: string };

export function conteudoParaEmitir(visitas: number, suporte: Pick<ResumoSuporte, "situacao" | "totalAbertosEFechados"> | null | undefined): PodeEmitir {
  if (visitas > 0 || suporte?.situacao === "ok") return { ok: true };
  switch (suporte?.situacao) {
    case "nao_configurado":
      return { ok: false, motivo: "O período não tem visitas e a conexão com o n8n ainda não foi configurada (Administração → Configurações), então não há chamados para mostrar." };
    case "sem_vinculo":
      return { ok: false, motivo: "O período não tem visitas e o cliente está sem nome no cadastro para buscar os chamados de suporte." };
    default:
      return { ok: false, motivo: "O período não tem visitas e não foi possível consultar os chamados de suporte agora. Tente de novo em instantes." };
  }
}

/**
 * O relatório pode ser atualizado (visitas e chamados) e ganhar uma versão nova (v2, v3…) enquanto não foi aprovado.
 * Depois da aprovação ele fica travado, junto com as visitas.
 */
export const podeAtualizarRelatorio = (status: StatusRelatorio) => status !== "aprovado";

/** Enviar por e-mail: só uma versão já emitida e ainda não decidida (reenviar vale para a que já foi enviada). */
export const podeEnviarRelatorio = (status: StatusRelatorio) => status === "emitido" || status === "enviado";


/** Período e situação de um relatório do contrato, para decidir de qual relatório é cada visita. */
export interface PeriodoDoRelatorio {
  id: string;
  /** AAAA-MM-DD (horário de Brasília), inclusive. */
  de: string;
  ate: string;
  status: StatusRelatorio;
}

/**
 * A visita pode entrar no relatório `r`? Cada visita fica em um relatório só; os períodos podem se cruzar e os relatórios de um
 * contrato podem ser criados em qualquer ordem, então a visita pertence, de preferência, ao relatório cujo período cobre o dia dela:
 *  - Dentro do período de `r`: entra se está livre, se já é de `r` ou se estava "emprestada" a outro relatório que ainda não foi
 *    aprovado e cujo período não cobre o dia dela (era sobra de período anterior dele). Se o outro relatório também cobre o dia, ela
 *    fica onde já está (quem quiser movê-la exclui o outro relatório); relatório aprovado nunca perde visita.
 *  - Antes do período de `r` (sobra de período anterior): só entra se está livre (ou já é de `r`) e nenhum outro relatório do
 *    contrato cobre o dia dela, para o relatório de dezembro não levar as visitas de setembro quando existe um relatório de setembro.
 *  - Depois do fim de `r`: nunca.
 * `dia` é o dia da entrada da visita (AAAA-MM-DD, horário de Brasília) e `relatorioId` o relatório em que ela está agora, se algum.
 */
export function visitaCabeNoRelatorio(visita: { dia: string; relatorioId: string | null }, r: PeriodoDoRelatorio, todos: PeriodoDoRelatorio[]): boolean {
  if (visita.dia > r.ate) return false;
  const cobre = (p: PeriodoDoRelatorio) => p.de <= visita.dia && visita.dia <= p.ate;
  const outros = todos.filter((p) => p.id !== r.id);
  const livreOuDeste = visita.relatorioId === null || visita.relatorioId === r.id;
  if (visita.dia < r.de) return livreOuDeste && !outros.some(cobre);
  if (livreOuDeste) return true;
  const dono = outros.find((p) => p.id === visita.relatorioId);
  return !!dono && dono.status !== "aprovado" && !cobre(dono);
}
