-- WhatsApp (Evolution API): telefone opcional do aprovador e registro das mensagens enviadas.
-- Só acrescenta. (O schema já não tem os setores, mas as tabelas e colunas de setor continuam no banco até a migração
-- da remoção ser aprovada: ver o commit "Adia as migrações da remoção do setor".)

-- AlterTable
ALTER TABLE "aprovadores" ADD COLUMN "telefone" TEXT;

-- CreateTable
CREATE TABLE "mensagens_whatsapp" (
    "id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "para_nome" TEXT NOT NULL,
    "para_numero" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "documento" JSONB,
    "enviado_em" TIMESTAMP(3) NOT NULL,
    "relatorio_id" TEXT,
    "situacao" TEXT NOT NULL,
    "id_mensagem" TEXT,
    "erro" TEXT,
    "redirecionado_para" TEXT,

    CONSTRAINT "mensagens_whatsapp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mensagens_whatsapp_enviado_em_idx" ON "mensagens_whatsapp"("enviado_em");
