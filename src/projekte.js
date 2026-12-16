// Projekte im Kundenportal (/portal, Reiter «Projekte»): von der Anfrage ueber den Richtpreis bis zum Abschluss.
//
// Daten: Cloudflare D1 (Binding DB), Tabellen in migrations/. Dateien bleiben in B2 im Ordner des Kunden,
// hier steht nur der Verweis.
//
// Drei Sichten, entschieden wird immer hier auf dem Server:
//   admin  sieht und darf alles (ADMIN_EMAILS in index.js)
//   team   Mitarbeitende, die dem Projekt zugeteilt sind: Termine und interne Nachrichten, KEINE Preise und
//          nichts, was beim Kunden ankommt
//   kunde  Hauptkontakt und weitere Kontakte: nur, was ausdruecklich sichtbar ist (kundenSicht unten ist eine
//          Positivliste, neue Felder sind fuer Kunden automatisch unsichtbar)
// Ein fremdes Projekt ergibt dieselbe Antwort wie ein nicht vorhandenes (404).

import { cleanName, normEmail } from "./dms-core.js";

export const STATUS = {
  anfrage: "In Prüfung",
  richtpreis: "Richtpreis beim Kunden",
  beauftragt: "Beauftragt",
  laufend: "Läuft",
  pausiert: "Pausiert",
  abgeschlossen: "Abgeschlossen",
  abgelehnt: "Vom Kunden abgelehnt",
  geschlossen: "Nicht weiterverfolgt",
};
const STATUS_KUNDE = { ...STATUS, richtpreis: "Richtpreis liegt vor", abgelehnt: "Abgelehnt", geschlossen: "Geschlossen" };

// Erlaubte Statuswechsel. Was hier nicht steht, geht nicht.
export const WECHSEL = [
  { von: "anfrage", nach: "richtpreis", wer: ["admin"], knopf: "Richtpreis dem Kunden zeigen", preis: true },
  { von: "anfrage", nach: "laufend", wer: ["admin"], knopf: "Projekt direkt starten" },
  { von: "anfrage", nach: "geschlossen", wer: ["admin"], knopf: "Nicht weiterverfolgen" },
  { von: "richtpreis", nach: "beauftragt", wer: ["kunde", "admin"], knopf: "Auf dieser Basis beauftragen", knopfAdmin: "Kunde hat zugesagt" },
  { von: "richtpreis", nach: "abgelehnt", wer: ["kunde", "admin"], knopf: "Ablehnen", knopfAdmin: "Kunde hat abgesagt" },
  { von: "richtpreis", nach: "anfrage", wer: ["admin"], knopf: "Richtpreis zurückziehen" },
  { von: "beauftragt", nach: "laufend", wer: ["admin"], knopf: "Projekt starten" },
  { von: "laufend", nach: "abgeschlossen", wer: ["admin"], knopf: "Abschliessen" },
  { von: "laufend", nach: "pausiert", wer: ["admin"], knopf: "Pausieren" },
  { von: "pausiert", nach: "laufend", wer: ["admin"], knopf: "Weiterführen" },
  { von: "abgeschlossen", nach: "laufend", wer: ["admin"], knopf: "Wieder öffnen" },
  { von: "abgelehnt", nach: "anfrage", wer: ["admin"], knopf: "Nochmals prüfen" },
  { von: "geschlossen", nach: "anfrage", wer: ["admin"], knopf: "Wieder öffnen" },
];

const TABELLEN = ["projekte", "termine", "dokumente", "freigaben", "nachrichten", "verlauf"];

const txt = (v, max) => String(v == null ? "" : v).replace(/\r\n/g, "\n").trim().slice(0, max);
// Einzeilige Felder (landen auch in Mail-Betreffzeilen)
const zeile = (v, max) => txt(String(v == null ? "" : v).replace(/\s+/g, " "), max);
const liste = (v) => { try { const a = JSON.parse(v || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
const name = (mail) => cleanName("", mail);
const dateiname = (key) => String(key || "").split("/").pop();
const istDatum = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T00:00:00Z")) && new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;

class Fehler extends Error {
  constructor(status, text) { super(text); this.status = status; }
}

function mails(v, was) {
  const roh = Array.isArray(v) ? v : String(v || "").split(/[\s,;]+/);
  const aus = [];
  for (const m of roh) {
    if (!String(m).trim()) continue;
    const e = normEmail(m);
    if (!e) throw new Fehler(400, `${was}: «${String(m).slice(0, 80)}» ist keine gültige E-Mail-Adresse.`);
    if (!aus.includes(e)) aus.push(e);
  }
  if (aus.length > 20) throw new Fehler(400, `${was}: höchstens 20 Adressen.`);
  return aus;
}

function preis(v) {
  if (v === "" || v == null) return null;
  const n = Number(String(v).replace(/['’\s]/g, ""));
  if (!Number.isInteger(n) || n < 0 || n > 100000000) throw new Fehler(400, "Richtpreis bitte als ganze Frankenzahl eingeben, zum Beispiel 12000.");
  return n;
}

export function rolleFuer(p, { email, admin, isMitarbeiter }) {
  const e = String(email || "").toLowerCase();
  if (admin) return "admin";
  if (isMitarbeiter && liste(p.team).includes(e)) return "team";
  if (p.kunde_email === e || liste(p.kontakte).includes(e)) return "kunde";
  return null;
}

// Alle Tabellen fuer die taegliche Sicherung (src/backup.js)
export async function sichereProjekte(env) {
  if (!env.DB) return null;
  const aus = {};
  for (const t of TABELLEN) aus[t] = (await env.DB.prepare(`SELECT * FROM ${t}`).all()).results;
  return aus;
}

function freigabeSicht(f) {
  return {
    id: f.id, titel: f.titel, text: f.text, dokumentId: f.dokument_id, datei: f.datei_name, status: f.status, am: f.am,
    entschiedenVon: f.entschieden_von ? name(f.entschieden_von) : "", entschiedenAm: f.entschieden_am, kommentar: f.kommentar,
  };
}

function kundenSicht(p, teile) {
  return {
    id: p.id, nummer: p.nummer, titel: p.titel, firma: p.firma, beschreibung: p.beschreibung,
    leitung: p.leitung ? name(p.leitung) : "",
    status: p.status, statusText: STATUS_KUNDE[p.status], geaendertAm: p.geaendert_am,
    preis: p.preis_gezeigt_am ? { von: p.preis_von, bis: p.preis_bis, text: p.preis_text } : null,
    termine: teile.termine.filter((t) => t.sichtbar).map((t) => ({ id: t.id, titel: t.titel, datum: t.datum, erledigt: !!t.erledigt })),
    dokumente: teile.dokumente.map((d) => ({ id: d.id, name: dateiname(d.datei_key), am: d.am })),
    freigaben: teile.freigaben.filter((f) => f.status !== "zurueckgezogen").map(freigabeSicht),
    nachrichten: teile.nachrichten.filter((n) => !n.intern).map((n) => ({ id: n.id, von: name(n.von), seite: n.seite, text: n.text, am: n.am })),
    verlauf: teile.verlauf.filter((v) => v.sichtbar).map((v) => ({ am: v.am, von: name(v.von), text: v.text })),
  };
}

function interneSicht(p, teile, rolle) {
  const s = kundenSicht(p, teile);
  s.statusText = STATUS[p.status];
  s.kundeEmail = p.kunde_email;
  s.kontakte = liste(p.kontakte);
  s.team = liste(p.team).map((m) => ({ email: m, name: name(m) }));
  s.leitungEmail = p.leitung;
  s.notizIntern = p.notiz_intern;
  s.version = p.version;
  s.termine = teile.termine.map((t) => ({ id: t.id, titel: t.titel, datum: t.datum, erledigt: !!t.erledigt, sichtbar: !!t.sichtbar }));
  s.freigaben = teile.freigaben.map(freigabeSicht);
  s.nachrichten = teile.nachrichten.map((n) => ({ id: n.id, von: name(n.von), seite: n.seite, text: n.text, am: n.am, intern: !!n.intern }));
  s.verlauf = teile.verlauf.map((v) => ({ am: v.am, von: name(v.von), text: v.text }));
  // Preise sieht intern nur die Geschaeftsleitung
  s.preis = rolle === "admin" ? { von: p.preis_von, bis: p.preis_bis, text: p.preis_text, gezeigtAm: p.preis_gezeigt_am } : null;
  return s;
}

export async function handleProjekte(ctx) {
  const { url, env, json } = ctx;
  if (url.pathname !== "/api/projekte" && !url.pathname.startsWith("/api/projekte/")) return null;
  if (!env.DB) return json({ error: "Die Projekt-Datenbank ist nicht eingerichtet." }, 503);
  try {
    return await verarbeite(ctx);
  } catch (e) {
    if (e instanceof Fehler) return json({ error: e.message }, e.status);
    console.error("Projekte:", e);
    return json({ error: "Das hat nicht geklappt. Bitte nochmals versuchen." }, 500);
  }
}

async function verarbeite(ctx) {
  const { request, url, env, admin, isMitarbeiter, mitarbeiter, json, logActivity, sendMail, notify, addAccess, fileEtag, fileResponse, isSafeKey } = ctx;
  const email = ctx.email.trim().toLowerCase();
  const db = env.DB;
  const weg = url.pathname.slice("/api/projekte".length);
  const jetzt = new Date().toISOString();
  const ich = { email, admin, isMitarbeiter };

  const verlauf = (pid, text, sichtbar) =>
    db.prepare("INSERT INTO verlauf (id, projekt_id, am, von, text, sichtbar) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(), pid, jetzt, email, text, sichtbar ? 1 : 0);
  const beruehrt = (pid) => db.prepare("UPDATE projekte SET geaendert_am = ? WHERE id = ?").bind(jetzt, pid);

  async function lade(id, erlaubt) {
    const p = id && (await db.prepare("SELECT * FROM projekte WHERE id = ?").bind(String(id)).first());
    const rolle = p && rolleFuer(p, ich);
    if (!rolle) throw new Fehler(404, "Projekt nicht gefunden.");
    if (erlaubt && !erlaubt.includes(rolle)) throw new Fehler(403, "Dafür fehlt die Berechtigung.");
    return { p, rolle };
  }

  async function detail(p, rolle) {
    const hole = (t, ordnung) => db.prepare(`SELECT * FROM ${t} WHERE projekt_id = ? ORDER BY ${ordnung}`).bind(p.id);
    const [termine, dokumente, freigaben, nachrichten, eintraege] = (
      await db.batch([
        hole("termine", "datum IS NULL, datum, titel"), hole("dokumente", "am"), hole("freigaben", "am DESC"),
        hole("nachrichten", "am, rowid"), hole("verlauf", "am DESC, rowid DESC"),
      ])
    ).map((r) => r.results);
    const teile = { termine, dokumente, freigaben, nachrichten, verlauf: eintraege };
    const projekt = rolle === "kunde" ? kundenSicht(p, teile) : interneSicht(p, teile, rolle);
    // Der Dateischluessel oeffnet den 3D-Viewer, der nur im eigenen Ordner liest: also nicht fuer weitere Kontakte.
    if (admin || email === p.kunde_email) projekt.dokumente.forEach((d, i) => { d.key = dokumente[i].datei_key; });
    projekt.rolle = rolle;
    projekt.schritte = WECHSEL.filter((w) => w.von === p.status && w.wer.includes(rolle))
      .map((w) => ({ nach: w.nach, knopf: (rolle === "admin" && w.knopfAdmin) || w.knopf }));
    return projekt;
  }

  async function antwort(id, extra = {}) {
    const { p, rolle } = await lade(id);
    return json({ projekt: await detail(p, rolle), ...extra });
  }

  // ?projekt= statt #: der Teil hinter # geht beim Umweg ueber die Anmeldung verloren.
  const link = (id) => `https://${env.PORTAL_HOSTNAME}/portal?projekt=${id}`;
  const gruss = "Sie melden sich mit Ihrer E-Mail-Adresse an und erhalten einen Code, ein Passwort brauchen Sie nicht.\n\nFreundliche Grüsse\nAlta Engineering AG";
  const anKunde = (p, betreff, text) =>
    sendMail(env, {
      to: [p.kunde_email, ...liste(p.kontakte)],
      replyTo: p.leitung || notify[0],
      subject: `${p.nummer} ${p.titel}: ${betreff}`,
      text: `Guten Tag\n\n${text}\n\nIm Kundenportal ansehen: ${link(p.id)}\n${gruss}`,
    });
  const anAlta = (p, betreff, text) =>
    sendMail(env, {
      to: [...new Set([...notify, ...(p.leitung ? [p.leitung] : [])])],
      replyTo: email,
      subject: `${p.nummer} ${p.titel}: ${betreff}`,
      text: `${text}\n\nÖffnen: ${link(p.id)}`,
    });

  // ---------- Lesen ----------
  if (request.method === "GET" && weg === "") {
    const alle = (await db.prepare(
      `SELECT p.*,
        (SELECT COUNT(*) FROM freigaben f WHERE f.projekt_id = p.id AND f.status = 'offen') AS offene_freigaben,
        (SELECT MIN(datum) FROM termine t WHERE t.projekt_id = p.id AND t.erledigt = 0) AS termin_intern,
        (SELECT MIN(datum) FROM termine t WHERE t.projekt_id = p.id AND t.erledigt = 0 AND t.sichtbar = 1) AS termin_kunde,
        (SELECT seite FROM nachrichten n WHERE n.projekt_id = p.id AND n.intern = 0 ORDER BY am DESC, rowid DESC LIMIT 1) AS letzte_seite
       FROM projekte p ORDER BY p.geaendert_am DESC`,
    ).all()).results;
    const projekte = [];
    for (const p of alle) {
      const rolle = rolleFuer(p, ich);
      if (!rolle) continue;
      const kunde = rolle === "kunde";
      const fertig = ["abgeschlossen", "geschlossen", "abgelehnt"].includes(p.status);
      const neueNachricht = !kunde && !fertig && p.letzte_seite === "kunde";
      // Was liegt bei mir? Kunde: Richtpreis oder Freigabe. Admin: neue Anfrage, Zusage, unbeantwortete Nachricht.
      const zuTun = kunde ? p.status === "richtpreis" || p.offene_freigaben > 0 : rolle === "admin" && (["anfrage", "beauftragt"].includes(p.status) || neueNachricht);
      projekte.push({
        id: p.id, nummer: p.nummer, titel: p.titel, firma: p.firma, status: p.status,
        statusText: (kunde ? STATUS_KUNDE : STATUS)[p.status], leitung: p.leitung ? name(p.leitung) : "",
        geaendertAm: p.geaendert_am, offeneFreigaben: p.offene_freigaben,
        naechsterTermin: kunde ? p.termin_kunde : p.termin_intern, neueNachricht, zuTun, fertig,
      });
    }
    return json({
      projekte,
      rolle: admin ? "admin" : isMitarbeiter ? "team" : "kunde",
      mitarbeiter: admin ? mitarbeiter.map((m) => ({ email: m, name: name(m) })) : undefined,
    });
  }

  if (request.method === "GET" && weg === "/detail") {
    const { p, rolle } = await lade(url.searchParams.get("id"));
    const vorschau = rolle === "admin" && url.searchParams.get("als") === "kunde";
    const projekt = await detail(p, vorschau ? "kunde" : rolle);
    if (vorschau) projekt.vorschau = true;
    return json({ projekt });
  }

  if (request.method === "GET" && weg === "/datei") {
    const { p } = await lade(url.searchParams.get("id"));
    const d = await db.prepare("SELECT * FROM dokumente WHERE id = ? AND projekt_id = ?").bind(url.searchParams.get("dok") || "", p.id).first();
    if (!d) throw new Fehler(404, "Datei nicht gefunden.");
    return fileResponse(d.datei_key);
  }

  if (request.method === "DELETE" && weg === "") {
    const { p } = await lade(url.searchParams.get("id"), ["admin"]);
    await db.batch([
      ...TABELLEN.slice(1).map((t) => db.prepare(`DELETE FROM ${t} WHERE projekt_id = ?`).bind(p.id)),
      db.prepare("DELETE FROM projekte WHERE id = ?").bind(p.id),
    ]);
    await logActivity(env, { email, action: "Projekt gelöscht", detail: `${p.nummer} ${p.titel}` });
    return json({ ok: true });
  }

  if (request.method !== "POST") throw new Fehler(405, "Methode nicht erlaubt.");
  // Nur JSON: so kann keine fremde Website im Namen der angemeldeten Person ein Formular abschicken.
  if (!/^application\/json/i.test(request.headers.get("Content-Type") || "")) throw new Fehler(415, "Nur JSON.");
  const b = (await request.json().catch(() => null)) || {};

  // ---------- Anlegen: Admin legt ein Projekt an, Kunde stellt eine Anfrage ----------
  if (weg === "/neu") {
    if (!admin && isMitarbeiter) throw new Fehler(403, "Projekte legt die Geschäftsleitung an.");
    const titel = zeile(b.titel, 150);
    const beschreibung = txt(b.beschreibung, 5000);
    const firma = zeile(b.firma, 150);
    if (titel.length < 3) throw new Fehler(400, "Bitte einen Titel eingeben.");
    let kunde = email, kontakte = [], leitung = "", inqId = null;
    if (admin) {
      kunde = normEmail(b.kundeEmail);
      if (!kunde) throw new Fehler(400, "Bitte die E-Mail-Adresse des Kunden eingeben.");
      kontakte = mails(b.kontakte, "Weitere Kontakte").filter((k) => k !== kunde);
      leitung = email;
      if (b.inqId) {
        inqId = String(b.inqId);
        if (!(await env.REQUESTS.get("inq:" + inqId))) throw new Fehler(404, "Website-Anfrage nicht gefunden.");
        if (await db.prepare("SELECT 1 AS x FROM projekte WHERE inq_id = ?").bind(inqId).first()) throw new Fehler(409, "Aus dieser Anfrage gibt es schon ein Projekt.");
      }
    } else {
      if (beschreibung.length < 10) throw new Fehler(400, "Bitte kurz beschreiben, worum es geht.");
      const heute = await db.prepare("SELECT COUNT(*) AS n FROM projekte WHERE erstellt_von = ? AND erstellt_am > ?").bind(email, new Date(Date.now() - 86400000).toISOString()).first();
      if (heute.n >= 10) throw new Fehler(429, "Heute sind schon viele Anfragen eingegangen. Bitte melden Sie sich direkt bei uns.");
    }
    const id = crypto.randomUUID();
    const jahr = jetzt.slice(0, 4);
    for (let versuch = 0; ; versuch++) {
      const letzte = await db.prepare("SELECT MAX(CAST(substr(nummer, 8) AS INTEGER)) AS n FROM projekte WHERE nummer LIKE ?").bind(`P-${jahr}-%`).first();
      const nummer = `P-${jahr}-${String((letzte.n || 0) + 1).padStart(3, "0")}`;
      try {
        await db.batch([
          db.prepare("INSERT INTO projekte (id, nummer, titel, firma, kunde_email, kontakte, leitung, beschreibung, inq_id, erstellt_von, erstellt_am, geaendert_am) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
            .bind(id, nummer, titel, firma, kunde, JSON.stringify(kontakte), leitung, beschreibung, inqId, email, jetzt, jetzt),
          verlauf(id, admin ? "Projekt angelegt" : "Anfrage gestellt", true),
        ]);
        break;
      } catch (e) {
        // Zwei gleichzeitige Anlagen: die Nummer ist vergeben, naechste nehmen.
        if (versuch >= 4 || !/UNIQUE/i.test(String(e && e.message))) throw e;
      }
    }
    const { p } = await lade(id);
    if (inqId) {
      const inq = JSON.parse(await env.REQUESTS.get("inq:" + inqId));
      Object.assign(inq, { status: "erledigt", handledBy: email, handledAt: jetzt, projekt: p.nummer });
      await env.REQUESTS.put("inq:" + inqId, JSON.stringify(inq));
    }
    await logActivity(env, { email, action: admin ? "Projekt angelegt" : "Projektanfrage gestellt", detail: `${p.nummer} ${titel}` });
    if (!admin) await anAlta(p, "neue Anfrage im Portal", `${name(email)} (${email}${firma ? ", " + firma : ""}) hat im Kundenportal eine Anfrage gestellt.\n\n${beschreibung}`);
    return antwort(id);
  }

  const { p, rolle } = await lade(b.id);
  const nur = (...r) => { if (!r.includes(rolle)) throw new Fehler(403, "Dafür fehlt die Berechtigung."); };

  if (weg === "/aendern") {
    nur("admin");
    const titel = zeile(b.titel, 150);
    if (titel.length < 3) throw new Fehler(400, "Bitte einen Titel eingeben.");
    const kontakte = mails(b.kontakte, "Weitere Kontakte").filter((k) => k !== p.kunde_email);
    const team = mails(b.team, "Team");
    if (team.some((t) => !mitarbeiter.includes(t))) throw new Fehler(400, "Im Team können nur Mitarbeitende von Alta sein.");
    const leitung = b.leitung ? normEmail(b.leitung) : "";
    if (leitung && !mitarbeiter.includes(leitung)) throw new Fehler(400, "Die Projektleitung muss bei Alta arbeiten.");
    const von = preis(b.preisVon), bis = preis(b.preisBis), preisText = txt(b.preisText, 2000);
    if (von != null && bis != null && von > bis) throw new Fehler(400, "Beim Richtpreis ist «von» grösser als «bis».");
    const preisNeu = von !== p.preis_von || bis !== p.preis_bis || preisText !== p.preis_text;
    // Was der Kunde gesehen oder zugesagt hat, aendert sich nicht mehr unter ihm.
    if (preisNeu && p.status !== "anfrage") throw new Fehler(409, "Der Richtpreis lässt sich nur im Status «In Prüfung» ändern. Liegt er beim Kunden, zuerst zurückziehen.");
    // Jeder Statuswechsel erhoeht die Version, die Pruefung hier deckt also auch den Status ab.
    const r = await db.prepare("UPDATE projekte SET titel=?, firma=?, kontakte=?, team=?, leitung=?, beschreibung=?, notiz_intern=?, preis_von=?, preis_bis=?, preis_text=?, version=version+1, geaendert_am=? WHERE id=? AND version=? AND status=?")
      .bind(titel, zeile(b.firma, 150), JSON.stringify(kontakte), JSON.stringify(team), leitung, txt(b.beschreibung, 5000), txt(b.notizIntern, 5000), von, bis, preisText, jetzt, p.id, Number(b.version) || 0, p.status).run();
    if (!r.meta.changes) throw new Fehler(409, "Das Projekt wurde inzwischen geändert. Bitte neu laden und die Änderung nochmals eintragen.");
    await verlauf(p.id, preisNeu ? "Angaben und Richtpreis bearbeitet" : "Angaben bearbeitet", false).run();
    return antwort(p.id);
  }

  if (weg === "/status") {
    const w = WECHSEL.find((x) => x.von === p.status && x.nach === b.nach);
    if (!w || b.von !== p.status) throw new Fehler(409, "Der Stand hat sich geändert. Bitte neu laden.");
    nur(...w.wer);
    if (w.preis && (p.preis_von == null || p.preis_bis == null)) throw new Fehler(400, "Bitte zuerst unter «Angaben» den Richtpreis von und bis eintragen und speichern.");
    const grund = txt(b.grund, 1000);
    if (rolle === "kunde" && b.nach === "abgelehnt" && grund.length < 3) throw new Fehler(400, "Bitte kurz angeben, warum es nicht passt.");
    const gezeigt = b.nach === "richtpreis" ? jetzt : b.nach === "anfrage" ? null : p.preis_gezeigt_am;
    const text = {
      richtpreis: "Richtpreis vorgelegt",
      beauftragt: rolle === "kunde" ? "Auf Basis des Richtpreises beauftragt" : "Zusage des Kunden zum Richtpreis eingetragen",
      abgelehnt: rolle === "kunde" ? "Richtpreis abgelehnt" : "Absage des Kunden zum Richtpreis eingetragen",
      laufend: { abgeschlossen: "Projekt wieder geöffnet", pausiert: "Projekt wird weitergeführt" }[p.status] || "Projekt gestartet",
      pausiert: "Projekt pausiert",
      abgeschlossen: "Projekt abgeschlossen",
      geschlossen: "Nicht weiterverfolgt",
      anfrage: p.status === "richtpreis" ? "Richtpreis zurückgezogen" : "Wieder in Prüfung",
    }[b.nach];
    // Version mitpruefen: aendert jemand gleichzeitig den Richtpreis, wird nicht ein anderer Betrag vorgelegt.
    const r = await db.prepare("UPDATE projekte SET status=?, preis_gezeigt_am=?, version=version+1, geaendert_am=? WHERE id=? AND status=? AND version=?")
      .bind(b.nach, gezeigt, jetzt, p.id, p.status, p.version).run();
    if (!r.meta.changes) throw new Fehler(409, "Der Stand hat sich geändert. Bitte neu laden.");
    await verlauf(p.id, text + (rolle === "kunde" && grund ? ": " + grund : ""), true).run();
    await logActivity(env, { email, action: "Projektstatus: " + STATUS[b.nach], detail: `${p.nummer} ${p.titel}` });
    let mail;
    if (rolle === "kunde") mail = await anAlta(p, text, `${name(email)} (${email}): ${text}.${grund ? "\n\nBegründung: " + grund : ""}`);
    else if (b.mail === true) mail = await anKunde(p, STATUS_KUNDE[b.nach], b.nach === "richtpreis" ? "zu Ihrer Anfrage liegt ein Richtpreis bereit." : `der Stand Ihres Projekts hat sich geändert: ${STATUS_KUNDE[b.nach]}.`);
    return antwort(p.id, { mail });
  }

  if (weg === "/termin") {
    nur("admin", "team");
    const alt = b.terminId && (await db.prepare("SELECT * FROM termine WHERE id=? AND projekt_id=?").bind(String(b.terminId), p.id).first());
    if (b.terminId && !alt) throw new Fehler(404, "Termin nicht gefunden.");
    if (rolle === "team" && alt && alt.sichtbar) throw new Fehler(403, "Diesen Termin sieht der Kunde, ändern kann ihn nur die Geschäftsleitung.");
    if (b.loeschen) {
      if (!alt) throw new Fehler(404, "Termin nicht gefunden.");
      await db.batch([db.prepare("DELETE FROM termine WHERE id=?").bind(alt.id), verlauf(p.id, "Termin gelöscht: " + alt.titel, false), beruehrt(p.id)]);
      return antwort(p.id);
    }
    const titel = b.titel === undefined && alt ? alt.titel : zeile(b.titel, 200);
    const datum = b.datum === undefined && alt ? alt.datum : b.datum || null;
    if (!titel) throw new Fehler(400, "Bitte eine Bezeichnung eingeben.");
    if (datum && !istDatum(String(datum))) throw new Fehler(400, "Das Datum ist ungültig.");
    const flagge = (neu, alter) => (neu === undefined ? (alt ? alter : 0) : neu ? 1 : 0);
    const erledigt = flagge(b.erledigt, alt && alt.erledigt);
    const sichtbar = rolle === "admin" ? flagge(b.sichtbar, alt && alt.sichtbar) : 0;
    const text = !alt ? "Termin erfasst: " : erledigt && !alt.erledigt ? "Termin erledigt: " : "Termin geändert: ";
    await db.batch([
      alt
        ? db.prepare("UPDATE termine SET titel=?, datum=?, erledigt=?, sichtbar=? WHERE id=?").bind(titel, datum, erledigt, sichtbar, alt.id)
        : db.prepare("INSERT INTO termine (id, projekt_id, titel, datum, erledigt, sichtbar) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(), p.id, titel, datum, erledigt, sichtbar),
      verlauf(p.id, text + titel, sichtbar),
      beruehrt(p.id),
    ]);
    return antwort(p.id);
  }

  if (weg === "/dokument") {
    nur("admin");
    if (b.dokumentId) {
      const d = await db.prepare("SELECT * FROM dokumente WHERE id=? AND projekt_id=?").bind(String(b.dokumentId), p.id).first();
      if (!d) throw new Fehler(404, "Dokument nicht gefunden.");
      if (await db.prepare("SELECT 1 AS x FROM freigaben WHERE dokument_id=? AND status='offen'").bind(d.id).first()) throw new Fehler(409, "Zu diesem Dokument ist eine Freigabe offen. Bitte zuerst die Freigabe zurückziehen.");
      await db.batch([db.prepare("DELETE FROM dokumente WHERE id=?").bind(d.id), verlauf(p.id, "Dokument aus dem Projekt entfernt: " + dateiname(d.datei_key), true), beruehrt(p.id)]);
      return antwort(p.id);
    }
    const key = String(b.key || "");
    if (!isSafeKey(key) || !key.startsWith(p.kunde_email + "/")) throw new Fehler(400, "Es können nur Dateien aus dem Ordner dieses Kunden verknüpft werden.");
    if (!(await fileEtag(key))) throw new Fehler(404, "Datei nicht gefunden.");
    const r = await db.prepare("INSERT OR IGNORE INTO dokumente (id, projekt_id, datei_key, von, am) VALUES (?,?,?,?,?)").bind(crypto.randomUUID(), p.id, key, email, jetzt).run();
    if (r.meta.changes) await db.batch([verlauf(p.id, "Dokument hinzugefügt: " + dateiname(key), true), beruehrt(p.id)]);
    return antwort(p.id);
  }

  if (weg === "/freigabe") {
    nur("admin");
    const titel = zeile(b.titel, 200);
    if (titel.length < 3) throw new Fehler(400, "Bitte angeben, was freigegeben werden soll.");
    let d = null, etag = "";
    if (b.dokumentId) {
      d = await db.prepare("SELECT * FROM dokumente WHERE id=? AND projekt_id=?").bind(String(b.dokumentId), p.id).first();
      if (!d) throw new Fehler(404, "Dokument nicht gefunden.");
      etag = await fileEtag(d.datei_key);
      if (!etag) throw new Fehler(404, "Die Datei gibt es im Kundenordner nicht mehr.");
    }
    await db.batch([
      db.prepare("INSERT INTO freigaben (id, projekt_id, titel, text, dokument_id, datei_name, datei_etag, von, am) VALUES (?,?,?,?,?,?,?,?,?)")
        .bind(crypto.randomUUID(), p.id, titel, txt(b.text, 2000), d ? d.id : null, d ? dateiname(d.datei_key) : "", etag, email, jetzt),
      verlauf(p.id, "Freigabe angefragt: " + titel, true),
      beruehrt(p.id),
    ]);
    const mail = b.mail === true ? await anKunde(p, "Ihre Freigabe ist gefragt", `wir bitten Sie um eine Freigabe: ${titel}`) : undefined;
    return antwort(p.id, { mail });
  }

  if (weg === "/freigabe-zurueck" || weg === "/freigabe-entscheid") {
    const zurueck = weg === "/freigabe-zurueck";
    nur(zurueck ? "admin" : "kunde");
    const f = await db.prepare("SELECT * FROM freigaben WHERE id=? AND projekt_id=?").bind(String(b.freigabeId || ""), p.id).first();
    if (!f) throw new Fehler(404, "Freigabe nicht gefunden.");
    if (f.status !== "offen") throw new Fehler(409, "Über diese Freigabe ist schon entschieden.");
    const kommentar = txt(b.kommentar, 2000);
    let neu = "zurueckgezogen";
    if (!zurueck) {
      if (typeof b.ja !== "boolean") throw new Fehler(400, "Entscheid fehlt.");
      if (!b.ja && kommentar.length < 3) throw new Fehler(400, "Bitte kurz angeben, was geändert werden soll.");
      neu = b.ja ? "freigegeben" : "abgelehnt";
      if (b.ja && f.dokument_id) {
        const d = await db.prepare("SELECT * FROM dokumente WHERE id=? AND projekt_id=?").bind(f.dokument_id, p.id).first();
        const etag = d && (await fileEtag(d.datei_key));
        if (!etag || etag !== f.datei_etag) throw new Fehler(409, "Die Datei wurde seit der Anfrage geändert oder gelöscht. Bitte melden Sie sich bei uns, wir legen die Freigabe neu vor.");
      }
    }
    const r = await db.prepare("UPDATE freigaben SET status=?, entschieden_von=?, entschieden_am=?, kommentar=? WHERE id=? AND status='offen'").bind(neu, email, jetzt, kommentar, f.id).run();
    if (!r.meta.changes) throw new Fehler(409, "Über diese Freigabe ist schon entschieden.");
    const text = { freigegeben: "Freigegeben", abgelehnt: "Nicht freigegeben", zurueckgezogen: "Freigabe-Anfrage zurückgezogen" }[neu];
    await db.batch([verlauf(p.id, `${text}: ${f.titel}${kommentar ? " (" + kommentar + ")" : ""}`, true), beruehrt(p.id)]);
    let mail;
    if (!zurueck) {
      await logActivity(env, { email, action: "Projekt: " + text, detail: `${p.nummer}: ${f.titel}` });
      mail = await anAlta(p, `${text}: ${f.titel}`, `${name(email)} (${email}) hat entschieden: ${text}.\n\n${f.titel}${f.datei_name ? "\nDatei: " + f.datei_name : ""}${kommentar ? "\nKommentar: " + kommentar : ""}`);
    }
    return antwort(p.id, { mail });
  }

  if (weg === "/nachricht") {
    const text = txt(b.text, 5000);
    if (!text) throw new Fehler(400, "Bitte eine Nachricht eingeben.");
    // Im Zweifel intern: nur ein Admin kann ausdruecklich an den Kunden schreiben.
    const intern = rolle === "kunde" || (rolle === "admin" && b.anKunde === true) ? 0 : 1;
    await db.batch([
      db.prepare("INSERT INTO nachrichten (id, projekt_id, von, seite, intern, text, am) VALUES (?,?,?,?,?,?,?)").bind(crypto.randomUUID(), p.id, email, rolle === "kunde" ? "kunde" : "alta", intern, text, jetzt),
      beruehrt(p.id),
    ]);
    let mail;
    if (rolle === "kunde") mail = await anAlta(p, "neue Nachricht", `${name(email)} (${email}) schreibt:\n\n${text}`);
    else if (!intern && b.mail === true) mail = await anKunde(p, "neue Nachricht", `${name(email)} von Alta Engineering schreibt Ihnen:\n\n${text}`);
    return antwort(p.id, { mail });
  }

  if (weg === "/einladen") {
    nur("admin");
    const wer = normEmail(b.email);
    if (!wer || (wer !== p.kunde_email && !liste(p.kontakte).includes(wer))) throw new Fehler(400, "Diese Adresse gehört nicht zum Projekt. Bitte zuerst als Kontakt speichern.");
    await addAccess(env, wer);
    await verlauf(p.id, "Portalzugang freigeschaltet: " + wer, false).run();
    await logActivity(env, { email, action: "Portalzugang für Projekt freigeschaltet", detail: `${p.nummer}: ${wer}` });
    const mail = await sendMail(env, {
      to: [wer],
      replyTo: p.leitung || notify[0],
      subject: `Ihr Zugang zum Kundenportal von Alta Engineering: ${p.titel}`,
      text: `Guten Tag\n\nzu Ihrem Projekt «${p.titel}» (${p.nummer}) haben Sie Zugang zu unserem Kundenportal. Dort sehen Sie den Stand, Termine und Unterlagen und können uns schreiben.\n\nAnmelden: ${link(p.id)}\n${gruss}`,
    });
    return antwort(p.id, { mail });
  }

  throw new Fehler(404, "Unbekannter Endpunkt.");
}
