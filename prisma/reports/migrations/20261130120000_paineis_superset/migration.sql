-- Painéis do Superset embutidos na Administração e os nomes de cada cliente no Superset. Só cria (DDL puro).
-- CreateTable
CREATE TABLE "paineis_superset" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "embed_id" TEXT NOT NULL,
    "coluna_cliente" TEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "paineis_superset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clientes_superset" (
    "cliente_id" BIGINT NOT NULL,
    "nomes" JSONB NOT NULL DEFAULT '[]',
    "atualizado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clientes_superset_pkey" PRIMARY KEY ("cliente_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "paineis_superset_nome_key" ON "paineis_superset"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "paineis_superset_embed_id_key" ON "paineis_superset"("embed_id");

