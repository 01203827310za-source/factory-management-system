-- Catalog: a photo can be swapped for a better one under the same code; the version busts the browsers' cache. Additive only.
ALTER TABLE "designs" ADD COLUMN IF NOT EXISTS "image_v" INTEGER NOT NULL DEFAULT 1;
