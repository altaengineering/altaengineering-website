// Daten und Regeln der Demo. Alles läuft im Browser und bleibt in localStorage.
import { berechne } from './kalkulation.js?v=4';

const SCHLUESSEL = 'demo-offerten-cockpit-v2';
const UEBERGAENGE = {
  entwurf: ['versandt'],
  versandt: ['nachfassen', 'angenommen', 'abgelehnt'],
  nachfassen: ['angenommen', 'abgelehnt'],
  angenommen: [], abgelehnt: [], ersetzt: [],
};
const ARTEN = ['Telefon', 'E-Mail', 'Besuch'];
const fehler = (t) => new Error(t);

const pad = (n, l = 2) => String(n).padStart(l, '0');
const datumLokal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Beim Anlegen der Beispieldaten läuft die Uhr der Demo durch die Vergangenheit, sonst gilt der echte Tag.
let stand = null;
const heute = () => stand ?? datumLokal(new Date());
const lesbar = (iso) => iso.split('-').reverse().join('.');
function plusTage(iso, tage) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + tage);
  return datumLokal(d);
}
function werktag(iso) {
  const t = new Date(`${iso}T12:00:00`).getDay();
  return t === 6 ? plusTage(iso, 2) : t === 0 ? plusTage(iso, 1) : iso;
}
const istDatum = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && plusTage(s, 0) === s;
function text(v, name, pflicht = false) {
  const t = String(v ?? '').trim();
  if (pflicht && !t) throw fehler(`${name} fehlt.`);
  if (t.length > 4000) throw fehler(`${name} ist zu lang.`);
  return t;
}

const standard = {
  firma: 'Muster Metallbau AG', firmaZeile: 'Beispielstrasse 1, 0000 Musterort',
  mwst: 8.1, zielmarge: 15, mindestmarge: 10,
  zuschlagMaterial: 8, zuschlagVerwaltung: 12, zuschlagRisiko: 3,
  gueltigTage: 30, nachfassenTage: 7,
};

let db = null;
let ablageOk = true;
function sichere() {
  try { localStorage.setItem(SCHLUESSEL, JSON.stringify(db)); ablageOk = true; } catch { ablageOk = false; }
}
function lies() {
  if (db) return;
  try {
    const roh = JSON.parse(localStorage.getItem(SCHLUESSEL));
    if (roh && Array.isArray(roh.anfragen) && roh.einstellungen) { db = roh; return; }
  } catch { /* beschädigt oder gesperrt: mit Beispieldaten beginnen */ }
  zuruecksetzen();
}

const notiere = (a, t) => a.protokoll.unshift({ zeit: stand ? `${stand}T${pad(8 + Math.min(a.protokoll.length, 9))}:${pad((a.id * 7 + a.protokoll.length * 13) % 60)}:00` : new Date().toISOString(), text: t });
const naechsteId = () => ++db.zaehler;
function findeAnfrage(id) {
  const a = db.anfragen.find((x) => x.id === id);
  if (!a) throw fehler('Diese Anfrage gibt es nicht.');
  return a;
}
function findeVersion(id) {
  for (const a of db.anfragen) {
    const v = a.versionen.find((x) => x.id === id);
    if (v) return [a, v];
  }
  throw fehler('Diese Offertenversion gibt es nicht.');
}
function findeAktion(id) {
  for (const a of db.anfragen) {
    const n = a.nachfassen.find((x) => x.id === id);
    if (n) {
      if (n.status !== 'offen') throw fehler('Diese Nachfass-Aktion ist nicht mehr offen.');
      return [a, n];
    }
  }
  throw fehler('Diese Nachfass-Aktion gibt es nicht.');
}

const mitErgebnis = (v) => ({ ...structuredClone(v), ergebnis: v.ergebnis ? structuredClone(v.ergebnis) : berechne(v.daten, { mindestmarge: db.einstellungen.mindestmarge }) });
function sicht(a) {
  return {
    ...structuredClone(a),
    versionen: [...a.versionen].sort((x, y) => y.nr - x.nr).map(mitErgebnis),
    nachfassen: structuredClone(a.nachfassen).sort((x, y) => (y.status === 'offen') - (x.status === 'offen') || x.faellig.localeCompare(y.faellig)),
    heute: heute(),
  };
}

function leereKalkulation() {
  const e = db.einstellungen;
  return {
    zuschlaege: { material: e.zuschlagMaterial, verwaltung: e.zuschlagVerwaltung, risiko: e.zuschlagRisiko },
    marge: e.zielmarge, rabatt: 0, mwst: e.mwst,
    einleitung: 'Besten Dank für Ihre Anfrage. Gerne offerieren wir Ihnen wie folgt:',
    bedingungen: 'Zahlbar 30 Tage netto. Lieferzeit nach Absprache.',
    positionen: [],
  };
}

function uebersicht() {
  const h = heute();
  const liste = [...db.anfragen].sort((x, y) => y.id - x.id).map((a) => {
    const vs = sicht(a).versionen;
    const status = ['angenommen', 'nachfassen', 'versandt', 'entwurf', 'abgelehnt'].find((s) => vs.some((v) => v.status === s)) ?? 'neu';
    const m = vs.find((v) => v.status === status);
    const offen = a.nachfassen.filter((n) => n.status === 'offen').map((n) => n.faellig).sort()[0] ?? null;
    return { id: a.id, nr: a.nr, kunde: a.kunde, betreff: a.betreff, status, eingang: a.eingang,
      versionId: m?.id ?? null, versionNr: m?.nr ?? null, ampel: m?.ergebnis.ampel ?? 'leer', selbstkosten: m?.ergebnis.selbstkosten ?? 0,
      versandtAm: m?.versandt_am ?? null, gueltigBis: m?.gueltig_bis ?? null, entschiedenAm: m?.entschieden_am ?? null, grund: m?.grund ?? '',
      netto: m?.ergebnis.netto ?? null, margeProzent: m?.ergebnis.margeProzent ?? null,
      naechstesNachfassen: offen, faellig: offen != null && offen <= h };
  });
  const mit = (...s) => liste.filter((a) => s.includes(a.status));
  const gewonnen = mit('angenommen').length, verloren = mit('abgelehnt').length;
  return {
    heute: h, anfragen: liste,
    offen: mit('neu', 'entwurf', 'versandt', 'nachfassen').length,
    beimKunden: mit('versandt', 'nachfassen').length,
    offertenwertOffen: mit('versandt', 'nachfassen').reduce((s, a) => s + (a.netto ?? 0), 0),
    faellig: db.anfragen.reduce((s, a) => s + a.nachfassen.filter((n) => n.status === 'offen' && n.faellig <= h).length, 0),
    entschieden: gewonnen + verloren, gewonnen,
    abschlussquote: gewonnen + verloren ? Math.round(gewonnen / (gewonnen + verloren) * 1000) / 10 : null,
  };
}

function neueAnfrage(d) {
  const eingang = heute();
  const kunde = text(d.kunde, 'Kunde', true), betreff = text(d.betreff, 'Betreff', true);
  const jahr = heute().slice(0, 4);
  const n = Math.max(0, ...db.anfragen.filter((a) => a.nr.startsWith(`O-${jahr}-`)).map((a) => Number(a.nr.slice(7))));
  const a = { id: naechsteId(), nr: `O-${jahr}-${pad(n + 1, 4)}`, kunde, betreff, ort: text(d.ort, 'Ort'), kontakt: text(d.kontakt, 'Kontakt'),
    notiz: text(d.notiz, 'Notiz'), eingang, versionen: [], nachfassen: [], protokoll: [] };
  a.versionen.push({ id: naechsteId(), anfrage_id: a.id, nr: 1, status: 'entwurf', daten: leereKalkulation(), ergebnis: null, rev: 1, versandt_am: null, gueltig_bis: null, entschieden_am: null, grund: '' });
  if (VORLAGEN[d.vorlage]) a.versionen[0].daten.positionen = VORLAGEN[d.vorlage].positionen();
  notiere(a, `Anfrage ${a.nr} erfasst, Entwurf v1 angelegt.`);
  db.anfragen.push(a);
  return a;
}

function neueVersion(id) {
  const a = findeAnfrage(id);
  if (a.versionen.some((v) => v.status === 'entwurf')) throw fehler('Es gibt bereits einen offenen Entwurf zu dieser Anfrage.');
  if (a.versionen.some((v) => v.status === 'angenommen')) throw fehler('Die Offerte ist angenommen. Für Nachträge bitte eine neue Anfrage erfassen.');
  const basis = [...a.versionen].sort((x, y) => y.nr - x.nr)[0];
  const nr = (basis?.nr ?? 0) + 1;
  a.versionen.push({ id: naechsteId(), anfrage_id: id, nr, status: 'entwurf', daten: basis ? structuredClone(basis.daten) : leereKalkulation(), ergebnis: null, rev: 1, versandt_am: null, gueltig_bis: null, entschieden_am: null, grund: '' });
  notiere(a, basis ? `Entwurf v${nr} als Kopie von v${basis.nr} angelegt.` : `Entwurf v${nr} angelegt.`);
  return sicht(a);
}

function speichereEntwurf(id, daten, rev) {
  const [, v] = findeVersion(id);
  if (v.status !== 'entwurf') throw fehler('Versandte Versionen sind eingefroren. Bitte eine neue Version anlegen.');
  if (v.rev !== rev) throw fehler('Der Entwurf wurde inzwischen an anderer Stelle geändert. Bitte neu laden.');
  berechne(daten, { mindestmarge: 0 });
  v.daten = structuredClone(daten);
  v.rev++;
  return mitErgebnis(v);
}

function setzeStatus(id, nach, b = {}) {
  const [a, v] = findeVersion(id);
  if (!UEBERGAENGE[v.status]?.includes(nach)) throw fehler(`Von «${v.status}» nach «${nach}» ist kein erlaubter Statuswechsel.`);
  const h = heute(), e = db.einstellungen;
  const offeneHinfaellig = () => a.nachfassen.forEach((n) => { if (n.status === 'offen') n.status = 'hinfaellig'; });
  if (nach === 'versandt') {
    const erg = berechne(v.daten, { mindestmarge: e.mindestmarge });
    if (erg.ampel === 'leer') throw fehler('Eine Offerte ohne Wert kann nicht versandt werden.');
    if (erg.ampel === 'verlust') throw fehler('Der Nettopreis liegt unter den Selbstkosten. Bitte Preis oder Rabatt anpassen.');
    const grund = text(b.begruendung, 'Begründung');
    if (erg.ampel === 'unter_mindestmarge' && grund.length < 5) throw fehler(`Die Marge liegt unter ${e.mindestmarge} %. Bitte eine Begründung angeben.`);
    for (const alt of a.versionen.filter((x) => ['versandt', 'nachfassen'].includes(x.status))) {
      alt.status = 'ersetzt';
      notiere(a, `v${alt.nr} durch v${v.nr} ersetzt.`);
    }
    Object.assign(v, { status: 'versandt', ergebnis: erg, versandt_am: h, gueltig_bis: plusTage(h, e.gueltigTage) });
    offeneHinfaellig();
    const naechstes = werktag(plusTage(h, e.nachfassenTage));
    a.nachfassen.push({ id: naechsteId(), anfrage_id: a.id, art: 'Telefon', faellig: naechstes, status: 'offen', notiz: '' });
    notiere(a, `v${v.nr} als versandt markiert. Nachfassen geplant auf ${lesbar(naechstes)}.` + (erg.ampel === 'unter_mindestmarge' ? ` Unter Mindestmarge, Begründung: ${grund}` : ''));
  } else if (nach === 'nachfassen') {
    v.status = 'nachfassen';
    notiere(a, `v${v.nr} steht auf Nachfassen.`);
  } else {
    const grund = text(b.grund, 'Grund', nach === 'abgelehnt');
    Object.assign(v, { status: nach, entschieden_am: h, grund });
    offeneHinfaellig();
    if (nach === 'angenommen') a.versionen = a.versionen.filter((x) => x.status !== 'entwurf');
    notiere(a, `v${v.nr} ${nach}.` + (grund ? ` Grund: ${grund}` : ''));
  }
  return sicht(a);
}

function setzeEinstellungen(neu) {
  const e = {};
  for (const [k, s] of Object.entries(standard)) {
    const v = neu[k] ?? db.einstellungen[k];
    if (typeof s === 'number') {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1000000) throw fehler(`Einstellung «${k}»: ungültige Zahl.`);
      e[k] = v;
    } else e[k] = text(v, k);
  }
  if (e.mindestmarge > 95) throw fehler('Die Mindestmarge darf höchstens 95 % sein.');
  db.einstellungen = e;
  return structuredClone(e);
}

export function uebergabe(id) {
  lies();
  const [a, v] = findeVersion(id);
  if (v.status !== 'angenommen') throw fehler('Eine Projektübergabe gibt es erst für angenommene Offerten.');
  return { offerte: a.nr, version: v.nr, kunde: a.kunde, betreff: a.betreff, angenommenAm: v.entschieden_am, nettoRappen: v.ergebnis.netto,
    positionen: v.daten.positionen.map((p, i) => ({ bezeichnung: p.bezeichnung, menge: p.menge, einheit: p.einheit, sollMinuten: v.ergebnis.positionen[i].kosten.minuten })) };
}
export function exportAlles() {
  lies();
  return { exportiertAm: new Date().toISOString(), einstellungen: db.einstellungen, anfragen: db.anfragen.map(sicht) };
}
export function exportCsv() {
  lies();
  const zelle = (v) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s) && typeof v !== 'number') s = `'${s}`;
    return `"${s.replaceAll('"', '""')}"`;
  };
  const z = [['Offerte', 'Version', 'Status', 'Kunde', 'Ort', 'Betreff', 'Eingang', 'Versandt am', 'Gültig bis', 'Entschieden am', 'Netto CHF', 'MWST CHF', 'Total CHF', 'Selbstkosten CHF', 'Marge %', 'Grund']];
  for (const a of db.anfragen) for (const v of sicht(a).versionen.reverse()) {
    const e = v.ergebnis;
    z.push([a.nr, v.nr, v.status, a.kunde, a.ort, a.betreff, a.eingang, v.versandt_am, v.gueltig_bis, v.entschieden_am,
      e.netto / 100, e.mwstBetrag / 100, e.total / 100, e.selbstkosten / 100, e.margeProzent == null ? '' : Math.round(e.margeProzent * 10) / 10, v.grund]);
  }
  return '﻿' + z.map((r) => r.map(zelle).join(';')).join('\r\n') + '\r\n';
}
export function fuerDruck(id) {
  lies();
  const [a, v] = findeVersion(id);
  return { a: sicht(a), v: mitErgebnis(v), e: structuredClone(db.einstellungen) };
}

// ---------- Vorlagen und Beispieldaten
const mat = (t, mengeProStk, franken, einheit = 'kg') => ({ art: 'material', text: t, mengeProStk, einheit, preis: Math.round(franken * 100) });
const zeit = (t, minutenProStk, franken) => ({ art: 'zeit', text: t, minutenProStk, ansatz: franken * 100 });
const ruest = (t, minuten, franken) => ({ art: 'ruesten', text: t, minuten, ansatz: franken * 100 });
const neben = (t, franken, basis) => ({ art: 'neben', text: t, betrag: Math.round(franken * 100), basis });
const pos = (bezeichnung, menge, einheit, staffeln, zeilen) => ({ bezeichnung, menge, einheit, staffeln, zeilen });

export const VORLAGEN = {
  schweiss: { name: 'Schweisskonstruktion', text: 'Profile, Zuschnitt, Schweissen, Oberfläche', positionen: () => [pos('Schweisskonstruktion S235, grundiert', 1, 'Stk', [2, 5], [mat('Profile und Bleche S235', 320, 2.2), zeit('Zuschnitt', 90, 98), zeit('Schweissen', 540, 105), ruest('Vorrichtung einrichten', 60, 105), neben('Sandstrahlen und Grundieren', 380, 'stueck')])] },
  serie: { name: 'Serienteil', text: 'Rüsten, kurze Stückzeit, Staffelpreise', positionen: () => [pos('Blechteil nach Zeichnung, verzinkt', 250, 'Stk', [100, 500, 1000], [mat('Blech DC01, 3 mm', 1.4, 2.1), zeit('Laser und Abkanten', 2.2, 135), ruest('Programm und Werkzeug', 90, 135), neben('Galvanisch verzinken', 1.6, 'stueck')])] },
  konstruktion: { name: 'Konstruktion', text: 'Engineering nach Aufwand, ohne Material', positionen: () => [pos('Konstruktion und Fertigungszeichnungen', 1, 'pauschal', [], [zeit('3D-Konstruktion', 1440, 135), zeit('Zeichnungen und Stückliste', 720, 120), zeit('Prüfung', 180, 150)])] },
};

const podest = () => [pos('Podest mit Geländer, feuerverzinkt', 1, 'Stk', [], [mat('Profile und Gitterroste', 840, 2.9), zeit('Zuschnitt und Schweissen', 2760, 105), neben('Feuerverzinkung extern', 1680, 'los'), neben('Statischer Nachweis', 1450, 'los')]),
  pos('Montage vor Ort', 1, 'pauschal', [], [zeit('Zwei Monteure, zwei Tage', 1920, 98), neben('Hebebühne und Anfahrt', 940, 'los')])];
const gestell = (n) => [pos('Maschinengestell, spannungsarm geglüht, bearbeitet', n, 'Stk', [1, 8, 12], [mat('Rohre und Bleche S235', 410, 2.2), zeit('Schweissen', 720, 105), zeit('CNC-Fräsen', 380, 165), ruest('CNC-Programm und Aufspannung', 600, 165), neben('Glühen extern', 620, 'stueck')])];
const wanne = (n) => [pos('Auffangwanne 1.4301, dicht geschweisst', n, 'Stk', [6, 25, 50], [mat('Blech 1.4301, 2 mm', 31, 5.6), zeit('Kanten und WIG-Schweissen', 95, 118), ruest('Einrichten', 90, 118), neben('Dichtheitsprüfung', 35, 'stueck')])];
const konsole = (n) => [pos('Konsole S355, geschweisst, pulverbeschichtet', n, 'Stk', [24, 96, 200], [mat('Flachstahl S355', 6.4, 2.35), zeit('Laser und Abkanten', 9, 135), zeit('Schweissen', 14, 105), ruest('Vorrichtung einrichten', 180, 105), neben('Pulverbeschichtung extern', 18, 'stueck')])];
const schutz = (n) => [pos('Schutzverkleidung mit Wartungstüren', n, 'Stk', [], [mat('Stahlblech und Polycarbonat', 1, 2350, 'Satz'), zeit('Fertigung', 1440, 105), neben('Sicherheitsschalter', 480, 'stueck')])];
const halter = (n) => [pos('Rohrhalter verzinkt, DN 80', n, 'Stk', [100, 500, 1000], [mat('Bandstahl', 0.85, 2.1), zeit('Stanzen und Biegen', 1.4, 125), ruest('Werkzeug einbauen', 120, 125), neben('Galvanisch verzinken', 1.2, 'stueck')])];
const foerderer = () => [pos('Rollenförderer 6 m, angetrieben', 2, 'Stk', [1, 4], [mat('Profile, Rollen und Kette', 1, 5900, 'Satz'), zeit('Rahmen fertigen', 960, 105), zeit('Montage in der Werkstatt', 1080, 98), ruest('Vorrichtung', 240, 105), neben('Getriebemotor', 1240, 'stueck'), neben('Pulverbeschichtung', 420, 'stueck')]),
  pos('Inbetriebnahme beim Kunden', 1, 'pauschal', [], [zeit('Monteur, ein Tag', 510, 115), neben('Anfahrt und Spesen', 260, 'los')])];
const welle = (n) => [pos('Antriebswelle 42CrMo4, geschliffen', n, 'Stk', [10, 50, 100], [mat('Rundstahl 42CrMo4', 18, 3.4), zeit('Drehen und Fräsen', 64, 145), zeit('Schleifen', 22, 155), ruest('Einrichten und Messprogramm', 210, 145), neben('Vergüten extern', 46, 'stueck')])];

// tage: Eingang vor so vielen Tagen. versand, entscheid, anruf: Tage nach dem Eingang. nf: nächstes Nachfassen, Tage ab heute.
const FAELLE = [
  { kunde: 'Beispiel Fördertechnik AG', kontakt: 'Frau Muster', betreff: 'Rollenförderer Wareneingang', tage: 171, marge: 16, rabatt: 2, versand: 4, entscheid: ['angenommen', 22], positionen: foerderer },
  { kunde: 'Exempel Holzsysteme AG', kontakt: 'Herr Exempel', betreff: 'Verkleidung Hobelanlage', tage: 158, marge: 18, versand: 5, entscheid: ['abgelehnt', 30, 'Preis'], positionen: () => schutz(3) },
  { kunde: 'Demo Apparatebau AG', kontakt: 'Frau Demo', betreff: 'Auffangwannen Abfüllung', tage: 139, marge: 17, versand: 3, entscheid: ['angenommen', 15], positionen: () => wanne(30) },
  { kunde: 'Probe Verpackungsmaschinen AG', kontakt: 'Herr Probe', betreff: 'Antriebswellen Serie 40', tage: 121, marge: 20, versand: 6, entscheid: ['angenommen', 19], positionen: () => welle(40) },
  { kunde: 'Modell Kältetechnik AG', kontakt: 'Frau Modell', betreff: 'Grundrahmen Kälteaggregat', tage: 112, marge: 14, versand: 4, entscheid: ['abgelehnt', 26, 'Lieferzeit: Kunde brauchte die Teile in drei Wochen'], positionen: () => gestell(2) },
  { kunde: 'Muster Anlagenservice GmbH', kontakt: 'Herr Muster', betreff: 'Konsolen Kabeltrassen', tage: 93, marge: 18, rabatt: 3, versand: 3, entscheid: ['angenommen', 12], positionen: () => konsole(120) },
  { kunde: 'Beispiel Fördertechnik AG', kontakt: 'Frau Muster', betreff: 'Konsolen für Rollenbahn', tage: 74, marge: 15, versand: 2, entscheid: ['angenommen', 16], positionen: () => konsole(48) },
  { kunde: 'Exempel Holzsysteme AG', kontakt: 'Herr Exempel', betreff: 'Schutzverkleidung Besäumsäge', tage: 55, marge: 15, versand: 4, entscheid: ['abgelehnt', 24, 'Projekt verschoben'], positionen: () => schutz(2) },
  { kunde: 'Probe Verpackungsmaschinen AG', kontakt: 'Herr Probe', betreff: 'Maschinengestell Typ 3', tage: 33, marge: 17, versand: 5, anruf: [13, 'Budget ist bewilligt. Entscheid fällt nach der Sitzung der Geschäftsleitung.'], nf: 0, zweite: 5, positionen: () => gestell(4) },
  { kunde: 'Muster Anlagenservice GmbH', kontakt: 'Herr Muster', betreff: 'Wartungspodest Siloanlage', tage: 26, marge: 15, rabatt: 3, versand: 2, anruf: [10, 'Offerte liegt beim Einkauf, zweite Offerte ist noch ausstehend.'], nf: -2, positionen: podest },
  { kunde: 'Demo Apparatebau AG', kontakt: 'Frau Demo', betreff: 'Edelstahlwanne 1.4301', tage: 9, marge: 16, versand: 2, nf: 2, positionen: () => wanne(12) },
  { kunde: 'Beispiel Fördertechnik AG', kontakt: 'Frau Muster', betreff: 'Rollenförderer Versandhalle', tage: 6, marge: 17, versand: 3, nf: 5, positionen: foerderer },
  { kunde: 'Modell Kältetechnik AG', kontakt: 'Frau Modell', betreff: 'Rohrhalterungen Serie', tage: 3, marge: 15, rabatt: 8, positionen: () => halter(300), notiz: 'Wunschpreis des Kunden liegt bei CHF 8.50 pro Stück.' },
  { kunde: 'Probe Verpackungsmaschinen AG', kontakt: 'Herr Probe', betreff: 'Antriebswellen Nachbestellung', tage: 1, marge: 20, positionen: () => welle(60) },
];

function zuruecksetzen() {
  db = { zaehler: 0, einstellungen: { ...standard }, anfragen: [] };
  const h = datumLokal(new Date());
  try {
    for (const f of FAELLE) {
      const eingang = werktag(plusTage(h, -f.tage));
      const am = (n) => { const t = werktag(plusTage(h, n - f.tage)); stand = t > h ? h : t; };
      stand = eingang > h ? h : eingang;
      const a = neueAnfrage({ kunde: f.kunde, kontakt: f.kontakt, betreff: f.betreff, ort: 'Musterort', notiz: f.notiz });
      let v = a.versionen[0];
      speichereEntwurf(v.id, { ...leereKalkulation(), marge: f.marge, rabatt: f.rabatt ?? 0, positionen: f.positionen(), bedingungen: 'Zahlbar 30 Tage netto. Lieferung ab Werk. Lieferzeit 6 Wochen ab Freigabe der Zeichnungen.' }, 1);
      if (f.versand == null) continue;
      am(f.versand);
      setzeStatus(v.id, 'versandt', { begruendung: 'Beispieldaten' });
      if (f.anruf) {
        am(f.anruf[0]);
        const n = a.nachfassen.find((x) => x.status === 'offen');
        Object.assign(n, { status: 'erledigt', notiz: f.anruf[1] });
        notiere(a, `Nachgefasst (${n.art}): ${n.notiz}`);
        setzeStatus(v.id, 'nachfassen');
        if (f.zweite) {
          const id = neueVersion(a.id).versionen[0].id;
          v = a.versionen.find((x) => x.id === id);
          speichereEntwurf(id, { ...v.daten, rabatt: f.zweite }, 1);
          am(f.anruf[0] + 1);
          setzeStatus(id, 'versandt', { begruendung: 'Beispieldaten' });
          setzeStatus(id, 'nachfassen');
        }
      }
      if (f.entscheid) { am(f.entscheid[1]); setzeStatus(v.id, f.entscheid[0], { grund: f.entscheid[2] }); }
      else {
        const offen = a.nachfassen.find((x) => x.status === 'offen');
        if (offen) offen.faellig = plusTage(h, f.nf);
        else a.nachfassen.push({ id: naechsteId(), anfrage_id: a.id, art: 'Telefon', faellig: plusTage(h, f.nf), status: 'offen', notiz: '' });
      }
    }
  } finally { stand = null; }
  sichere();
}

const routen = [
  ['GET', /^\/uebersicht$/, () => uebersicht()],
  ['POST', /^\/anfragen$/, (m, b) => sicht(neueAnfrage(b))],
  ['GET', /^\/anfragen\/(\d+)$/, (m) => sicht(findeAnfrage(+m[1]))],
  ['PATCH', /^\/anfragen\/(\d+)$/, (m, b) => {
    const a = findeAnfrage(+m[1]);
    const neu = { kunde: text(b.kunde, 'Kunde', true), betreff: text(b.betreff, 'Betreff', true), ort: text(b.ort, 'Ort'), kontakt: text(b.kontakt, 'Kontakt'), notiz: text(b.notiz, 'Notiz') };
    Object.assign(a, neu);
    notiere(a, 'Stammdaten der Anfrage geändert.');
    return sicht(a);
  }],
  ['POST', /^\/anfragen\/(\d+)\/versionen$/, (m) => neueVersion(+m[1])],
  ['POST', /^\/anfragen\/(\d+)\/nachfassen$/, (m, b) => {
    const a = findeAnfrage(+m[1]);
    if (!ARTEN.includes(b.art)) throw fehler('Ungültige Art.');
    if (!istDatum(b.faellig)) throw fehler('Fälligkeitsdatum ungültig.');
    a.nachfassen.push({ id: naechsteId(), anfrage_id: a.id, art: b.art, faellig: b.faellig, status: 'offen', notiz: text(b.notiz, 'Notiz') });
    notiere(a, `Nachfassen geplant: ${b.art} am ${lesbar(b.faellig)}.`);
    return sicht(a);
  }],
  ['POST', /^\/rechnen$/, (m, b) => berechne(b.daten, { mindestmarge: db.einstellungen.mindestmarge })],
  ['PUT', /^\/versionen\/(\d+)$/, (m, b) => speichereEntwurf(+m[1], b.daten, b.rev)],
  ['DELETE', /^\/versionen\/(\d+)$/, (m) => {
    const [a, v] = findeVersion(+m[1]);
    if (v.status !== 'entwurf') throw fehler('Nur Entwürfe können verworfen werden.');
    a.versionen = a.versionen.filter((x) => x !== v);
    notiere(a, `Entwurf v${v.nr} verworfen.`);
    return sicht(a);
  }],
  ['POST', /^\/versionen\/(\d+)\/status$/, (m, b) => setzeStatus(+m[1], b.nach, b)],
  ['GET', /^\/nachfassen$/, () => ({ heute: heute(), aktionen: db.anfragen
    .flatMap((a) => a.nachfassen.filter((n) => n.status === 'offen').map((n) => {
      const v = [...a.versionen].reverse().find((x) => ['versandt', 'nachfassen'].includes(x.status));
      return { ...n, nr: a.nr, kunde: a.kunde, betreff: a.betreff, kontakt: a.kontakt, netto: v?.ergebnis.netto ?? null, versandtAm: v?.versandt_am ?? null, gueltigBis: v?.gueltig_bis ?? null };
    }))
    .sort((x, y) => x.faellig.localeCompare(y.faellig)) })],
  ['POST', /^\/nachfassen\/(\d+)\/erledigen$/, (m, b) => {
    const [a, n] = findeAktion(+m[1]);
    n.notiz = text(b.notiz, 'Ergebnis des Nachfassens', true);
    n.status = 'erledigt';
    notiere(a, `Nachgefasst (${n.art}): ${n.notiz}`);
    for (const v of a.versionen) if (v.status === 'versandt') { v.status = 'nachfassen'; notiere(a, 'Status automatisch von versandt auf Nachfassen gesetzt.'); }
    return sicht(a);
  }],
  ['POST', /^\/nachfassen\/(\d+)\/verschieben$/, (m, b) => {
    const [a, n] = findeAktion(+m[1]);
    if (!istDatum(b.faellig)) throw fehler('Neues Datum ungültig.');
    if (b.faellig < heute()) throw fehler('Das neue Datum darf nicht in der Vergangenheit liegen.');
    notiere(a, `Nachfassen (${n.art}) verschoben von ${lesbar(n.faellig)} auf ${lesbar(b.faellig)}.` + (text(b.grund, 'Grund') ? ` Grund: ${text(b.grund, 'Grund')}` : ''));
    n.faellig = b.faellig;
    return sicht(a);
  }],
  ['GET', /^\/einstellungen$/, () => structuredClone(db.einstellungen)],
  ['PUT', /^\/einstellungen$/, (m, b) => setzeEinstellungen(b)],
  ['POST', /^\/zuruecksetzen$/, () => { zuruecksetzen(); return { ok: true }; }],
];

export async function api(pfad, methode = 'GET', body = {}) {
  lies();
  for (const [meth, muster, fn] of routen) {
    const m = meth === methode && pfad.match(muster);
    if (!m) continue;
    const r = fn(m, body);
    if (methode !== 'GET' && pfad !== '/rechnen') sichere();
    return r;
  }
  throw fehler('Nicht gefunden.');
}
export const speicherVerfuegbar = () => ablageOk;
