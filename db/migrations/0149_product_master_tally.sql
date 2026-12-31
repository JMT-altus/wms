-- 0149 — Product Master: Tally Stock Item Master integration.
--
-- Additive only: new columns, two new tables and indexes. No row is changed.
-- The one constraint change makes product_skus → products RESTRICT instead of
-- CASCADE, so deleting a product can no longer silently delete its SKUs.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Tally Stock Categories: a second classification, separate from the
-- Stock Group tree held in product_categories.
CREATE TABLE IF NOT EXISTS tally_stock_categories (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  parent_id  uuid REFERENCES tally_stock_categories(id) ON DELETE SET NULL,
  tally_guid text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tally_stock_categories_guid_uq ON tally_stock_categories (tally_guid);

ALTER TABLE product_categories ADD COLUMN IF NOT EXISTS tally_guid text;
CREATE UNIQUE INDEX IF NOT EXISTS product_categories_tally_guid_uq ON product_categories (tally_guid) WHERE tally_guid IS NOT NULL;

ALTER TABLE products ADD COLUMN IF NOT EXISTS tally_guid text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS stock_category_id uuid REFERENCES tally_stock_categories(id) ON DELETE SET NULL;
ALTER TABLE products ADD COLUMN IF NOT EXISTS alias text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS mailing_name text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS hsn_code text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS hsn_description text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS gst_applicable boolean;
ALTER TABLE products ADD COLUMN IF NOT EXISTS gst_supply_type text;
CREATE UNIQUE INDEX IF NOT EXISTS products_tally_guid_uq ON products (tally_guid) WHERE tally_guid IS NOT NULL;
CREATE INDEX IF NOT EXISTS products_stock_category_idx ON products (stock_category_id);
CREATE INDEX IF NOT EXISTS products_brand_idx ON products (brand);
CREATE INDEX IF NOT EXISTS products_name_trgm_idx ON products USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS products_tally_name_trgm_idx ON products USING gin (tally_name gin_trgm_ops);

ALTER TABLE product_skus ADD COLUMN IF NOT EXISTS tally_guid text;
CREATE UNIQUE INDEX IF NOT EXISTS product_skus_tally_guid_uq ON product_skus (tally_guid) WHERE tally_guid IS NOT NULL;
CREATE INDEX IF NOT EXISTS product_skus_code_trgm_idx ON product_skus USING gin (sku_code gin_trgm_ops);

ALTER TABLE product_skus DROP CONSTRAINT IF EXISTS product_skus_product_id_fkey;
ALTER TABLE product_skus DROP CONSTRAINT IF EXISTS product_skus_product_id_products_id_fk;
ALTER TABLE product_skus ADD CONSTRAINT product_skus_product_id_fkey
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT;

-- The source record of each imported stock item: every non-empty Excel column
-- (`raw`), and the values the import last wrote (`applied`). `applied` is how a
-- later import tells a manual edit from an untouched value. `raw` carries
-- internal Tally fields (party names, who entered it) and is never sent to a
-- browser.
CREATE TABLE IF NOT EXISTS product_tally_records (
  tally_guid  text PRIMARY KEY,
  product_id  uuid REFERENCES products(id) ON DELETE SET NULL,
  raw         jsonb NOT NULL DEFAULT '{}'::jsonb,
  applied     jsonb NOT NULL DEFAULT '{}'::jsonb,
  batch_id    uuid REFERENCES import_batches(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_tally_records_product_idx ON product_tally_records (product_id);

-- Detailed result of an import run (counts, conflicts, warnings).
ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS summary jsonb;

-- Same posture as the other product tables: row security on, no policy.
ALTER TABLE tally_stock_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_tally_records  ENABLE ROW LEVEL SECURITY;
