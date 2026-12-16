import assert from "node:assert/strict";
import { test } from "node:test";
import { conteudoParaEmitir, podeAtualizarRelatorio, podeEnviarRelatorio, visitaCabeNoRelatorio, type PeriodoDoRelatorio } from "@/lib/regras-relatorio";

const suporte = (situacao: "ok" | "sem_vinculo" | "indisponivel" | "nao_configurado", total: number) => ({ situacao, totalAbertosEFechados: total });

test("com visitas, sempre pode emitir (com ou sem chamados)", () => {
  assert.deepEqual(conteudoParaEmitir(1, suporte("ok", 0)), { ok: true });
  assert.deepEqual(conteudoParaEmitir(3, suporte("indisponivel", 0)), { ok: true });
  assert.deepEqual(conteudoParaEmitir(2, suporte("nao_configurado", 0)), { ok: true });
  assert.deepEqual(conteudoParaEmitir(1, null), { ok: true });
});

test("sem visitas, emite com chamados e também sem chamados no período (consulta feita)", () => {
  assert.deepEqual(conteudoParaEmitir(0, suporte("ok", 4)), { ok: true });
  assert.deepEqual(conteudoParaEmitir(0, suporte("ok", 0)), { ok: true });
});

test("sem visitas, só não emite se os chamados não puderam ser consultados", () => {
  for (const [s, trecho] of [
    [suporte("indisponivel", 0), /não foi possível consultar/],
    [suporte("sem_vinculo", 0), /sem nome no cadastro/],
    [suporte("nao_configurado", 0), /Configurações/],
    [null, /não foi possível consultar/],
  ] as const) {
    const r = conteudoParaEmitir(0, s);
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.motivo, trecho);
  }
});

test("atualizar e emitir versão nova vale até a aprovação; enviar só uma versão já emitida", () => {
  for (const s of ["rascunho", "emitido", "enviado", "ajuste_solicitado"] as const) assert.equal(podeAtualizarRelatorio(s), true, s);
  assert.equal(podeAtualizarRelatorio("aprovado"), false);
  assert.equal(podeEnviarRelatorio("emitido"), true);
  assert.equal(podeEnviarRelatorio("enviado"), true, "reenviar");
  for (const s of ["rascunho", "ajuste_solicitado", "aprovado"] as const) assert.equal(podeEnviarRelatorio(s), false, s);
});

const rel = (id: string, de: string, ate: string, status: PeriodoDoRelatorio["status"] = "rascunho"): PeriodoDoRelatorio => ({ id, de, ate, status });

test("visita: todo relatório cujo período cobre o dia dela a leva, mesmo que ela já esteja em outro", () => {
  const grande = rel("grande", "2026-09-01", "2026-12-31");
  const out = rel("out", "2026-10-01", "2026-10-31");
  const naGrande = { dia: "2026-10-05", relatorioIds: ["grande"] };
  assert.equal(visitaCabeNoRelatorio(naGrande, out, [grande, out]), true, "o de outubro leva a visita de outubro");
  assert.equal(visitaCabeNoRelatorio(naGrande, grande, [grande, out]), true, "o maior continua com ela");
  assert.equal(visitaCabeNoRelatorio({ dia: "2026-10-05", relatorioIds: ["grande"] }, out, [rel("grande", "2026-09-01", "2026-12-31", "aprovado"), out]), true, "mesmo com o maior aprovado");
  assert.equal(visitaCabeNoRelatorio({ dia: "2026-10-31", relatorioIds: [] }, out, [out]), true, "o último dia entra");
  assert.equal(visitaCabeNoRelatorio({ dia: "2026-11-01", relatorioIds: [] }, out, [out]), false, "depois do fim do período não entra");
});

test("visita: sobra de período anterior não repete o que já foi relatado", () => {
  const dez = rel("dez", "2026-12-01", "2026-12-31");
  const set = rel("set", "2026-09-01", "2026-09-30");
  assert.equal(visitaCabeNoRelatorio({ dia: "2026-09-10", relatorioIds: [] }, dez, [dez]), true, "sem relatório de setembro, dezembro leva a sobra");
  assert.equal(visitaCabeNoRelatorio({ dia: "2026-09-10", relatorioIds: ["set"] }, dez, [dez, set]), false, "já está no de setembro");
  assert.equal(visitaCabeNoRelatorio({ dia: "2026-09-10", relatorioIds: [] }, dez, [dez, set]), false, "o de setembro ainda pode levá-la");
  assert.equal(visitaCabeNoRelatorio({ dia: "2026-09-10", relatorioIds: ["dez"] }, dez, [dez]), true, "a sobra que já é dele fica");
  assert.equal(visitaCabeNoRelatorio({ dia: "2026-09-10", relatorioIds: ["dez", "set"] }, dez, [dez, set]), false, "sai de dezembro quando setembro a levou");
  assert.equal(visitaCabeNoRelatorio({ dia: "2026-09-10", relatorioIds: [] }, dez, [dez, rel("set", "2026-09-01", "2026-09-30", "aprovado")]), true, "setembro aprovado não a recebe mais: vai como sobra");
});
