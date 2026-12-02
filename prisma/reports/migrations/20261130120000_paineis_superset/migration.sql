-- Tipos de painel do Superset embutidos na Administração e o painel de cada cliente (id de embed). Só cria (DDL puro).
-- CreateTable
CREATE TABLE "paineis_superset" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paineis_superset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paineis_clientes" (
    "painel_id" TEXT NOT NULL,
    "cliente_id" BIGINT NOT NULL,
    "embed_id" TEXT NOT NULL,
    "atualizado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paineis_clientes_pkey" PRIMARY KEY ("painel_id","cliente_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "paineis_superset_nome_key" ON "paineis_superset"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "paineis_clientes_embed_id_key" ON "paineis_clientes"("embed_id");

-- CreateIndex
CREATE INDEX "paineis_clientes_cliente_id_idx" ON "paineis_clientes"("cliente_id");

-- AddForeignKey
ALTER TABLE "paineis_clientes" ADD CONSTRAINT "paineis_clientes_painel_id_fkey" FOREIGN KEY ("painel_id") REFERENCES "paineis_superset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

