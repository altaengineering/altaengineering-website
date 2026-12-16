-- Projekte im Kundenportal (src/projekte.js). Datenbank: Cloudflare D1, Binding DB.
-- Einspielen: npx wrangler d1 migrations apply alta-projekte --remote
CREATE TABLE projekte (
  id TEXT PRIMARY KEY,
  nummer TEXT NOT NULL UNIQUE,
  titel TEXT NOT NULL,
  firma TEXT NOT NULL DEFAULT '',
  kunde_email TEXT NOT NULL,
  kontakte TEXT NOT NULL DEFAULT '[]',
  team TEXT NOT NULL DEFAULT '[]',
  leitung TEXT NOT NULL DEFAULT '',
  beschreibung TEXT NOT NULL DEFAULT '',
  notiz_intern TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'anfrage',
  preis_von INTEGER,
  preis_bis INTEGER,
  preis_text TEXT NOT NULL DEFAULT '',
  preis_gezeigt_am TEXT,
  inq_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  erstellt_von TEXT NOT NULL,
  erstellt_am TEXT NOT NULL,
  geaendert_am TEXT NOT NULL
);
CREATE UNIQUE INDEX projekte_inq ON projekte(inq_id) WHERE inq_id IS NOT NULL;

CREATE TABLE termine (
  id TEXT PRIMARY KEY,
  projekt_id TEXT NOT NULL REFERENCES projekte(id),
  titel TEXT NOT NULL,
  datum TEXT,
  erledigt INTEGER NOT NULL DEFAULT 0,
  sichtbar INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX termine_projekt ON termine(projekt_id);

CREATE TABLE dokumente (
  id TEXT PRIMARY KEY,
  projekt_id TEXT NOT NULL REFERENCES projekte(id),
  datei_key TEXT NOT NULL,
  von TEXT NOT NULL,
  am TEXT NOT NULL,
  UNIQUE (projekt_id, datei_key)
);

CREATE TABLE freigaben (
  id TEXT PRIMARY KEY,
  projekt_id TEXT NOT NULL REFERENCES projekte(id),
  titel TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  dokument_id TEXT,
  datei_name TEXT NOT NULL DEFAULT '',
  datei_etag TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'offen',
  von TEXT NOT NULL,
  am TEXT NOT NULL,
  entschieden_von TEXT,
  entschieden_am TEXT,
  kommentar TEXT NOT NULL DEFAULT ''
);
CREATE INDEX freigaben_projekt ON freigaben(projekt_id);

CREATE TABLE nachrichten (
  id TEXT PRIMARY KEY,
  projekt_id TEXT NOT NULL REFERENCES projekte(id),
  von TEXT NOT NULL,
  seite TEXT NOT NULL,
  intern INTEGER NOT NULL DEFAULT 1,
  text TEXT NOT NULL,
  am TEXT NOT NULL
);
CREATE INDEX nachrichten_projekt ON nachrichten(projekt_id);

CREATE TABLE verlauf (
  id TEXT PRIMARY KEY,
  projekt_id TEXT NOT NULL REFERENCES projekte(id),
  am TEXT NOT NULL,
  von TEXT NOT NULL,
  text TEXT NOT NULL,
  sichtbar INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX verlauf_projekt ON verlauf(projekt_id);
