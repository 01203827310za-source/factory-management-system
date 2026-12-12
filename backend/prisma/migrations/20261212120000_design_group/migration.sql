-- Catalog: photos of one design in different colours share a group (the first photo's code) and show as one card. Additive only.
ALTER TABLE "designs" ADD COLUMN IF NOT EXISTS "grp" TEXT NOT NULL DEFAULT '';
