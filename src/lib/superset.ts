import "server-only";

/*
 * Painéis do Superset embutidos na Administração (evidências, consultas…). O Superset fica em outro servidor:
 *  - o navegador abre o painel numa janela (iframe) do endereço do Superset (SUPERSET_URL);
 *  - o servidor do ReportS entra no Superset com um usuário de serviço (SUPERSET_USUARIO e SUPERSET_SENHA, só no .env.local)
 *    e pede um "acesso de convidado" (guest token) para o painel do cliente.
 * Cada cliente tem o próprio painel no Superset (o banco de cada cliente é separado), então não há filtro: o servidor escolhe o
 * painel do cliente a partir do cadastro. O navegador recebe só o acesso de convidado, que vence em minutos e só abre aquele painel.
 * Passo a passo do lado do Superset: docs/superset.md.
 */

export interface ConfigSuperset {
  /** Endereço do Superset, sem a barra do final (o mesmo que o navegador abre). */
  url: string;
  usuario: string;
  senha: string;
  /** Como o Superset confere a senha: "db" (usuário do próprio Superset, o padrão) ou "ldap". */
  provedor: string;
}

/**
 * O navegador bloqueia uma janela http:// dentro de uma página https://: em produção, só https:// (http:// só no próprio
 * computador, para testar o build de produção com um Superset local).
 */
export function urlSupersetPermitida(url: string, producao: boolean = process.env.NODE_ENV === "production"): boolean {
  try {
    const u = new URL(url);
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && (!producao || ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname));
  } catch {
    return false;
  }
}

/** O que falta no .env.local para os painéis funcionarem (vazio = configurado). Nunca mostra valores. */
export function faltaNaConfiguracao(env: Record<string, string | undefined> = process.env, producao?: boolean): string[] {
  const falta: string[] = [];
  const url = env.SUPERSET_URL?.trim();
  if (!url) falta.push("SUPERSET_URL (endereço do Superset)");
  else if (!urlSupersetPermitida(url, producao)) falta.push("SUPERSET_URL precisa começar com https://");
  if (!env.SUPERSET_USUARIO?.trim()) falta.push("SUPERSET_USUARIO (usuário de serviço do ReportS no Superset)");
  if (!env.SUPERSET_SENHA) falta.push("SUPERSET_SENHA (senha desse usuário)");
  return falta;
}

/** Configuração lida do .env.local, ou null se falta algo (ver `faltaNaConfiguracao`). */
export function configSuperset(env: Record<string, string | undefined> = process.env): ConfigSuperset | null {
  if (faltaNaConfiguracao(env).length) return null;
  return {
    url: env.SUPERSET_URL!.trim().replace(/\/+$/, ""),
    usuario: env.SUPERSET_USUARIO!.trim(),
    senha: env.SUPERSET_SENHA!,
    provedor: env.SUPERSET_PROVEDOR?.trim() || "db",
  };
}

/** Só o endereço, que o navegador precisa para abrir a janela do painel (não é segredo). */
export const supersetUrl = () => configSuperset()?.url ?? null;

/** Id do "Embed dashboard" do Superset: um UUID (ex.: a02a6290-8831-4237-a405-aa306a97e25d), não o número do painel. */
export const embedIdValido = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

// ---------- Conversa com o Superset ----------

/** Erro com mensagem que pode ir para a tela (sem segredo). */
export class ErroSuperset extends Error {}

const TIMEOUT_MS = 10_000;
/** O acesso do usuário de serviço vale 15 minutos no Superset (padrão); renova antes. */
const SESSAO_MS = 10 * 60 * 1000;

interface SessaoSuperset {
  url: string;
  usuario: string;
  accessToken: string;
  csrf: string;
  /** Cookie de sessão que o Superset devolve junto com o token CSRF (o CSRF só vale com ele). */
  cookie: string;
  vence: number;
}

const g = globalThis as unknown as { __sessaoSuperset?: SessaoSuperset | null };

/** Esquece a sessão guardada (ex.: depois de mudar o usuário de serviço). */
export function esquecerSessaoSuperset() {
  g.__sessaoSuperset = null;
}

async function chamar(cfg: ConfigSuperset, caminho: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(cfg.url + caminho, { ...init, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ErroSuperset("Não foi possível falar com o Superset (fora do ar, endereço errado ou demorou demais).");
  }
}

/** "nome=valor" de cada Set-Cookie, juntos no formato do cabeçalho Cookie. */
function cookiesDe(headers: Headers): string {
  return headers
    .getSetCookie()
    .map((c) => c.split(";")[0].trim())
    .filter(Boolean)
    .join("; ");
}

async function json(r: Response): Promise<Record<string, unknown> | null> {
  const v = await r.json().catch(() => null);
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Entra com o usuário de serviço e pega o token CSRF (o Superset exige os dois para gerar o acesso de convidado). */
async function abrirSessao(cfg: ConfigSuperset): Promise<SessaoSuperset> {
  const login = await chamar(cfg, "/api/v1/security/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ username: cfg.usuario, password: cfg.senha, provider: cfg.provedor, refresh: false }),
  });
  if (login.status === 401) throw new ErroSuperset("O Superset recusou o usuário e a senha do ReportS (SUPERSET_USUARIO e SUPERSET_SENHA).");
  if (login.status === 404) throw new ErroSuperset("Endereço do Superset não encontrado: confira o SUPERSET_URL (sem /login, sem /superset/welcome).");
  if (!login.ok) throw new ErroSuperset(`O Superset respondeu com erro ${login.status} ao entrar com o usuário do ReportS.`);
  const accessToken = (await json(login))?.access_token;
  if (typeof accessToken !== "string" || !accessToken) throw new ErroSuperset("O Superset respondeu ao login num formato inesperado. O SUPERSET_URL aponta mesmo para o Superset?");

  const r = await chamar(cfg, "/api/v1/security/csrf_token/", { headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" } });
  if (!r.ok) throw new ErroSuperset(`O Superset respondeu com erro ${r.status} ao pedir o token CSRF.`);
  const csrf = (await json(r))?.result;
  if (typeof csrf !== "string" || !csrf) throw new ErroSuperset("O Superset não devolveu o token CSRF.");
  return { url: cfg.url, usuario: cfg.usuario, accessToken, csrf, cookie: cookiesDe(r.headers), vence: Date.now() + SESSAO_MS };
}

async function sessao(cfg: ConfigSuperset, nova: boolean): Promise<SessaoSuperset> {
  const s = g.__sessaoSuperset;
  if (!nova && s && s.url === cfg.url && s.usuario === cfg.usuario && s.vence > Date.now()) return s;
  g.__sessaoSuperset = await abrirSessao(cfg);
  return g.__sessaoSuperset;
}

/** Quem está vendo o painel, como aparece nos logs do Superset. */
export interface Espectador {
  id: string;
  nome: string;
}

/**
 * Pede ao Superset um acesso de convidado para um painel embutido (`embedId`, o id do "Embed dashboard"): ele abre só esse painel.
 * `clausula` é um filtro (RLS) aplicado a todas as consultas do painel; o teste de conexão usa `1 = 0` para não trazer dado.
 * Lança ErroSuperset com uma mensagem para a tela.
 */
export async function pedirTokenConvidado(p: { embedId: string; clausula?: string; espectador: Espectador }, cfg = configSuperset()): Promise<string> {
  if (!cfg) throw new ErroSuperset("A conexão com o Superset não está configurada no servidor do ReportS.");
  const [primeiro, ...resto] = p.espectador.nome.trim().split(/\s+/);
  const corpo = JSON.stringify({
    user: { username: `reports-${p.espectador.id}`, first_name: primeiro || "ReportS", last_name: resto.join(" ") || "-" },
    resources: [{ type: "dashboard", id: p.embedId }],
    rls: p.clausula ? [{ clause: p.clausula }] : [],
  });

  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    const s = await sessao(cfg, tentativa === 2);
    const r = await chamar(cfg, "/api/v1/security/guest_token/", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${s.accessToken}`,
        "X-CSRFToken": s.csrf,
        // Com https, o Superset confere se o pedido "vem" dele mesmo (proteção CSRF).
        Referer: `${cfg.url}/`,
        ...(s.cookie ? { Cookie: s.cookie } : {}),
      },
      body: corpo,
    });
    const dados = await json(r);
    if (r.ok && typeof dados?.token === "string" && dados.token) return dados.token;
    // Sessão vencida ou CSRF trocado (o Superset reiniciou): entra de novo uma vez.
    if ((r.status === 401 || (r.status === 400 && /csrf/i.test(JSON.stringify(dados ?? "")))) && tentativa === 1) continue;
    if (r.status === 401) throw new ErroSuperset("O Superset recusou o acesso do usuário do ReportS.");
    if (r.status === 403) throw new ErroSuperset("O usuário do ReportS no Superset não tem a permissão “can grant guest token on SecurityRestApi”.");
    if (r.status === 400 || r.status === 404 || r.status === 422) {
      throw new ErroSuperset("O Superset não encontrou este painel para embutir. Confira o id de embed no cadastro do cliente e se o “Embed dashboard” está ligado no Superset.");
    }
    if (r.ok) throw new ErroSuperset("O Superset respondeu num formato inesperado ao gerar o acesso ao painel.");
    throw new ErroSuperset(`O Superset respondeu com erro ${r.status} ao gerar o acesso ao painel.`);
  }
  throw new ErroSuperset("O Superset recusou o acesso do usuário do ReportS.");
}

export type ResultadoTesteSuperset = { ok: true } | { ok: false; erro: string };

/** Entra com o usuário de serviço (sessão nova). Com `embedIds`, também confere se cada painel abre (com um filtro que não traz nada). */
export async function testarConexaoSuperset(embedIds: string[] = [], cfg = configSuperset()): Promise<{ conexao: ResultadoTesteSuperset; paineis: Record<string, ResultadoTesteSuperset> }> {
  const paineis: Record<string, ResultadoTesteSuperset> = {};
  if (!cfg) return { conexao: { ok: false, erro: "A conexão com o Superset não está configurada no servidor do ReportS." }, paineis };
  try {
    g.__sessaoSuperset = await abrirSessao(cfg);
  } catch (e) {
    return { conexao: { ok: false, erro: e instanceof ErroSuperset ? e.message : "Falha inesperada ao falar com o Superset." }, paineis };
  }
  // Quatro por vez: com um painel por cliente, a lista pode ser longa.
  const fila = [...embedIds];
  const trabalhar = async () => {
    for (let embedId = fila.shift(); embedId !== undefined; embedId = fila.shift()) {
      try {
        await pedirTokenConvidado({ embedId, clausula: "1 = 0", espectador: { id: "teste", nome: "Teste de conexão" } }, cfg);
        paineis[embedId] = { ok: true };
      } catch (e) {
        paineis[embedId] = { ok: false, erro: e instanceof ErroSuperset ? e.message : "Falha inesperada." };
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, trabalhar));
  return { conexao: { ok: true }, paineis };
}
