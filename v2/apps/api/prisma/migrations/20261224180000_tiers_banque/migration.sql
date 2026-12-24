-- Le client ou le fournisseur d'un paiement qui règle une facture d'avant le logiciel.
ALTER TABLE "banque" ADD COLUMN "tiers" TEXT;
