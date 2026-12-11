-- Catalog: a photo of a plain piece in one colour (shown small above that colour in the «السادة» tab). Additive only.
ALTER TABLE "designs" ADD COLUMN IF NOT EXISTS "plain" BOOLEAN NOT NULL DEFAULT false;
