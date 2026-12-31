-- Rollback of 0149. Removes the columns and tables it added (and the Tally
-- source data in them). Imported product, category and SKU ROWS stay; remove
-- them first with: pnpm product-master:import --undo (see the script)
ALTER TABLE product_skus DROP CONSTRAINT IF EXISTS product_skus_product_id_fkey;
ALTER TABLE product_skus ADD CONSTRAINT product_skus_product_id_fkey
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE;
DROP TABLE IF EXISTS product_tally_records;
ALTER TABLE import_batches DROP COLUMN IF EXISTS summary;
DROP INDEX IF EXISTS product_skus_code_trgm_idx, product_skus_tally_guid_uq, product_categories_tally_guid_uq,
  products_tally_guid_uq, products_stock_category_idx, products_brand_idx, products_name_trgm_idx, products_tally_name_trgm_idx;
ALTER TABLE product_skus DROP COLUMN IF EXISTS tally_guid;
ALTER TABLE product_categories DROP COLUMN IF EXISTS tally_guid;
ALTER TABLE products DROP COLUMN IF EXISTS tally_guid, DROP COLUMN IF EXISTS stock_category_id,
  DROP COLUMN IF EXISTS alias, DROP COLUMN IF EXISTS mailing_name, DROP COLUMN IF EXISTS hsn_code,
  DROP COLUMN IF EXISTS hsn_description, DROP COLUMN IF EXISTS gst_applicable, DROP COLUMN IF EXISTS gst_supply_type;
DROP TABLE IF EXISTS tally_stock_categories;
