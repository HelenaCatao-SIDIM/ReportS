/**
 * Câmera aberta dentro da própria página (regras usadas só no navegador).
 *
 * No Android, o app de câmera fica na frente do navegador e o sistema pode fechar o Chrome para liberar memória; a foto se
 * perde ("Devido à insuficiência de memória, não foi possível concluir a operação anterior", 01/12/2026). Com a câmera
 * dentro da página o navegador continua na frente. Fora do Android segue o seletor de arquivo do aparelho.
 */

export function usarCameraNaPagina(agente: string, temCamera: boolean): boolean {
  return temCamera && /Android/i.test(agente);
}

/** Pedido ao navegador: câmera traseira quando houver, em resolução suficiente para a foto final (lado maior ≤ 1600 px). */
export const PEDIDO_CAMERA: MediaStreamConstraints = {
  audio: false,
  video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
};

export function mensagemDeErroDaCamera(erro: unknown): string {
  const nome = typeof erro === "object" && erro && "name" in erro ? String(erro.name) : "";
  if (nome === "NotAllowedError" || nome === "SecurityError") {
    return "A câmera não foi liberada para o ReportS. Libere a câmera nas permissões do site, no navegador, ou use a câmera do celular.";
  }
  if (nome === "NotFoundError" || nome === "OverconstrainedError") return "Nenhuma câmera foi encontrada. Use a câmera do celular.";
  if (nome === "NotReadableError" || nome === "AbortError") {
    return "A câmera está ocupada por outro aplicativo. Feche-o e tente de novo, ou use a câmera do celular.";
  }
  return "Não foi possível abrir a câmera aqui. Use a câmera do celular.";
}
