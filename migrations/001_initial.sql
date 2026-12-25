CREATE SCHEMA IF NOT EXISTS mintshade;
SET LOCAL search_path TO mintshade, pg_catalog;
CREATE TABLE IF NOT EXISTS private_orders (
 id text PRIMARY KEY, ownerhash text NOT NULL, buyerhash text NOT NULL, digest text NOT NULL,
 expiresat bigint NOT NULL, updatedat bigint NOT NULL,
 status text NOT NULL CHECK(status IN ('Open','Reserved','Submitted','Verified','Delivered','Expired')),
 attempthash text, payload text
);
CREATE TABLE IF NOT EXISTS private_quotes(
 id text PRIMARY KEY REFERENCES private_orders(id), rootdigest text NOT NULL, quote text,
 requested integer NOT NULL DEFAULT 0, canceled integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS access (
 id text PRIMARY KEY, scope text NOT NULL, credential text UNIQUE NOT NULL,
 role text NOT NULL CHECK(role IN ('owner','operator','viewer')), created bigint NOT NULL, revoked bigint
);
CREATE INDEX IF NOT EXISTS workspace_access ON access(scope);
CREATE TABLE IF NOT EXISTS mirror(scope text PRIMARY KEY, version integer NOT NULL, updated bigint NOT NULL, events text NOT NULL);
CREATE TABLE IF NOT EXISTS review(
 id text PRIMARY KEY, scope text NOT NULL, actor text NOT NULL, request text NOT NULL, title text NOT NULL,
 cents integer NOT NULL, created bigint NOT NULL, status text NOT NULL, UNIQUE(scope,actor,request)
);
CREATE TABLE IF NOT EXISTS activity(
 scope text NOT NULL, actor text NOT NULL, event text NOT NULL, target text NOT NULL, stamp bigint NOT NULL,
 rowid bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY
);
CREATE INDEX IF NOT EXISTS workspace_activity ON activity(scope,rowid DESC);
CREATE TABLE IF NOT EXISTS shops(id text PRIMARY KEY,data text NOT NULL);
CREATE TABLE IF NOT EXISTS orders(
 id text PRIMARY KEY, shop text NOT NULL, offer text NOT NULL, body text NOT NULL, asset text,
 rowid bigint GENERATED ALWAYS AS IDENTITY
);
CREATE INDEX IF NOT EXISTS by_shop ON orders(shop,rowid DESC);
CREATE INDEX IF NOT EXISTS by_offer ON orders(shop,offer);
