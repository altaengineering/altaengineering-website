// Daten und Regeln der Demo. Alles läuft im Browser und bleibt in localStorage.
// In einer echten Fassung prüft ein Server Rollen und Kundentrennung; hier wird das nur nachgebildet.
import { darf, RECHTE, ROLLEN, UEBERGAENGE, STATUS_INTERN, STATUS_KUNDE, PREIS_SICHTBAR, FLAGS } from './regeln.js?v=4';

const SCHLUESSEL = 'demo-kundenportal-projekte-v2';
const ROLLE_SCHLUESSEL = 'demo-kundenportal-projekte-rolle';
const PL = 'projektleitung';
const MAX_VERSUCHE = 3;
const ADAPTER = {
  erp: { flag: 'adapter_erp', aktion: 'projekt.anlegen' },
  zeiterfassung: { flag: 'adapter_zeiterfassung', aktion: 'projekt.anlegen' },
  dokumente: { flag: 'adapter_dokumente', aktion: 'projektablage.anlegen' },
  benachrichtigung: { flag: 'adapter_benachrichtigung', aktion: 'kunde.informieren' },
};
const fehler = (status, t) => Object.assign(new Error(t), { status });
const nichtGefunden = () => fehler(404, 'Nicht gefunden.');

const pad = (n, l = 2) => String(n).padStart(l, '0');
const datumLokal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const heute = () => datumLokal(new Date());
function plusTage(iso, tage) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + tage);
  return datumLokal(d);
}
const istDatum = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && plusTage(s, 0) === s;
function text(v, name, pflicht = false) {
  const t = String(v ?? '').trim();
  if (pflicht && !t) throw fehler(400, `${name} fehlt.`);
  if (t.length > 4000) throw fehler(400, `${name} ist zu lang.`);
  return t;
}

const BENUTZER = [
  { id: 'kunde-a', name: 'Anna Muster', rolle: 'kunde', kunde_id: 1 },
  { id: 'kunde-b', name: 'Beat Beispiel', rolle: 'kunde', kunde_id: 2 },
  { id: 'projektleitung', name: 'Projektleitung', rolle: PL, kunde_id: null },
  { id: 'team', name: 'Engineering-Team', rolle: 'engineering_team', kunde_id: null },
  { id: 'admin', name: 'Administration', rolle: 'admin', kunde_id: null },
];
const KUNDEN = { 1: { name: 'Muster Fördertechnik AG', ort: 'Musterort' }, 2: { name: 'Beispiel Anlagenbau GmbH', ort: 'Beispielort' } };
const nameVon = (id) => (id === 'system' ? 'System' : BENUTZER.find((b) => b.id === id)?.name ?? id);

let db = null;
function sichere() {
  try { localStorage.setItem(SCHLUESSEL, JSON.stringify(db)); } catch { /* ohne Speicher läuft die Demo bis zum Neuladen */ }
}

async function hash(z) {
  const bytes = new TextEncoder().encode(JSON.stringify([z.vorher, z.zeit, z.akteur, z.aktion, z.objekt]));
  const h = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function audit(akteur, aktion, objekt) {
  const z = { id: db.audit.length + 1, vorher: db.audit.at(-1)?.hash ?? 'anfang', zeit: new Date().toISOString(), akteur, aktion, objekt };
  z.hash = await hash(z);
  db.audit.push(z);
}
async function pruefeKette() {
  let vorher = 'anfang', n = 0;
  for (const z of db.audit) {
    if (z.vorher !== vorher || z.hash !== await hash(z)) return { ok: false, eintraege: n, bruchBei: z.id };
    vorher = z.hash; n++;
  }
  return { ok: true, eintraege: n };
}

const naechsteId = () => ++db.zaehler;
const schalter = (name) => db.schalter[name] ?? (name === 'stopp' ? false : FLAGS[name].standard);
function verlange(b, recht) {
  if (!b) throw fehler(401, 'Bitte zuerst eine Rolle wählen.');
  if (!darf(b.rolle, recht)) throw fehler(403, 'Dafür fehlt dieser Rolle die Berechtigung.');
}
function lade(b, id) {
  if (!b) throw fehler(401, 'Bitte zuerst eine Rolle wählen.');
  const v = db.vorgaenge.find((x) => x.id === id && (b.rolle !== 'kunde' || x.kunde_id === b.kunde_id));
  if (!v) throw nichtGefunden();
  return v;
}
function ladeKind(b, feld, id) {
  if (!b) throw fehler(401, 'Bitte zuerst eine Rolle wählen.');
  for (const v of db.vorgaenge) {
    const k = v[feld].find((x) => x.id === id);
    if (k) return { kind: k, vorgang: lade(b, v.id) };
  }
  throw nichtGefunden();
}

const vomKunden = (n) => BENUTZER.find((b) => b.id === n.autor)?.rolle === 'kunde';
function erlaubteUebergaenge(b, v) {
  return UEBERGAENGE
    .filter((u) => u.von === v.status && u.rollen.includes(b.rolle) && (!u.flag || schalter(u.flag)))
    .map(({ nach, knopf, grund = null }) => ({ nach, knopf, grund }));
}
const nachDatum = (xs) => [...xs].sort((a, b) => a.datum.localeCompare(b.datum) || a.id - b.id);
function sicht(b, v) {
  if (b.rolle === 'kunde') {
    const preis = PREIS_SICHTBAR.includes(v.status) && schalter('richtpreis_fuer_kunden') && v.preis_von != null
      ? { von: v.preis_von, bis: v.preis_bis, gueltigBis: v.preis_gueltig_bis, annahmen: v.preis_annahmen } : null;
    return {
      id: v.id, nr: v.nr, titel: v.titel, beschreibung: v.beschreibung, erstellt: v.erstellt, bild: v.bild,
      status: v.status === 'richtpreis_entwurf' ? 'in_pruefung' : v.status,
      statusText: STATUS_KUNDE[v.status], hinweis: v.status === 'rueckfrage' ? v.kundenhinweis : '',
      richtpreis: preis, aktionen: erlaubteUebergaenge(b, v),
      eintraege: nachDatum(v.eintraege.filter((e) => e.sichtbar)).map(({ art, titel, datum, erledigt }) => ({ art, titel, datum, erledigt })),
      freigaben: structuredClone(v.freigaben.filter((f) => f.status !== 'entwurf')),
      nachrichten: v.nachrichten.filter((n) => !n.intern).map((n) => ({ text: n.text, zeit: n.zeit, autor: nameVon(n.autor), kunde: vomKunden(n) })),
    };
  }
  return {
    ...structuredClone(v), statusText: STATUS_INTERN[v.status], kunde: KUNDEN[v.kunde_id],
    aktionen: erlaubteUebergaenge(b, v), eintraege: nachDatum(structuredClone(v.eintraege)),
    nachrichten: v.nachrichten.map((n) => ({ ...n, autor: nameVon(n.autor), kunde: vomKunden(n) })),
    nachfassen: structuredClone(v.nachfassen).sort((x, y) => (y.status === 'offen') - (x.status === 'offen') || x.faellig.localeCompare(y.faellig)),
    historie: [...v.historie].reverse().map((h) => ({ ...h, wer: nameVon(h.wer), text: STATUS_INTERN[h.nach] })),
  };
}

function liste(b) {
  if (b.rolle === 'kunde') {
    return db.vorgaenge.filter((v) => v.kunde_id === b.kunde_id).reverse().map((v) => ({
      id: v.id, nr: v.nr, titel: v.titel, erstellt: v.erstellt, bild: v.bild, beschreibung: v.beschreibung, statusText: STATUS_KUNDE[v.status],
      status: v.status === 'richtpreis_entwurf' ? 'in_pruefung' : v.status,
      wartet: v.status === 'richtpreis_beim_kunden' ? 'Richtpreis ansehen' : v.status === 'rueckfrage' ? 'Rückfrage beantworten' : v.freigaben.some((f) => f.status === 'beim_kunden') ? 'Stand prüfen und freigeben' : '',
      naechster: nachDatum(v.eintraege.filter((e) => e.sichtbar && !e.erledigt)).map(({ titel, datum }) => ({ titel, datum }))[0] ?? null,
    }));
  }
  const rang = { hoch: 0, normal: 1, tief: 2 };
  return db.vorgaenge.map((v) => {
    const nf = v.nachfassen.filter((n) => n.status === 'offen').map((n) => n.faellig).sort()[0] ?? null;
    return { id: v.id, nr: v.nr, titel: v.titel, bild: v.bild, status: v.status, vonKunde: vomKunden(v.nachrichten.filter((n) => !n.intern).at(-1) ?? {}), freigabeOffen: v.freigaben.some((f) => f.status === 'beim_kunden'), prioritaet: v.prioritaet, erstellt: v.erstellt, kunde: KUNDEN[v.kunde_id].name,
      nachfassen: nf, faellig: nf != null && nf <= heute(), statusText: STATUS_INTERN[v.status] };
  }).sort((x, y) => rang[x.prioritaet] - rang[y.prioritaet] || y.id - x.id);
}

const WEG = ['eingegangen', 'in_pruefung', 'richtpreis_entwurf', 'richtpreis_beim_kunden', 'beauftragt', 'projekt', 'abgeschlossen'];
function neuerVorgang(kundeId, titel, beschreibung, status, erstellt, extra = {}) {
  const jahr = heute().slice(0, 4);
  const v = { id: naechsteId(), nr: `P-${jahr}-${pad(db.vorgaenge.length + 1, 4)}`, kunde_id: kundeId, titel, beschreibung, status, erstellt,
    prioritaet: 'normal', preis_von: null, preis_bis: null, preis_gueltig_bis: null, preis_annahmen: '', kundenhinweis: '',
    bild: 'gestell', eintraege: [], freigaben: [], nachrichten: [], nachfassen: [], historie: [], ...extra };
  const kunde = kundeId === 1 ? 'kunde-a' : 'kunde-b', ende = heute();
  const weg = status === 'rueckfrage' ? ['eingegangen', 'in_pruefung', 'rueckfrage'] : WEG.slice(0, WEG.indexOf(status) + 1);
  weg.forEach((nach, i) => {
    const tag = plusTage(erstellt, [0, 1, 4, 5, 9, 11, 60][i]);
    v.historie.push({ von: weg[i - 1] ?? null, nach, wer: ['eingegangen', 'beauftragt'].includes(nach) ? kunde : nach === 'richtpreis_entwurf' ? 'team' : 'projektleitung', zeit: `${tag > ende ? ende : tag}T${pad(8 + i)}:${pad((v.id * 11 + i * 17) % 60)}:00`, grund: '' });
  });
  db.vorgaenge.push(v);
  return v;
}

function veroeffentliche(v) {
  for (const [name, a] of Object.entries(ADAPTER)) {
    db.jobs.unshift({ id: naechsteId(), adapter: name, aktion: a.aktion, schluessel: `${v.nr}.${name}.projekt.eroeffnet`, status: 'wartet', versuche: 0, meldung: '' });
  }
}
async function verarbeite() {
  for (const j of [...db.jobs].reverse()) {
    if (!['wartet', 'fehlgeschlagen', 'unklar'].includes(j.status)) continue;
    if (schalter('stopp')) { j.meldung = 'Angehalten durch Notfallschalter.'; continue; }
    if (!schalter(ADAPTER[j.adapter].flag)) { j.meldung = 'Diese Anbindung ist abgeschaltet.'; continue; }
    const referenz = `SIM-${j.adapter.toUpperCase()}-${j.schluessel}`;
    if (j.status === 'unklar' && db.belege.includes(j.schluessel)) {
      j.status = 'erledigt'; j.meldung = `Nachgesehen: war bereits geschrieben (${referenz}).`;
      await audit('system', 'job.erledigt', j.schluessel);
      continue;
    }
    j.versuche++;
    const stoerung = db.stoerungen[j.adapter];
    delete db.stoerungen[j.adapter];
    if (stoerung === 'fehler') {
      const ende = j.versuche >= MAX_VERSUCHE;
      j.status = ende ? 'eskaliert' : 'fehlgeschlagen';
      j.meldung = ende ? `Nach ${j.versuche} Versuchen angehalten.` : `Versuch ${j.versuche} von ${MAX_VERSUCHE}: Das System nimmt keine Verbindung an (nachgestellt).`;
    } else {
      if (!db.belege.includes(j.schluessel)) db.belege.push(j.schluessel);
      if (stoerung === 'timeout') { j.status = 'unklar'; j.meldung = 'Verbindung nach dem Absenden abgebrochen (nachgestellt). Beim nächsten Lauf wird zuerst nachgesehen, damit nichts doppelt entsteht.'; }
      else { j.status = 'erledigt'; j.meldung = referenz; }
    }
    await audit('system', `job.${j.status}`, j.schluessel);
  }
}

async function system(b) {
  verlange(b, 'system.ansehen');
  return {
    stopp: schalter('stopp'),
    flags: Object.entries(FLAGS).map(([name, f]) => ({ name, text: f.name, an: schalter(name) })),
    jobs: structuredClone(db.jobs),
    stoerungen: Object.entries(db.stoerungen).map(([adapter, modus]) => ({ adapter, modus })),
    audit: [...db.audit].reverse().slice(0, 200).map((z) => ({ ...z, akteur: nameVon(z.akteur) })),
    kette: await pruefeKette(),
  };
}

const routen = [
  ['GET', /^\/vorgaenge$/, (b) => liste(b)],
  ['POST', /^\/vorgaenge$/, async (b, m, d) => {
    verlange(b, 'anfrage.erfassen');
    if (!schalter('kunden_anfragen')) throw fehler(403, 'Neue Anfragen sind im Moment abgeschaltet.');
    const v = neuerVorgang(b.kunde_id, text(d.titel, 'Titel', true), text(d.beschreibung, 'Beschreibung', true), 'eingegangen', heute());
    await audit(b.id, 'anfrage.erfasst', v.nr);
    return sicht(b, v);
  }],
  ['GET', /^\/vorgaenge\/(\d+)$/, (b, m) => sicht(b, lade(b, +m[1]))],
  ['POST', /^\/vorgaenge\/(\d+)\/status$/, async (b, m, d) => {
    const v = lade(b, +m[1]);
    const gesehen = b.rolle === 'kunde' ? sicht(b, v).status : v.status;
    if (d.von !== gesehen) throw fehler(409, 'Der Vorgang hat inzwischen einen anderen Status. Bitte neu laden.');
    const u = UEBERGAENGE.find((x) => x.von === v.status && x.nach === d.nach);
    if (!u) throw fehler(409, 'Dieser Statuswechsel ist nicht vorgesehen.');
    if (!u.rollen.includes(b.rolle)) throw fehler(403, 'Dafür fehlt dieser Rolle die Berechtigung.');
    if ((u.flag && !schalter(u.flag)) || (d.nach === 'beauftragt' && !schalter('richtpreis_fuer_kunden'))) throw fehler(403, 'Diese Funktion ist im Moment abgeschaltet.');
    if (u.brauchtPreis && v.preis_von == null) throw fehler(422, 'Bitte zuerst den Richtpreis erfassen und speichern.');
    if (d.nach === 'beauftragt' && v.preis_gueltig_bis < heute()) throw fehler(422, 'Der Richtpreis ist nicht mehr gültig.');
    const g = text(d.grund, 'Begründung', Boolean(u.grund));
    v.historie.push({ von: v.status, nach: d.nach, wer: b.id, zeit: new Date().toISOString(), grund: g });
    v.status = d.nach;
    v.kundenhinweis = d.nach === 'rueckfrage' ? g : '';
    await audit(b.id, `status.${d.nach}`, v.nr);
    if (u.ereignis) { veroeffentliche(v); await verarbeite(); }
    return sicht(b, v);
  }],
  ['PUT', /^\/vorgaenge\/(\d+)\/richtpreis$/, async (b, m, d) => {
    verlange(b, 'richtpreis.bearbeiten');
    const v = lade(b, +m[1]);
    if (!['in_pruefung', 'richtpreis_entwurf'].includes(v.status)) throw fehler(409, 'Der Richtpreis kann nur während der Prüfung geändert werden.');
    if (v.status === 'richtpreis_entwurf' && b.rolle !== PL) throw fehler(403, 'Der Richtpreis liegt bei der Projektleitung zur Freigabe.');
    if (!Number.isSafeInteger(d.von) || !Number.isSafeInteger(d.bis) || d.von <= 0 || d.bis < d.von) throw fehler(400, 'Bitte einen Bereich in ganzen Franken angeben, «bis» mindestens so hoch wie «von».');
    if (!istDatum(d.gueltigBis) || d.gueltigBis < heute()) throw fehler(400, '«Gültig bis» muss ein Datum ab heute sein.');
    Object.assign(v, { preis_von: d.von, preis_bis: d.bis, preis_gueltig_bis: d.gueltigBis, preis_annahmen: text(d.annahmen, 'Annahmen', true) });
    await audit(b.id, 'richtpreis.gespeichert', v.nr);
    return sicht(b, v);
  }],
  ['PUT', /^\/vorgaenge\/(\d+)\/prioritaet$/, async (b, m, d) => {
    verlange(b, 'vorgang.priorisieren');
    if (!['hoch', 'normal', 'tief'].includes(d.prioritaet)) throw fehler(400, 'Ungültige Priorität.');
    const v = lade(b, +m[1]);
    v.prioritaet = d.prioritaet;
    await audit(b.id, 'vorgang.prioritaet', v.nr);
    return sicht(b, v);
  }],
  ['POST', /^\/vorgaenge\/(\d+)\/eintraege$/, async (b, m, d) => {
    verlange(b, 'eintrag.erfassen');
    const v = lade(b, +m[1]);
    if (!['meilenstein', 'termin'].includes(d.art)) throw fehler(400, 'Art muss Meilenstein oder Termin sein.');
    if (!istDatum(d.datum)) throw fehler(400, 'Datum ungültig.');
    v.eintraege.push({ id: naechsteId(), art: d.art, titel: text(d.titel, 'Titel', true), datum: d.datum, erledigt: false, sichtbar: false });
    await audit(b.id, 'eintrag.erfasst', v.nr);
    return sicht(b, v);
  }],
  ['PATCH', /^\/eintraege\/(\d+)$/, async (b, m, d) => {
    verlange(b, 'eintrag.erfassen');
    if ('sichtbar' in d) verlange(b, 'eintrag.sichtbar');
    const { kind, vorgang } = ladeKind(b, 'eintraege', +m[1]);
    if ('sichtbar' in d) kind.sichtbar = d.sichtbar === true;
    if ('erledigt' in d) kind.erledigt = d.erledigt === true;
    await audit(b.id, 'eintrag.geaendert', vorgang.nr);
    return sicht(b, vorgang);
  }],
  ['POST', /^\/vorgaenge\/(\d+)\/freigaben$/, async (b, m, d) => {
    verlange(b, 'freigabe.entwerfen');
    const v = lade(b, +m[1]);
    v.freigaben.push({ id: naechsteId(), titel: text(d.titel, 'Titel', true), beschreibung: text(d.beschreibung, 'Beschreibung'), status: 'entwurf', kommentar: '', entschieden_am: null });
    await audit(b.id, 'freigabe.entworfen', v.nr);
    return sicht(b, v);
  }],
  ['POST', /^\/freigaben\/(\d+)\/senden$/, async (b, m) => {
    verlange(b, 'freigabe.senden');
    const { kind, vorgang } = ladeKind(b, 'freigaben', +m[1]);
    if (kind.status !== 'entwurf') throw fehler(409, 'Diese Freigabe wurde bereits gesendet.');
    kind.status = 'beim_kunden';
    await audit(b.id, 'freigabe.gesendet', vorgang.nr);
    return sicht(b, vorgang);
  }],
  ['POST', /^\/freigaben\/(\d+)\/entscheid$/, async (b, m, d) => {
    verlange(b, 'freigabe.entscheiden');
    const { kind, vorgang } = ladeKind(b, 'freigaben', +m[1]);
    if (kind.status === 'entwurf') throw nichtGefunden();
    if (kind.status !== 'beim_kunden') throw fehler(409, 'Über diese Freigabe wurde bereits entschieden.');
    kind.kommentar = text(d.kommentar, 'Kommentar', !d.erteilt);
    kind.status = d.erteilt ? 'erteilt' : 'zurueckgewiesen';
    kind.entschieden_am = heute();
    await audit(b.id, `freigabe.${kind.status}`, vorgang.nr);
    return sicht(b, vorgang);
  }],
  ['POST', /^\/vorgaenge\/(\d+)\/nachrichten$/, async (b, m, d) => {
    verlange(b, 'nachricht.schreiben');
    if (b.rolle === 'kunde' && !schalter('kunden_nachrichten')) throw fehler(403, 'Nachrichten sind im Moment abgeschaltet.');
    const v = lade(b, +m[1]);
    const intern = b.rolle === 'kunde' ? false : d.intern !== false;
    v.nachrichten.push({ text: text(d.text, 'Nachricht', true), intern, autor: b.id, zeit: new Date().toISOString() });
    await audit(b.id, intern ? 'nachricht.intern' : 'nachricht.kunde', v.nr);
    return sicht(b, v);
  }],
  ['POST', /^\/vorgaenge\/(\d+)\/nachfassen$/, async (b, m, d) => {
    verlange(b, 'nachfassen.verwalten');
    const v = lade(b, +m[1]);
    if (!istDatum(d.faellig)) throw fehler(400, 'Fälligkeitsdatum ungültig.');
    v.nachfassen.push({ id: naechsteId(), text: text(d.text, 'Aufgabe', true), faellig: d.faellig, status: 'offen', notiz: '' });
    await audit(b.id, 'nachfassen.geplant', v.nr);
    return sicht(b, v);
  }],
  ['PATCH', /^\/nachfassen\/(\d+)$/, async (b, m, d) => {
    verlange(b, 'nachfassen.verwalten');
    const { kind, vorgang } = ladeKind(b, 'nachfassen', +m[1]);
    if (kind.status !== 'offen') throw fehler(409, 'Diese Aufgabe ist nicht mehr offen.');
    if (d.tun === 'erledigen') { kind.notiz = text(d.notiz, 'Ergebnis', true); kind.status = 'erledigt'; }
    else {
      if (!istDatum(d.faellig) || d.faellig < heute()) throw fehler(400, 'Das neue Datum muss heute oder später sein.');
      kind.faellig = d.faellig;
    }
    await audit(b.id, `nachfassen.${d.tun}`, vorgang.nr);
    return sicht(b, vorgang);
  }],
  ['GET', /^\/system$/, (b) => system(b)],
  ['PUT', /^\/system\/schalter\/(\w+)$/, async (b, m, d) => {
    const name = m[1];
    verlange(b, name === 'stopp' ? 'stopp.schalten' : 'flags.schalten');
    if (name !== 'stopp' && !(name in FLAGS)) throw fehler(400, 'Unbekannter Schalter.');
    db.schalter[name] = d.an === true;
    await audit(b.id, `schalter.${d.an ? 'an' : 'aus'}`, name);
    return system(b);
  }],
  ['POST', /^\/system\/stoerung$/, async (b, m, d) => {
    verlange(b, 'sandbox.stoeren');
    if (!(d.adapter in ADAPTER) || !['fehler', 'timeout'].includes(d.modus)) throw fehler(400, 'Unbekannte Störung.');
    db.stoerungen[d.adapter] = d.modus;
    await audit(b.id, 'stoerung.vorgemerkt', d.adapter);
    return system(b);
  }],
  ['POST', /^\/system\/jobs\/abarbeiten$/, async (b) => {
    verlange(b, 'jobs.verwalten');
    await verarbeite();
    return system(b);
  }],
  ['POST', /^\/system\/jobs\/(\d+)\/erneut$/, async (b, m) => {
    verlange(b, 'jobs.verwalten');
    const j = db.jobs.find((x) => x.id === +m[1]);
    if (!j) throw nichtGefunden();
    if (j.status !== 'eskaliert') throw fehler(409, 'Nur eskalierte Aufträge können von Hand neu freigegeben werden.');
    Object.assign(j, { status: 'wartet', versuche: 0, meldung: 'Von Hand erneut freigegeben.' });
    await audit(b.id, 'job.erneut', j.schluessel);
    return system(b);
  }],
];

export async function zuruecksetzen() {
  db = { zaehler: 0, vorgaenge: [], jobs: [], belege: [], stoerungen: {}, schalter: {}, audit: [] };
  const h = heute(), t = (n) => plusTage(h, n);
  const v1 = neuerVorgang(1, 'Umbau Förderband Linie 2', 'Verlängerung des Bands um 3.5 m inklusive neuer Abstützung. Konstruktion und Fertigungszeichnungen.', 'projekt', t(-48),
    { prioritaet: 'hoch', bild: 'foerderband', preis_von: 18000, preis_bis: 23000, preis_gueltig_bis: t(10), preis_annahmen: 'Bestehender Antrieb kann weiterverwendet werden. Aufnahme vor Ort an einem Tag möglich.' });
  const e = (art, titel, tage, erledigt, sichtbar) => v1.eintraege.push({ id: naechsteId(), art, titel, datum: t(tage), erledigt, sichtbar });
  e('meilenstein', 'Aufnahme vor Ort', -30, true, true);
  e('meilenstein', '3D-Konzept', -9, true, true);
  e('termin', 'Besprechung Zwischenstand', 6, false, true);
  e('meilenstein', 'Interne Gegenprüfung Statik', 14, false, false);
  e('meilenstein', 'Fertigungszeichnungen', 20, false, true);
  v1.freigaben.push({ id: naechsteId(), titel: 'Freigabe 3D-Konzept, Stand B', beschreibung: 'Bitte prüfen Sie Lage der Abstützungen und Zugänglichkeit für die Wartung.', status: 'beim_kunden', kommentar: '', entschieden_am: null });
  v1.freigaben.push({ id: naechsteId(), titel: 'Freigabe Stückliste', beschreibung: 'Wird nach dem Konzept gesendet.', status: 'entwurf', kommentar: '', entschieden_am: null });
  v1.nachrichten.push({ text: 'Guten Tag, das Konzept Stand B liegt zur Freigabe bereit.', intern: false, autor: 'projektleitung', zeit: `${t(-5)}T09:15:00` });
  v1.nachrichten.push({ text: 'Danke, wir schauen es mit unserem Unterhalt an.', intern: false, autor: 'kunde-a', zeit: `${t(-4)}T11:02:00` });
  v1.nachrichten.push({ text: 'Abstützung 3 ist knapp bemessen, vor den Zeichnungen nochmals rechnen.', intern: true, autor: 'team', zeit: `${t(-3)}T16:40:00` });
  v1.nachfassen.push({ id: naechsteId(), text: 'Beim Kunden nach der Konzeptfreigabe fragen', faellig: t(-1), status: 'offen', notiz: '' });
  const v2 = neuerVorgang(1, 'Schutzgitter Palettierer', 'Neues Schutzgitter mit zwei Wartungstüren, Risikobeurteilung liegt bei uns vor.', 'richtpreis_beim_kunden', t(-15),
    { preis_von: 6500, preis_bis: 8500, preis_gueltig_bis: t(21), preis_annahmen: 'Nur Konstruktion, ohne Fertigung und Montage. Masse gemäss Ihrem Layout.', bild: 'schutzgitter' });
  v2.nachfassen.push({ id: naechsteId(), text: 'Rückmeldung zum Richtpreis einholen', faellig: t(5), status: 'offen', notiz: '' });
  neuerVorgang(1, 'CAD-Unterstützung Ersatzteile', 'Für rund 40 Ersatzteile fehlen aktuelle Zeichnungen. Bitte Aufwand einschätzen.', 'eingegangen', t(-1), { bild: 'ersatzteile' });
  const v0 = neuerVorgang(1, 'Maschinengestell Prüfstand', 'Gestell für den neuen Motorenprüfstand, verwindungssteif, mit Aufspannplatte.', 'abgeschlossen', t(-160),
    { bild: 'gestell', preis_von: 11000, preis_bis: 14000, preis_gueltig_bis: t(-120), preis_annahmen: 'Konstruktion, Berechnung und Werkstattzeichnungen.' });
  for (const [titel, n] of [['Konzept', -140], ['Festigkeitsnachweis', -126], ['Werkstattzeichnungen', -108], ['Abnahme', -98]]) v0.eintraege.push({ id: naechsteId(), art: 'meilenstein', titel, datum: t(n), erledigt: true, sichtbar: true });
  v0.freigaben.push({ id: naechsteId(), titel: 'Werkstattzeichnungen', beschreibung: 'Zeichnungssatz komplett.', status: 'erteilt', kommentar: 'Passt, danke.', entschieden_am: t(-106) });
  const v4 = neuerVorgang(2, 'Berechnung Kranbahnträger', 'Nachweis für eine Erhöhung der Traglast von 3.2 t auf 5 t.', 'richtpreis_entwurf', t(-9),
    { prioritaet: 'hoch', bild: 'kran', preis_von: 9800, preis_bis: 14200, preis_gueltig_bis: t(30), preis_annahmen: 'Bestandspläne sind vollständig. Keine Materialprüfung enthalten.' });
  v4.nachrichten.push({ text: 'Obergrenze enthält Puffer, weil die Bestandspläne alt sind.', intern: true, autor: 'team', zeit: `${t(-2)}T10:20:00` });
  const v6 = neuerVorgang(2, 'Ölwanne Hydraulikaggregat', 'Auffangwanne für das Aggregat in Halle 3, begehbar und dicht.', 'rueckfrage', t(-4),
    { bild: 'wanne', kundenhinweis: 'Welches Ölvolumen muss die Wanne aufnehmen, und gilt am Standort eine Gewässerschutzauflage?' });
  v6.nachrichten.push({ text: 'Guten Tag, für den Richtpreis fehlt uns noch das Ölvolumen des Aggregats.', intern: false, autor: 'projektleitung', zeit: `${t(-3)}T14:05:00` });
  neuerVorgang(2, 'Treppenturm Aussen', 'Konstruktion eines Treppenturms über drei Geschosse.', 'beauftragt', t(-27),
    { bild: 'treppenturm', preis_von: 27000, preis_bis: 34000, preis_gueltig_bis: t(15), preis_annahmen: 'Konstruktion und Werkstattzeichnungen. Ohne Baueingabe.' });
  await audit('system', 'daten.angelegt', 'Beispieldaten');
  sichere();
}

let bereit = null;
function lies() {
  bereit ??= (async () => {
    try {
      const roh = JSON.parse(localStorage.getItem(SCHLUESSEL));
      if (roh && Array.isArray(roh.vorgaenge) && Array.isArray(roh.audit) && Array.isArray(roh.jobs)) { db = roh; return; }
    } catch { /* beschädigt oder gesperrt: mit Beispieldaten beginnen */ }
    await zuruecksetzen();
  })();
  return bereit;
}

let rolleId = null;
function benutzer() {
  try { rolleId = localStorage.getItem(ROLLE_SCHLUESSEL) ?? rolleId; } catch { /* ohne Speicher */ }
  return BENUTZER.find((b) => b.id === rolleId) ?? null;
}
export function waehleRolle(id) {
  rolleId = id;
  try { localStorage.setItem(ROLLE_SCHLUESSEL, id); } catch { /* ohne Speicher */ }
}
export const rollen = () => BENUTZER.map((b) => ({ id: b.id, name: b.name, firma: KUNDEN[b.kunde_id]?.name ?? '' }));
export function ich() {
  const b = benutzer();
  return b && { id: b.id, name: b.name, rolle: b.rolle, rollenName: ROLLEN[b.rolle], heute: heute(), rechte: Object.keys(RECHTE).filter((r) => darf(b.rolle, r)) };
}

// Aufrufe laufen der Reihe nach, damit zwei schnelle Klicks sich nicht überholen.
let kette = Promise.resolve();
export function api(pfad, methode = 'GET', body = {}) {
  const lauf = kette.then(async () => {
    await lies();
    const b = benutzer();
    if (!b) throw fehler(401, 'Bitte zuerst eine Rolle wählen.');
    for (const [meth, muster, fn] of routen) {
      const m = meth === methode && pfad.match(muster);
      if (!m) continue;
      const r = await fn(b, m, body);
      if (methode !== 'GET') sichere();
      return r;
    }
    throw nichtGefunden();
  });
  kette = lauf.catch(() => {});
  return lauf;
}
