SET LOCAL search_path TO mintshade, pg_catalog;
CREATE TABLE IF NOT EXISTS fulfillment (
 id text PRIMARY KEY REFERENCES private_orders(id),
 slot text UNIQUE, mode text NOT NULL, details text,
 asset text, proof text, size integer, completed bigint NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS fulfillment_asset ON fulfillment(asset);
