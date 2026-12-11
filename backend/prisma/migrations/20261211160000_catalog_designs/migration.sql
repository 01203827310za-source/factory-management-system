-- Catalog: designs and the designs an order is for. Additive only.
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "designs" TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS "designs" (
  "id" SERIAL PRIMARY KEY,
  "code" TEXT NOT NULL,
  "title" TEXT NOT NULL DEFAULT '',
  "model_code" TEXT NOT NULL DEFAULT '',
  "color" TEXT NOT NULL DEFAULT '',
  "image" BYTEA NOT NULL,
  "mime" TEXT NOT NULL DEFAULT 'image/jpeg',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "created_by" TEXT NOT NULL DEFAULT '',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "designs_code_key" ON "designs"("code");
ALTER TABLE "designs" ADD COLUMN IF NOT EXISTS "color" TEXT NOT NULL DEFAULT '';
