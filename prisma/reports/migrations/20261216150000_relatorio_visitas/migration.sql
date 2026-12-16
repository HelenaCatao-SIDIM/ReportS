-- A mesma visita entra em todo relatório cujo período a cobre: a ligação visita-relatório passa a ser N-N.
-- A coluna antiga visitas.relatorio_id fica parada, com o que havia antes; sai numa migração futura.

-- CreateTable
CREATE TABLE "relatorio_visitas" (
    "relatorio_id" TEXT NOT NULL,
    "visita_id" TEXT NOT NULL,

    CONSTRAINT "relatorio_visitas_pkey" PRIMARY KEY ("relatorio_id","visita_id")
);

-- CreateIndex
CREATE INDEX "relatorio_visitas_visita_id_idx" ON "relatorio_visitas"("visita_id");

-- AddForeignKey
ALTER TABLE "relatorio_visitas" ADD CONSTRAINT "relatorio_visitas_relatorio_id_fkey" FOREIGN KEY ("relatorio_id") REFERENCES "relatorios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relatorio_visitas" ADD CONSTRAINT "relatorio_visitas_visita_id_fkey" FOREIGN KEY ("visita_id") REFERENCES "visitas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Copia as ligações que já existem.
INSERT INTO "relatorio_visitas" ("relatorio_id", "visita_id")
    SELECT "relatorio_id", "id" FROM "visitas" WHERE "relatorio_id" IS NOT NULL;
