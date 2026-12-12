-- Catalog: a design can have its own price per piece (else the piece's price). Additive only.
ALTER TABLE "designs" ADD COLUMN IF NOT EXISTS "price" INTEGER;
