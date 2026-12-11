-- Cost per model by its parts. Additive only.
CREATE TABLE IF NOT EXISTS "model_costs" (
  "id" SERIAL PRIMARY KEY,
  "season_id" INTEGER NOT NULL,
  "model_code" TEXT NOT NULL,
  "kg_per_piece" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "fabric_price_per_kg" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "labor" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "printing" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "accessories" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "other" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "note" TEXT NOT NULL DEFAULT '',
  "updated_by" TEXT NOT NULL DEFAULT '',
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "model_costs_season_id_model_code_key" ON "model_costs"("season_id", "model_code");
