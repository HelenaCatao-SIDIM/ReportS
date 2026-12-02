import { getUsuarioAtual } from "@/lib/dal";
import { PERMISSOES, temAlguma } from "@/lib/permissoes";
import { buscarEmbedDoCliente, buscarPainel } from "@/lib/repo/paineis";
import { ErroSuperset, pedirTokenConvidado } from "@/lib/superset";

/*
 * Acesso de convidado do Superset para o painel de um cliente, pedido pela tela Painéis (o SDK do Superset chama de novo antes de
 * vencer). O cliente e o tipo de painel vêm do navegador; o painel do cliente (id de embed) sai daqui, do cadastro, nunca do navegador.
 * POST (e não GET): não é link, nunca é pré-carregado, e a resposta não fica em cache.
 */

const SEM_CACHE = { "Cache-Control": "no-store" };
const erro = (texto: string, status: number) => Response.json({ erro: texto }, { status, headers: SEM_CACHE });

export async function POST(req: Request) {
  const usuario = await getUsuarioAtual();
  if (!usuario) return erro("Sua sessão terminou. Entre de novo.", 401);
  if (!temAlguma(usuario.permissoes, [PERMISSOES.paineisVer])) return erro("Você não tem permissão para ver os painéis.", 403);

  const corpo = (await req.json().catch(() => null)) as { painelId?: unknown; clienteId?: unknown } | null;
  const painelId = typeof corpo?.painelId === "string" ? corpo.painelId : "";
  const clienteId = typeof corpo?.clienteId === "string" ? corpo.clienteId : "";
  if (!painelId || !clienteId) return erro("Pedido incompleto.", 400);

  const [painel, embedId] = await Promise.all([buscarPainel(painelId), buscarEmbedDoCliente(painelId, clienteId)]);
  if (!painel || !painel.ativo) return erro("Painel não encontrado ou inativo.", 404);
  if (!embedId) return erro(`O painel ${painel.nome} deste cliente ainda não foi cadastrado. Informe o id em Clientes → Editar.`, 409);

  try {
    const token = await pedirTokenConvidado({ embedId, espectador: usuario });
    return Response.json({ token }, { headers: SEM_CACHE });
  } catch (e) {
    if (e instanceof ErroSuperset) {
      console.error(`[superset] painel ${painel.id}, cliente ${clienteId}: ${e.message}`);
      return erro(e.message, 502);
    }
    console.error(`[superset] falha inesperada no painel ${painel.id}, cliente ${clienteId}:`, e instanceof Error ? e.message : e);
    return erro("Falha inesperada ao pedir o acesso ao Superset.", 500);
  }
}
