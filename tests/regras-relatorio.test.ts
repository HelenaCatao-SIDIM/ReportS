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

test("visita: sobra de período anterior só entra se ninguém cobre o dia dela, e nunca depois do fim do período", () => {
  const dez = rel("dez", "2026-12-01", "2026-12-31");
  const livre = { dia: "2026-09-10", relatorioId: null };
  assert.equal(visitaCabeNoRelatorio(livre, dez, [dez]), true, "sem relatório de setembro, dezembro leva a sobra");
  assert.equal(visitaCabeNoRelatorio(livre, dez, [dez, rel("set", "2026-09-01", "2026-09-30")]), false, "com relatório de setembro, ela é de setembro");
  assert.equal(visitaCabeNoRelatorio({ dia: "2027-01-02", relatorioId: null }, dez, [dez]), false, "depois do fim do período não entra");
  assert.equal(visitaCabeNoRelatorio({ dia: "2026-12-31", relatorioId: null }, dez, [dez]), true, "o último dia entra");
});

test("visita: dentro do período, o relatório que a cobre a pede de volta de quem só a tinha como sobra", () => {
  const dez = rel("dez", "2026-12-01", "2026-12-31");
  const set = rel("set", "2026-09-01", "2026-09-30");
  const daSobra = { dia: "2026-09-10", relatorioId: "dez" };
  assert.equal(visitaCabeNoRelatorio(daSobra, set, [dez, set]), true, "setembro pede a visita que estava com dezembro");
  assert.equal(visitaCabeNoRelatorio(daSobra, dez, [dez, set]), false, "dezembro não a mantém quando setembro existe");
  assert.equal(visitaCabeNoRelatorio(daSobra, set, [rel("dez", "2026-12-01", "2026-12-31", "aprovado"), set]), false, "relatório aprovado nunca perde visita");
});

test("visita: períodos que se cruzam não trocam visita de lugar; a que já está num relatório que a cobre fica lá", () => {
  const grande = rel("grande", "2026-09-01", "2026-12-31");
  const set = rel("set", "2026-09-01", "2026-09-30");
  const naGrande = { dia: "2026-09-10", relatorioId: "grande" };
  assert.equal(visitaCabeNoRelatorio(naGrande, set, [grande, set]), false, "setembro não leva a visita do relatório maior, que também a cobre");
  assert.equal(visitaCabeNoRelatorio(naGrande, grande, [grande, set]), true, "o maior mantém a sua");
  assert.equal(visitaCabeNoRelatorio({ dia: "2026-09-10", relatorioId: null }, set, [grande, set]), true, "visita livre entra em qualquer um que a cubra");
});
