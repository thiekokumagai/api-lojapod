-- AlterTable
ALTER TABLE "courier_transactions" ADD COLUMN "publicToken" TEXT,
ADD COLUMN "routeMetadata" JSONB;

-- CreateIndex
CREATE UNIQUE INDEX "courier_transactions_publicToken_key" ON "courier_transactions"("publicToken");
