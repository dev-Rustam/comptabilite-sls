-- Ce qu'un client peut ouvrir dans une société, rubrique par rubrique. Vide : tout, comme avant.
ALTER TABLE "acces_societes" ADD COLUMN "droits" JSONB;
