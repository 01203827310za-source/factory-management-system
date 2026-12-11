-- Catalog: a photo whose colour runs out and comes back is listed afresh (its 14-day clock restarts). Additive only.
ALTER TABLE "designs" ADD COLUMN IF NOT EXISTS "listed_at" TIMESTAMP(3);
ALTER TABLE "designs" ADD COLUMN IF NOT EXISTS "out_of_stock" BOOLEAN NOT NULL DEFAULT false;
