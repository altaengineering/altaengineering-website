#!/usr/bin/env node
// Holt die Projekte (D1-Datenbank) aus einer Sicherung zurueck (kv-*.json.gz oder alta-kv-*.json.gz).
//
//   node scripts/restore-projekte.mjs <sicherung.json.gz>               zeigt nur, was drin ist
//   node scripts/restore-projekte.mjs <sicherung.json.gz> <datei.sql>   schreibt eine SQL-Datei
//
// Die SQL-Datei danach einspielen (zuerst mit --local testen):
//   npx wrangler d1 execute alta-projekte --remote --file <datei.sql>
//
// Eintraege mit gleicher ID werden ueberschrieben, andere bleiben unberuehrt.

import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const ORDNUNG = ["projekte", "termine", "dokumente", "freigaben", "nachrichten", "verlauf"];

export function alsSql(projekte) {
  const wert = (v) => (v == null ? "NULL" : typeof v === "number" ? String(v) : "'" + String(v).replace(/'/g, "''") + "'");
  const zeilen = [];
  for (const t of ORDNUNG) {
    for (const z of projekte[t] || []) {
      const spalten = Object.keys(z);
      if (spalten.some((s) => !/^[a-z_]+$/.test(s))) throw new Error("Unerwartete Spalte in " + t);
      const neu = spalten.filter((s) => s !== "id").map((s) => `${s}=excluded.${s}`).join(", ");
      zeilen.push(`INSERT INTO ${t} (${spalten.join(", ")}) VALUES (${spalten.map((s) => wert(z[s])).join(", ")}) ON CONFLICT(id) DO UPDATE SET ${neu};`);
    }
  }
  return zeilen.join("\n") + "\n";
}

if (process.argv[1] && import.meta.url.endsWith("/" + process.argv[1].split(/[\\/]/).pop())) {
  const [datei, ziel] = process.argv.slice(2);
  if (!datei) {
    console.error("Aufruf: node scripts/restore-projekte.mjs <sicherung.json.gz> [<datei.sql>]");
    process.exit(1);
  }
  const roh = readFileSync(datei);
  const daten = JSON.parse(roh[0] === 0x1f ? gunzipSync(roh).toString("utf8") : roh.toString("utf8"));
  if (daten.format !== "alta-kv-backup" || !daten.projekte) {
    console.error("In dieser Datei sind keine Projekte gesichert.");
    process.exit(1);
  }
  console.log("Sicherung vom", daten.createdAt);
  for (const t of ORDNUNG) console.log("  " + t.padEnd(12), (daten.projekte[t] || []).length, "Eintraege");
  if (ziel) {
    writeFileSync(ziel, alsSql(daten.projekte));
    console.log("\nGeschrieben: " + ziel + "\nEinspielen: npx wrangler d1 execute alta-projekte --remote --file " + ziel);
  }
}
