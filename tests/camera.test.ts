import { test } from "node:test";
import assert from "node:assert/strict";
import { mensagemDeErroDaCamera, usarCameraNaPagina } from "../src/lib/camera";

const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";

test("a câmera dentro da página é usada só no Android com suporte a câmera", () => {
  assert.equal(usarCameraNaPagina(ANDROID, true), true);
  assert.equal(usarCameraNaPagina(ANDROID, false), false);
  assert.equal(usarCameraNaPagina(IPHONE, true), false);
  assert.equal(usarCameraNaPagina(WINDOWS, true), false);
});

test("todo erro da câmera indica o plano B (a câmera do celular)", () => {
  for (const nome of ["NotAllowedError", "SecurityError", "NotFoundError", "OverconstrainedError", "NotReadableError", "AbortError", "OutroErro"]) {
    assert.match(mensagemDeErroDaCamera({ name: nome }), /câmera do celular/);
  }
  assert.match(mensagemDeErroDaCamera({ name: "NotAllowedError" }), /não foi liberada/);
  assert.match(mensagemDeErroDaCamera({ name: "NotReadableError" }), /ocupada/);
  assert.match(mensagemDeErroDaCamera(undefined), /Não foi possível abrir/);
});
