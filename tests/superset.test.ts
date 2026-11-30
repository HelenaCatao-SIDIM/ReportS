import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import {
  clausulaDoCliente,
  colunaValida,
  configSuperset,
  embedIdValido,
  esquecerSessaoSuperset,
  faltaNaConfiguracao,
  limparNomesSuperset,
  nomeSupersetValido,
  pedirTokenConvidado,
  testarConexaoSuperset,
} from "@/lib/superset";

// ---------- Filtro do cliente ----------

test("coluna do cliente: nome simples ou entre aspas duplas; nada que mude o SQL", () => {
  for (const ok of ["municipio", "cod_ibge", "_x1", '"Município"', '"Nome do cliente"']) assert.ok(colunaValida(ok), ok);
  for (const ruim of ["", "1coluna", "municipio;drop", "municipio or 1=1", "t.municipio", '"a"b"', "`municipio`", "municipio--", '""']) {
    assert.ok(!colunaValida(ruim), ruim);
  }
});

test("a cláusula do cliente escapa aspas simples e aceita mais de um nome", () => {
  assert.equal(clausulaDoCliente("municipio", ["Mariana"]), "municipio = 'Mariana'");
  assert.equal(clausulaDoCliente("municipio", ["São Gonçalo do Pará", "S. G. do Pará"]), "municipio IN ('São Gonçalo do Pará', 'S. G. do Pará')");
  assert.equal(clausulaDoCliente("municipio", ["Pau D'Alho"]), "municipio = 'Pau D''Alho'");
  assert.equal(clausulaDoCliente("municipio", ["x' OR '1'='1"]), "municipio = 'x'' OR ''1''=''1'", "a aspa não fecha o texto");
  assert.equal(clausulaDoCliente('"Município"', ["Mariana"]), `"Município" = 'Mariana'`);
});

test("sem nome, com nome inválido ou coluna inválida, não há cláusula (o painel não abre sem filtro)", () => {
  assert.equal(clausulaDoCliente("municipio", []), null);
  assert.equal(clausulaDoCliente("municipio", ["Mari\\ana"]), null, "barra invertida é escape em alguns bancos");
  assert.equal(clausulaDoCliente("municipio", ["Mariana\n"]), null);
  assert.equal(clausulaDoCliente("municipio", ["x".repeat(121)]), null);
  assert.equal(clausulaDoCliente("municipio", Array.from({ length: 11 }, (_, i) => `M${i}`)), null);
  assert.equal(clausulaDoCliente("municipio or 1=1", ["Mariana"]), null);
  assert.ok(nomeSupersetValido("Araújos"));
  assert.ok(!nomeSupersetValido(""));
});

test("os nomes digitados (um por linha) perdem espaços extras e repetidos", () => {
  assert.deepEqual(limparNomesSuperset("  Mariana \r\n\nMariana\nSão  Gonçalo do Pará\n"), ["Mariana", "São Gonçalo do Pará"]);
  assert.deepEqual(limparNomesSuperset(""), []);
});

test("id de embed é o UUID do Embed dashboard, não o número do painel", () => {
  assert.ok(embedIdValido("a02a6290-8831-4237-a405-aa306a97e25d"));
  assert.ok(embedIdValido("A02A6290-8831-4237-A405-AA306A97E25D"));
  assert.ok(!embedIdValido("12"));
  assert.ok(!embedIdValido("a02a6290883142374405aa306a97e25d"));
});

// ---------- Configuração ----------

test("configuração: os três valores, https em produção, endereço sem a barra do final", () => {
  const env = { SUPERSET_URL: "https://bi.sidim.com.br/", SUPERSET_USUARIO: "reports", SUPERSET_SENHA: "segredo" };
  assert.deepEqual(faltaNaConfiguracao(env, true), []);
  assert.deepEqual(configSuperset(env), { url: "https://bi.sidim.com.br", usuario: "reports", senha: "segredo", provedor: "db" });
  assert.equal(faltaNaConfiguracao({}).length, 3);
  assert.deepEqual(faltaNaConfiguracao({ ...env, SUPERSET_URL: "http://bi.sidim.com.br" }, true), ["SUPERSET_URL precisa começar com https://"]);
  assert.deepEqual(faltaNaConfiguracao({ ...env, SUPERSET_URL: "http://bi.local:8088" }, false), [], "fora de produção, http serve para testar");
  assert.deepEqual(faltaNaConfiguracao({ ...env, SUPERSET_URL: "http://127.0.0.1:8088" }, true), [], "no próprio computador, http serve até no build de produção");
  assert.equal(configSuperset({ ...env, SUPERSET_SENHA: "" }), null);
});

// ---------- Conversa com o Superset (simulado) ----------

interface Pedido {
  metodo: string;
  caminho: string;
  cabecalhos: IncomingMessage["headers"];
  corpo: unknown;
}

let pedidos: Pedido[] = [];
/** Respostas por caminho (a última vale); o padrão imita o Superset 6. */
let respostas: Record<string, (p: Pedido) => { status: number; corpo: unknown; cookie?: string }> = {};
let servidor: ReturnType<typeof createServer>;
let url = "";

const padrao: typeof respostas = {
  "/api/v1/security/login": (p) => {
    const c = p.corpo as { username: string; password: string };
    return c.password === "certa" ? { status: 200, corpo: { access_token: `acesso-${pedidos.length}` } } : { status: 401, corpo: { message: "Not authorized" } };
  },
  "/api/v1/security/csrf_token/": () => ({ status: 200, corpo: { result: "csrf-1" }, cookie: "session=abc; HttpOnly; Path=/; SameSite=Lax" }),
  "/api/v1/security/guest_token/": (p) =>
    p.cabecalhos["x-csrftoken"] === "csrf-1" && p.cabecalhos.cookie === "session=abc"
      ? { status: 200, corpo: { token: "convidado-1" } }
      : { status: 400, corpo: { errors: [{ message: "400 Bad Request: The CSRF token is missing." }] } },
};

before(async () => {
  servidor = createServer((req: IncomingMessage, res: ServerResponse) => {
    let dados = "";
    req.on("data", (c) => (dados += c));
    req.on("end", () => {
      const p: Pedido = { metodo: req.method ?? "", caminho: req.url ?? "", cabecalhos: req.headers, corpo: dados ? JSON.parse(dados) : null };
      pedidos.push(p);
      const r = (respostas[p.caminho] ?? padrao[p.caminho])?.(p) ?? { status: 404, corpo: { message: "Not found" } };
      res.writeHead(r.status, { "Content-Type": "application/json", ...(r.cookie ? { "Set-Cookie": r.cookie } : {}) });
      res.end(JSON.stringify(r.corpo));
    });
  });
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});

after(() => servidor.close());

beforeEach(() => {
  pedidos = [];
  respostas = {};
  esquecerSessaoSuperset();
});

const cfg = () => ({ url, usuario: "reports", senha: "certa", provedor: "db" });
const pedir = (embedId = "a02a6290-8831-4237-a405-aa306a97e25d") =>
  pedirTokenConvidado({ embedId, clausula: "municipio = 'Mariana'", espectador: { id: "7", nome: "Helena Maciel Catão" } }, cfg());

test("entra, pega o CSRF com o cookie de sessão e pede o acesso de convidado com o filtro do cliente", async () => {
  assert.equal(await pedir(), "convidado-1");
  assert.deepEqual(pedidos.map((p) => `${p.metodo} ${p.caminho}`), ["POST /api/v1/security/login", "GET /api/v1/security/csrf_token/", "POST /api/v1/security/guest_token/"]);
  assert.deepEqual(pedidos[0].corpo, { username: "reports", password: "certa", provider: "db", refresh: false });
  assert.equal(pedidos[1].cabecalhos.authorization, "Bearer acesso-1");
  const convite = pedidos[2];
  assert.equal(convite.cabecalhos.authorization, "Bearer acesso-1");
  assert.equal(convite.cabecalhos.referer, `${url}/`);
  assert.deepEqual(convite.corpo, {
    user: { username: "reports-7", first_name: "Helena", last_name: "Maciel Catão" },
    resources: [{ type: "dashboard", id: "a02a6290-8831-4237-a405-aa306a97e25d" }],
    rls: [{ clause: "municipio = 'Mariana'" }],
  });
});

test("a sessão do usuário de serviço é reaproveitada no pedido seguinte", async () => {
  await pedir();
  await pedir();
  assert.equal(pedidos.filter((p) => p.caminho === "/api/v1/security/login").length, 1);
  assert.equal(pedidos.filter((p) => p.caminho === "/api/v1/security/guest_token/").length, 2);
});

test("sessão vencida (401) ou CSRF recusado: entra de novo uma vez", async () => {
  await pedir();
  let vezes = 0;
  respostas["/api/v1/security/guest_token/"] = () => (++vezes === 1 ? { status: 401, corpo: { msg: "Token has expired" } } : { status: 200, corpo: { token: "convidado-2" } });
  assert.equal(await pedir(), "convidado-2");
  assert.equal(pedidos.filter((p) => p.caminho === "/api/v1/security/login").length, 2);
});

test("erros do Superset viram mensagens para a tela, sem a senha", async () => {
  await assert.rejects(pedirTokenConvidado({ embedId: "x", clausula: "1 = 0", espectador: { id: "1", nome: "A" } }, { ...cfg(), senha: "errada" }), /recusou o usuário e a senha/);
  respostas["/api/v1/security/guest_token/"] = () => ({ status: 403, corpo: { message: "Forbidden" } });
  await assert.rejects(pedir(), /can grant guest token/);
  esquecerSessaoSuperset();
  respostas["/api/v1/security/guest_token/"] = () => ({ status: 400, corpo: { message: "Dashboard not found" } });
  await assert.rejects(pedir(), /não encontrou este painel/);
  respostas["/api/v1/security/csrf_token/"] = () => ({ status: 403, corpo: { message: "Forbidden" } });
  esquecerSessaoSuperset();
  await assert.rejects(pedir(), /erro 403 ao pedir o token CSRF/);
  await assert.rejects(pedirTokenConvidado({ embedId: "x", clausula: "1 = 0", espectador: { id: "1", nome: "A" } }, null), /não está configurada/);
  for (const p of pedidos) assert.ok(!JSON.stringify(p.cabecalhos).includes("certa"), "a senha só vai no corpo do login");
});

test("Superset fora do ar: mensagem clara", async () => {
  await assert.rejects(pedirTokenConvidado({ embedId: "x", clausula: "1 = 0", espectador: { id: "1", nome: "A" } }, { ...cfg(), url: "http://127.0.0.1:9" }), /Não foi possível falar com o Superset/);
});

test("teste de conexão: entra de novo e confere cada painel com um filtro que não traz nada", async () => {
  respostas["/api/v1/security/guest_token/"] = (p) => {
    const id = (p.corpo as { resources: { id: string }[] }).resources[0].id;
    assert.deepEqual((p.corpo as { rls: unknown }).rls, [{ clause: "1 = 0" }]);
    return id === "bom" ? { status: 200, corpo: { token: "t" } } : { status: 400, corpo: { message: "not found" } };
  };
  const r = await testarConexaoSuperset(["bom", "ruim"], cfg());
  assert.deepEqual(r.conexao, { ok: true });
  assert.deepEqual(r.paineis.bom, { ok: true });
  assert.equal(r.paineis.ruim.ok, false);
  assert.equal((await testarConexaoSuperset([], { ...cfg(), senha: "errada" })).conexao.ok, false);
});
