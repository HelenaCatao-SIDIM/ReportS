import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import {
  configEvolution, corpoDocumento, corpoTexto, destinoWhatsapp, enviarDocumento, enviarTexto, estadoDaInstancia, faltaNaConfiguracaoEvolution,
  formatarDestino, listarGrupos, type ConfigEvolution,
} from "@/lib/evolution";

// ---------- Números e grupos ----------

test("destino: celular ou fixo com DDD ganha o 55; com o 55 fica; grupo passa; o resto é recusado", () => {
  assert.equal(destinoWhatsapp("(31) 99999-8888"), "5531999998888");
  assert.equal(destinoWhatsapp("3133334444"), "553133334444");
  assert.equal(destinoWhatsapp("+55 31 99999-8888"), "5531999998888");
  assert.equal(destinoWhatsapp("120363012345678901@g.us"), "120363012345678901@g.us");
  assert.equal(destinoWhatsapp("553199998888-1600000000@g.us"), "553199998888-1600000000@g.us", "grupo no formato antigo");
  assert.equal(destinoWhatsapp("99999-8888"), null, "sem DDD");
  assert.equal(destinoWhatsapp("1203@g.us"), null);
  assert.equal(destinoWhatsapp(""), null);
});

test("destino para mostrar: celular, fixo e grupo", () => {
  assert.equal(formatarDestino("5531999998888"), "(31) 99999-8888");
  assert.equal(formatarDestino("553133334444"), "(31) 3333-4444");
  assert.equal(formatarDestino("120363012345678901@g.us"), "grupo");
});

// ---------- Configuração ----------

test("configuração: endereço, instância e chave; versão 2 por padrão; https em produção", () => {
  const env = { EVOLUTION_URL: "https://zap.sidim.com.br/", EVOLUTION_INSTANCIA: "SIDIM Relatórios", EVOLUTION_CHAVE: "chave" };
  assert.deepEqual(faltaNaConfiguracaoEvolution(env, true), []);
  assert.deepEqual(configEvolution(env), { url: "https://zap.sidim.com.br", instancia: "SIDIM Relatórios", chave: "chave", versao: 2 });
  assert.equal(configEvolution({ ...env, EVOLUTION_VERSAO: "1" })?.versao, 1);
  assert.equal(faltaNaConfiguracaoEvolution({}).length, 3);
  assert.deepEqual(faltaNaConfiguracaoEvolution({ ...env, EVOLUTION_URL: "http://zap.sidim.com.br" }, true), ["EVOLUTION_URL precisa começar com https://"]);
  assert.deepEqual(faltaNaConfiguracaoEvolution({ ...env, EVOLUTION_VERSAO: "3" }), ["EVOLUTION_VERSAO precisa ser 1 ou 2"]);
  assert.equal(configEvolution({ ...env, EVOLUTION_CHAVE: " " }), null);
});

test("corpo das mensagens muda entre a versão 1 e a 2", () => {
  assert.deepEqual(corpoTexto(2, "5531", "oi"), { number: "5531", text: "oi" });
  assert.deepEqual(corpoTexto(1, "5531", "oi"), { number: "5531", options: { delay: 0 }, textMessage: { text: "oi" } });
  const doc = { nome: "r.pdf", base64: "JVBE", legenda: "" };
  assert.deepEqual(corpoDocumento(2, "5531", doc), { number: "5531", mediatype: "document", mimetype: "application/pdf", fileName: "r.pdf", caption: "", media: "JVBE" });
  assert.deepEqual(corpoDocumento(1, "5531", doc), { number: "5531", options: { delay: 0 }, mediaMessage: { mediatype: "document", fileName: "r.pdf", caption: "", media: "JVBE" } });
});

// ---------- Conversa com a Evolution (simulada) ----------

interface Pedido {
  metodo: string;
  caminho: string;
  chave: string | undefined;
  corpo: unknown;
}

let pedidos: Pedido[] = [];
let respostas: Record<string, () => { status: number; corpo: unknown }> = {};
let servidor: ReturnType<typeof createServer>;
let url = "";

before(async () => {
  servidor = createServer((req: IncomingMessage, res: ServerResponse) => {
    let dados = "";
    req.on("data", (c) => (dados += c));
    req.on("end", () => {
      const p: Pedido = { metodo: req.method ?? "", caminho: decodeURIComponent(req.url ?? ""), chave: req.headers.apikey as string | undefined, corpo: dados ? JSON.parse(dados) : null };
      pedidos.push(p);
      const r = respostas[p.caminho.split("?")[0]]?.() ?? { status: 201, corpo: { key: { id: `msg-${pedidos.length}` }, status: "PENDING" } };
      res.writeHead(r.status, { "Content-Type": "application/json" });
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
});

const cfg = (versao: 1 | 2 = 2): ConfigEvolution => ({ url, instancia: "SIDIM Relatórios", chave: "chave-certa", versao });

test("texto: POST na instância, com a apikey no cabeçalho; devolve o id da mensagem", async () => {
  assert.equal(await enviarTexto(cfg(), "5531999998888", "Olá"), "msg-1");
  assert.deepEqual(pedidos, [{ metodo: "POST", caminho: "/message/sendText/SIDIM Relatórios", chave: "chave-certa", corpo: { number: "5531999998888", text: "Olá" } }]);
});

test("documento: o PDF vai em base64 no sendMedia", async () => {
  await enviarDocumento(cfg(), "5531999998888", { nome: "Relatório.pdf", dados: Buffer.from("%PDF-1.4"), legenda: "" });
  assert.equal(pedidos[0].caminho, "/message/sendMedia/SIDIM Relatórios");
  assert.equal((pedidos[0].corpo as { media: string }).media, Buffer.from("%PDF-1.4").toString("base64"));
  assert.equal((pedidos[0].corpo as { fileName: string }).fileName, "Relatório.pdf");
});

test("erros da Evolution viram mensagens claras, sem a chave", async () => {
  respostas["/message/sendText/SIDIM Relatórios"] = () => ({ status: 401, corpo: { status: 401, error: "Unauthorized" } });
  await assert.rejects(enviarTexto(cfg(), "5531999998888", "x"), /recusou a chave/);
  respostas["/message/sendText/SIDIM Relatórios"] = () => ({ status: 400, corpo: { status: 400, response: { message: [{ exists: false, jid: "5531999998888@s.whatsapp.net" }] } } });
  await assert.rejects(enviarTexto(cfg(), "5531999998888", "x"), /não tem WhatsApp/);
  respostas["/message/sendText/SIDIM Relatórios"] = () => ({ status: 404, corpo: { message: "instance not found" } });
  await assert.rejects(enviarTexto(cfg(), "5531999998888", "x"), (e: Error) => /Instância não encontrada/.test(e.message) && !e.message.includes("chave-certa"));
  await assert.rejects(enviarTexto({ ...cfg(), url: "http://127.0.0.1:1" }, "5531", "x"), /Não foi possível falar com a Evolution API/);
});

test("grupos: só os ids de grupo, em ordem de nome; situação da instância", async () => {
  respostas["/group/fetchAllGroups/SIDIM Relatórios"] = () => ({
    status: 200,
    corpo: [
      { id: "120363000000000002@g.us", subject: "Financeiro" },
      { id: "120363000000000001@g.us", subject: "Administrativo SIDIM" },
      { id: "5531999998888@s.whatsapp.net", subject: "não é grupo" },
    ],
  });
  assert.deepEqual(await listarGrupos(cfg()), [
    { id: "120363000000000001@g.us", nome: "Administrativo SIDIM" },
    { id: "120363000000000002@g.us", nome: "Financeiro" },
  ]);
  assert.equal(pedidos[0].caminho, "/group/fetchAllGroups/SIDIM Relatórios?getParticipants=false");
  respostas["/instance/connectionState/SIDIM Relatórios"] = () => ({ status: 200, corpo: { instance: { instanceName: "SIDIM Relatórios", state: "open" } } });
  assert.equal(await estadoDaInstancia(cfg()), "open");
});
