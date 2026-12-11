-- Customers screen: follow-up log with shops. Additive only — no existing row or table is changed.
CREATE TABLE IF NOT EXISTS "customer_contacts" (
  "id" SERIAL PRIMARY KEY,
  "phone" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "sale_id" INTEGER,
  "status" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "created_by" TEXT NOT NULL DEFAULT '',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "customer_contacts_phone_kind_idx" ON "customer_contacts"("phone", "kind");
CREATE INDEX IF NOT EXISTS "customer_contacts_sale_id_idx" ON "customer_contacts"("sale_id");
