import { getUsuarioAtual } from "@/lib/dal";
import { PERMISSOES, temAlguma } from "@/lib/permissoes";
import { buscarPainel, lerNomesSuperset } from "@/lib/repo/paineis";
import { clausulaDoCliente, ErroSuperset, pedirTokenConvidado } from "@/lib/superset";

/*
 * Acesso de convidado do Superset para um painel embutido, pedido pela tela Painéis (o SDK do Superset chama de novo antes de
 * vencer). O cliente e o painel vêm do navegador; o filtro do cliente é montado aqui, a partir do cadastro, nunca do navegador.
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

  const [painel, nomes] = await Promise.all([buscarPainel(painelId), lerNomesSuperset(clienteId)]);
  if (!painel || !painel.ativo) return erro("Painel não encontrado ou inativo.", 404);
  if (!nomes.length) return erro("Este cliente ainda não tem o nome no Superset. Informe em Clientes → Editar.", 409);
  const clausula = clausulaDoCliente(painel.colunaCliente, nomes);
  if (!clausula) return erro("A coluna do cliente no cadastro do painel ou um dos nomes do cliente no Superset não é aceito. Confira os dois cadastros.", 409);

  try {
    const token = await pedirTokenConvidado({ embedId: painel.embedId, clausula, espectador: usuario });
    return Response.json({ token }, { headers: SEM_CACHE });
  } catch (e) {
    if (e instanceof ErroSuperset) {
      console.error(`[superset] painel ${painel.id}: ${e.message}`);
      return erro(e.message, 502);
    }
    console.error(`[superset] falha inesperada no painel ${painel.id}:`, e instanceof Error ? e.message : e);
    return erro("Falha inesperada ao pedir o acesso ao Superset.", 500);
  }
}
