// Tests fuer src/projekte.js: node scripts/test-projekte.mjs (Node 24, nutzt das eingebaute SQLite statt D1)
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { handleProjekte, sichereProjekte } from "../src/projekte.js";
import { alsSql } from "./restore-projekte.mjs";

const schema = readFileSync(new URL("../migrations/0001_projekte.sql", import.meta.url), "utf8");

// D1-Schnittstelle, soweit src/projekte.js sie braucht
export function d1() {
  const s = new DatabaseSync(":memory:");
  s.exec(schema);
  const fuehre = (sql, w) => {
    const st = s.prepare(sql);
    if (/^\s*SELECT/i.test(sql)) return { results: st.all(...w).map((r) => ({ ...r })), meta: { changes: 0 } };
    return { results: [], meta: { changes: Number(st.run(...w).changes) } };
  };
  const prepare = (sql, w = []) => ({
    bind: (...x) => prepare(sql, x),
    all: async () => fuehre(sql, w),
    first: async () => fuehre(sql, w).results[0] || null,
    run: async () => fuehre(sql, w),
    jetzt: () => fuehre(sql, w),
  });
  return {
    roh: s,
    prepare,
    batch: async (l) => {
      s.exec("BEGIN");
      try { const r = l.map((x) => x.jetzt()); s.exec("COMMIT"); return r; } catch (e) { s.exec("ROLLBACK"); throw e; }
    },
  };
}

let gut = 0, schlecht = 0;
const pruefe = (was, ok, info) => { if (ok) gut++; else { schlecht++; console.error("FEHLER:", was, info === undefined ? "" : JSON.stringify(info).slice(0, 400)); } };

const kv = new Map([["inq:w1", JSON.stringify({ id: "w1", status: "neu", name: "Webkunde" })]]);
const env = { DB: d1(), PORTAL_HOSTNAME: "portal.test", REQUESTS: { get: async (k) => kv.get(k) || null, put: async (k, v) => kv.set(k, v) } };
const post = [], zugang = [];
const dateien = { "anna@kunde.test/Plan.pdf": "e1", "beat@andere.test/Geheim.pdf": "e9" };
const json = (d, status = 200) => new Response(JSON.stringify(d), { status });
const CHEF = "s.chef@alta.test", TEAM = "l.team@alta.test", FREMD = "x.team@alta.test", ANNA = "anna@kunde.test", KARL = "karl@kunde.test", BEAT = "beat@andere.test";

async function ruf(wer, methode, weg, body, typ = "application/json") {
  const url = new URL("https://portal.test/api/projekte" + weg);
  const request = new Request(url, { method: methode, headers: body ? { "Content-Type": typ } : {}, body: body ? JSON.stringify(body) : undefined });
  const r = await handleProjekte({
    request, url, env, json, email: wer, admin: wer === CHEF, isMitarbeiter: wer.endsWith("@alta.test"), mitarbeiter: [CHEF, TEAM, FREMD], notify: ["info@alta.test"],
    logActivity: async () => {}, sendMail: async (_, m) => { post.push(m); return true; }, addAccess: async (_, e) => zugang.push(e),
    isSafeKey: (k) => !!k && k.split("/").every((x) => x && x !== ".." && x !== "."), fileEtag: async (k) => dateien[k] || "", fileResponse: async (k) => new Response("DATEI " + k),
  });
  const t = await r.text();
  let d; try { d = JSON.parse(t); } catch { d = t; }
  return { s: r.status, d, p: d && d.projekt };
}

// --- Anlegen ---
let r = await ruf(CHEF, "POST", "/neu", { titel: "Förderband\nUmbau", kundeEmail: "Anna@Kunde.test", kontakte: "karl@kunde.test", firma: "Muster AG", beschreibung: "Linie 2" });
pruefe("Admin legt an", r.s === 200 && /^P-\d{4}-001$/.test(r.p.nummer) && r.p.titel === "Förderband Umbau", r);
const id = r.p.id;
pruefe("Anlegen schickt keine Mail", post.length === 0);
r = await ruf(BEAT, "POST", "/neu", { titel: "Treppe", beschreibung: "Neue Treppe im Turm" });
pruefe("Kunde stellt Anfrage", r.s === 200 && r.p.rolle === "kunde" && post.at(-1).to[0] === "info@alta.test", r);
const idBeat = r.p.id;
pruefe("Kunde kann keinen anderen Kunden setzen", (await ruf(BEAT, "POST", "/neu", { titel: "Trick", beschreibung: "zehn Zeichen lang", kundeEmail: ANNA })).p.nummer && (await ruf(ANNA, "GET", "")).d.projekte.length === 1);
pruefe("Mitarbeitende legen nichts an", (await ruf(TEAM, "POST", "/neu", { titel: "abc", beschreibung: "1234567890" })).s === 403);
pruefe("Formular statt JSON abgewiesen", (await ruf(CHEF, "POST", "/neu", { titel: "abc" }, "text/plain")).s === 415);

// --- Trennung ---
for (const wer of [BEAT, TEAM, FREMD]) {
  const a = await ruf(wer, "GET", "/detail?id=" + id), b = await ruf(wer, "GET", "/detail?id=gibtsnicht");
  pruefe("fremdes Projekt wie nicht vorhanden: " + wer, a.s === 404 && JSON.stringify(a.d) === JSON.stringify(b.d));
}
for (const weg of ["/aendern", "/status", "/termin", "/dokument", "/freigabe", "/freigabe-entscheid", "/freigabe-zurueck", "/nachricht", "/einladen"])
  pruefe("Schreiben auf fremdes Projekt " + weg, (await ruf(BEAT, "POST", weg, { id, text: "x", titel: "xyz" })).s === 404);
pruefe("Löschen nur Admin", (await ruf(ANNA, "DELETE", "?id=" + id)).s === 403 && (await ruf(BEAT, "DELETE", "?id=" + id)).s === 404);
pruefe("weiterer Kontakt sieht das Projekt", (await ruf(KARL, "GET", "/detail?id=" + id)).s === 200);

// --- Richtpreis ---
pruefe("Richtpreis ohne Betrag geht nicht", (await ruf(CHEF, "POST", "/status", { id, von: "anfrage", nach: "richtpreis" })).s === 400);
const basis = { id, titel: "Förderband", kontakte: [KARL], team: [TEAM], leitung: CHEF, firma: "Muster AG", beschreibung: "Linie 2", notizIntern: "GEHEIM-NOTIZ" };
r = await ruf(CHEF, "POST", "/aendern", { ...basis, version: 1, preisVon: "12'000", preisBis: "15000", preisText: "ohne Montage" });
pruefe("Angaben gespeichert", r.s === 200 && r.p.preis.von === 12000 && r.p.version === 2, r);
pruefe("veraltete Version abgewiesen", (await ruf(CHEF, "POST", "/aendern", { ...basis, version: 1 })).s === 409);
pruefe("Kunde als Team abgewiesen", (await ruf(CHEF, "POST", "/aendern", { ...basis, team: [ANNA], version: 2 })).s === 400);
let roh = JSON.stringify((await ruf(ANNA, "GET", "/detail?id=" + id)).d);
pruefe("Kunde sieht Entwurf nicht", !/12000|ohne Montage|GEHEIM|Richtpreis bearbeitet|alta\.test|"team"|version/.test(roh), roh);
roh = JSON.stringify((await ruf(TEAM, "GET", "/detail?id=" + id)).d);
pruefe("Team sieht Projekt ohne Preis", /GEHEIM-NOTIZ/.test(roh) && !/12000|ohne Montage/.test(roh));
pruefe("Team darf keinen Status ändern", (await ruf(TEAM, "POST", "/status", { id, von: "anfrage", nach: "richtpreis" })).s === 403);
pruefe("Kunde darf nicht selbst starten", (await ruf(ANNA, "POST", "/status", { id, von: "anfrage", nach: "laufend" })).s === 403);
let n = post.length;
r = await ruf(CHEF, "POST", "/status", { id, von: "anfrage", nach: "richtpreis" });
pruefe("Richtpreis gezeigt, ohne Haken keine Mail", r.s === 200 && post.length === n);
pruefe("Kunde sieht Richtpreis", (await ruf(ANNA, "GET", "/detail?id=" + id)).p.preis.bis === 15000);
pruefe("Kunde: zu tun", (await ruf(ANNA, "GET", "")).d.projekte[0].zuTun === true);
pruefe("gezeigter Preis ist fest", (await ruf(CHEF, "POST", "/aendern", { ...basis, version: 3, preisVon: 20000, preisBis: 25000 })).s === 409);
pruefe("Ablehnen braucht Grund", (await ruf(ANNA, "POST", "/status", { id, von: "richtpreis", nach: "abgelehnt" })).s === 400);
r = await ruf(ANNA, "POST", "/status", { id, von: "richtpreis", nach: "beauftragt" });
pruefe("Kunde beauftragt, Alta bekommt Mail", r.s === 200 && r.p.status === "beauftragt" && post.length === n + 1 && post.at(-1).replyTo === ANNA);
pruefe("zweimal klicken geht nicht", (await ruf(ANNA, "POST", "/status", { id, von: "richtpreis", nach: "beauftragt" })).s === 409);
r = await ruf(CHEF, "POST", "/status", { id, von: "beauftragt", nach: "laufend", mail: true });
pruefe("Start mit Mail an beide Kontakte", r.s === 200 && post.at(-1).to.join() === [ANNA, KARL].join() && r.d.mail === true);

// --- Termine ---
r = await ruf(TEAM, "POST", "/termin", { id, titel: "Interner Entwurf", datum: "2027-01-15", sichtbar: true });
pruefe("Termin vom Team bleibt intern", r.s === 200 && r.p.termine[0].sichtbar === false);
r = await ruf(CHEF, "POST", "/termin", { id, titel: "Abnahme", datum: "2027-02-01", sichtbar: true });
const abnahme = r.p.termine.find((t) => t.titel === "Abnahme").id;
pruefe("Kunde sieht nur sichtbare Termine", (await ruf(ANNA, "GET", "/detail?id=" + id)).p.termine.map((t) => t.titel).join() === "Abnahme");
pruefe("Liste: nächster Termin je Sicht", (await ruf(ANNA, "GET", "")).d.projekte[0].naechsterTermin === "2027-02-01" && (await ruf(CHEF, "GET", "")).d.projekte.find((x) => x.id === id).naechsterTermin === "2027-01-15");
pruefe("Team ändert keinen Kundentermin", (await ruf(TEAM, "POST", "/termin", { id, terminId: abnahme, erledigt: true })).s === 403);
pruefe("falsches Datum", (await ruf(CHEF, "POST", "/termin", { id, titel: "x", datum: "2027-02-30" })).s === 400);
r = await ruf(CHEF, "POST", "/termin", { id, terminId: abnahme, erledigt: true });
pruefe("erledigt ändert sonst nichts", r.p.termine.find((t) => t.id === abnahme).sichtbar && r.p.termine.find((t) => t.id === abnahme).datum === "2027-02-01");
pruefe("Termin über falsches Projekt", (await ruf(CHEF, "POST", "/termin", { id: idBeat, terminId: abnahme, loeschen: true })).s === 404);

// --- Dokumente und Freigaben ---
pruefe("Datei eines anderen Kunden", (await ruf(CHEF, "POST", "/dokument", { id, key: "beat@andere.test/Geheim.pdf" })).s === 400);
pruefe("Pfadtrick", (await ruf(CHEF, "POST", "/dokument", { id, key: "anna@kunde.test/../beat@andere.test/Geheim.pdf" })).s === 400);
r = await ruf(CHEF, "POST", "/dokument", { id, key: "anna@kunde.test/Plan.pdf" });
const dok = r.p.dokumente[0].id;
pruefe("Kontakt lädt Dokument", (await ruf(KARL, "GET", `/datei?id=${id}&dok=${dok}`)).d === "DATEI anna@kunde.test/Plan.pdf");
pruefe("Fremder lädt nichts", (await ruf(BEAT, "GET", `/datei?id=${id}&dok=${dok}`)).s === 404 && (await ruf(BEAT, "GET", `/datei?id=${idBeat}&dok=${dok}`)).s === 404);
r = await ruf(CHEF, "POST", "/freigabe", { id, titel: "3D-Konzept", dokumentId: dok });
let fid = r.p.freigaben[0].id;
pruefe("Alta kann nicht für den Kunden freigeben", (await ruf(CHEF, "POST", "/freigabe-entscheid", { id, freigabeId: fid, ja: true })).s === 403 && (await ruf(TEAM, "POST", "/freigabe-entscheid", { id, freigabeId: fid, ja: true })).s === 403);
pruefe("Dokument mit offener Freigabe bleibt", (await ruf(CHEF, "POST", "/dokument", { id, dokumentId: dok })).s === 409);
pruefe("Nein braucht Kommentar", (await ruf(ANNA, "POST", "/freigabe-entscheid", { id, freigabeId: fid, ja: false })).s === 400);
dateien["anna@kunde.test/Plan.pdf"] = "e2";
pruefe("geänderte Datei wird nicht freigegeben", (await ruf(ANNA, "POST", "/freigabe-entscheid", { id, freigabeId: fid, ja: true })).s === 409);
dateien["anna@kunde.test/Plan.pdf"] = "e1";
r = await ruf(ANNA, "POST", "/freigabe-entscheid", { id, freigabeId: fid, ja: true, kommentar: "passt" });
pruefe("Freigabe erteilt", r.s === 200 && r.p.freigaben[0].status === "freigegeben" && r.p.freigaben[0].entschiedenVon === "Anna");
pruefe("Entscheid ist endgültig", (await ruf(ANNA, "POST", "/freigabe-entscheid", { id, freigabeId: fid, ja: false, kommentar: "doch nicht" })).s === 409);
r = await ruf(CHEF, "POST", "/freigabe", { id, titel: "Versehen" });
fid = r.p.freigaben.find((f) => f.titel === "Versehen").id;
await ruf(CHEF, "POST", "/freigabe-zurueck", { id, freigabeId: fid });
pruefe("zurückgezogene Freigabe sieht der Kunde nicht", (await ruf(ANNA, "GET", "/detail?id=" + id)).p.freigaben.length === 1);

// --- Nachrichten ---
await ruf(CHEF, "POST", "/nachricht", { id, text: "INTERN-CHEF" });
await ruf(TEAM, "POST", "/nachricht", { id, text: "INTERN-TEAM", anKunde: true });
await ruf(CHEF, "POST", "/nachricht", { id, text: "Hallo Kunde", anKunde: true });
r = await ruf(ANNA, "GET", "/detail?id=" + id);
pruefe("Kunde sieht nur Nachrichten an ihn", r.p.nachrichten.length === 1 && !/INTERN/.test(JSON.stringify(r.d)));
await ruf(ANNA, "POST", "/nachricht", { id, text: "Frage" });
pruefe("Admin sieht neue Nachricht", (await ruf(CHEF, "GET", "")).d.projekte.find((x) => x.id === id).neueNachricht === true);
const vor = (await ruf(CHEF, "GET", "/detail?als=kunde&id=" + id)).p, echt = (await ruf(ANNA, "GET", "/detail?id=" + id)).p;
delete vor.vorschau;
pruefe("Kundenvorschau ist genau die Kundensicht", JSON.stringify(vor) === JSON.stringify(echt));
pruefe("Vorschau nur für Admin", !(await ruf(TEAM, "GET", "/detail?als=kunde&id=" + id)).p.vorschau);

// --- Einladen, Website-Anfrage ---
pruefe("nur Projektkontakte einladen", (await ruf(CHEF, "POST", "/einladen", { id, email: BEAT })).s === 400 && (await ruf(ANNA, "POST", "/einladen", { id, email: KARL })).s === 403 && zugang.length === 0);
pruefe("einladen", (await ruf(CHEF, "POST", "/einladen", { id, email: KARL })).s === 200 && zugang.join() === KARL && post.at(-1).to.join() === KARL);
r = await ruf(CHEF, "POST", "/neu", { titel: "Aus Website", kundeEmail: "web@kunde.test", inqId: "w1" });
pruefe("aus Website-Anfrage", r.s === 200 && JSON.parse(kv.get("inq:w1")).projekt === r.p.nummer);
pruefe("nur einmal", (await ruf(CHEF, "POST", "/neu", { titel: "Nochmal", kundeEmail: "web@kunde.test", inqId: "w1" })).s === 409);
const viele = await Promise.all([1, 2, 3].map((i) => ruf(CHEF, "POST", "/neu", { titel: "Gleichzeitig " + i, kundeEmail: "g@kunde.test" })));
pruefe("gleichzeitig angelegt, Nummern eindeutig", new Set(viele.map((x) => x.p && x.p.nummer)).size === 3 && viele.every((x) => x.s === 200), viele.map((x) => x.d));

// --- Sicherung und Rueckholung ---
const sicherung = await sichereProjekte(env);
const leer = d1();
leer.roh.exec(alsSql(sicherung));
leer.roh.exec(alsSql(sicherung));
pruefe("Sicherung lässt sich zurückholen", JSON.stringify(await sichereProjekte({ DB: leer })) === JSON.stringify(sicherung));
pruefe("Löschen räumt alles weg", (await ruf(CHEF, "DELETE", "?id=" + id)).s === 200 && ["termine", "dokumente", "freigaben", "nachrichten"].every((t) => env.DB.roh.prepare(`SELECT COUNT(*) n FROM ${t} WHERE projekt_id=?`).get(id).n === 0));
pruefe("ohne Datenbank klare Meldung", (await handleProjekte({ url: new URL("https://x/api/projekte"), env: {}, json })).status === 503);

console.log(`${gut} bestanden, ${schlecht} fehlgeschlagen`);
process.exit(schlecht ? 1 : 0);
