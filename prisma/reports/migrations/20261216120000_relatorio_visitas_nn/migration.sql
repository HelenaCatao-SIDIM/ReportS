-- Relatórios e visitas viram N-N: a mesma visita pode entrar em vários relatórios (períodos que se cruzam).
-- Troca a FK única visitas.relatorio_id pela tabela de ligação relatorio_visitas, preservando as ligações atuais.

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

-- Backfill: mantém as ligações visita↔relatório que existiam na coluna.
INSERT INTO "relatorio_visitas" ("relatorio_id", "visita_id")
    SELECT "relatorio_id", "id" FROM "visitas" WHERE "relatorio_id" IS NOT NULL;

-- Remove a coluna antiga (FK única): a ligação agora vive na tabela acima.
ALTER TABLE "visitas" DROP CONSTRAINT "visitas_relatorio_id_fkey";
DROP INDEX "visitas_relatorio_id_idx";
ALTER TABLE "visitas" DROP COLUMN "relatorio_id";
