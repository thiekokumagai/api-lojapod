-- Rota compartilhada no grupo: a taxa (rota) pode existir sem motoboy até alguém aceitar.
ALTER TABLE "courier_transactions" ALTER COLUMN "courierId" DROP NOT NULL;
