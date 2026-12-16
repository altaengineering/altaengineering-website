// Kalkulationsengine. Reine Funktionen, keine Datenbank, keine Uhr.
// Alle Geldbeträge sind Rappen (CHF 12.35 = 1235). Gerundet wird nur an diesen Stellen:
//   1. Einzelpreis einer Position: auf 5 Rappen
//   2. Positionstotal (Einzelpreis x Menge): auf 1 Rappen
//   3. Rabattbetrag: auf 5 Rappen
//   4. MWST-Betrag: auf 1 Rappen
//   5. Offertentotal inkl. MWST: auf 5 Rappen, die Differenz wird ausgewiesen

const sauber = (x) => Number(x.toPrecision(12)); // entfernt Gleitkomma-Rauschen vor dem Runden

export function rundeRappen(x) {
  const s = sauber(x);
  return s < 0 ? -Math.round(-s) : Math.round(s);
}

export function rundeFuenfer(x) {
  return rundeRappen(x / 5) * 5;
}

export const ARTEN = ['material', 'zeit', 'ruesten', 'neben'];

const istZahl = (v) => typeof v === 'number' && Number.isFinite(v);

export function pruefeEingaben(daten) {
  const fehler = [];
  const zahl = (v, name, { min = 0, max = 1e12 } = {}) => {
    if (!istZahl(v) || v < min || v > max) fehler.push(`${name}: Zahl zwischen ${min} und ${max} erwartet.`);
  };
  if (!daten || typeof daten !== 'object') return ['Kalkulation fehlt.'];
  const z = daten.zuschlaege ?? {};
  zahl(z.material, 'Materialgemeinkosten %', { max: 500 });
  zahl(z.verwaltung, 'Verwaltung und Vertrieb %', { max: 500 });
  zahl(z.risiko, 'Risiko %', { max: 500 });
  zahl(daten.marge, 'Zielmarge %', { max: 95 });
  zahl(daten.rabatt, 'Rabatt %', { max: 100 });
  zahl(daten.mwst, 'MWST %', { max: 100 });
  if (!Array.isArray(daten.positionen)) return [...fehler, 'Positionen fehlen.'];
  daten.positionen.forEach((p, i) => {
    const wo = `Position ${i + 1}`;
    if (!istZahl(p.menge) || p.menge <= 0 || p.menge > 1e7) fehler.push(`${wo}: Menge muss grösser als 0 sein.`);
    if (p.preisManuell != null) zahl(p.preisManuell, `${wo}: Einzelpreis von Hand`);
    for (const s of p.staffeln ?? []) {
      if (!istZahl(s) || s <= 0 || s > 1e7) fehler.push(`${wo}: Staffelmengen müssen grösser als 0 sein.`);
    }
    if (!Array.isArray(p.zeilen)) { fehler.push(`${wo}: Kostenzeilen fehlen.`); return; }
    p.zeilen.forEach((k, j) => {
      const zw = `${wo}, Zeile ${j + 1}`;
      switch (k.art) {
        case 'material': zahl(k.mengeProStk, `${zw}: Menge pro Stück`); zahl(k.preis, `${zw}: Preis pro Einheit`); break;
        case 'zeit': zahl(k.minutenProStk, `${zw}: Minuten pro Stück`); zahl(k.ansatz, `${zw}: Stundenansatz`); break;
        case 'ruesten': zahl(k.minuten, `${zw}: Rüstminuten pro Los`); zahl(k.ansatz, `${zw}: Stundenansatz`); break;
        case 'neben':
          zahl(k.betrag, `${zw}: Betrag`);
          if (k.basis !== 'los' && k.basis !== 'stueck') fehler.push(`${zw}: Basis muss «pro Los» oder «pro Stück» sein.`);
          break;
        default: fehler.push(`${zw}: unbekannte Art «${k.art}».`);
      }
    });
  });
  return fehler;
}

/** Kosten einer Position bei einer bestimmten Menge, ungerundet in Rappen. */
export function kostenBeiMenge(zeilen, menge, zuschlaege) {
  let material = 0, zeit = 0, ruesten = 0, neben = 0, minuten = 0;
  for (const k of zeilen) {
    if (k.art === 'material') material += k.mengeProStk * k.preis * menge;
    else if (k.art === 'zeit') { zeit += (k.minutenProStk / 60) * k.ansatz * menge; minuten += k.minutenProStk * menge; }
    else if (k.art === 'ruesten') { ruesten += (k.minuten / 60) * k.ansatz; minuten += k.minuten; }
    else if (k.art === 'neben') neben += k.basis === 'stueck' ? k.betrag * menge : k.betrag;
  }
  const materialzuschlag = material * zuschlaege.material / 100;
  const herstellkosten = material + materialzuschlag + zeit + ruesten + neben;
  const verwaltung = herstellkosten * zuschlaege.verwaltung / 100;
  const risiko = herstellkosten * zuschlaege.risiko / 100;
  return {
    material, materialzuschlag, zeit, ruesten, neben, minuten,
    herstellkosten, verwaltung, risiko,
    selbstkosten: herstellkosten + verwaltung + risiko,
  };
}

function preisFuer(kosten, menge, marge, preisManuell) {
  const einzelpreis = preisManuell != null
    ? rundeFuenfer(preisManuell)
    : rundeFuenfer(kosten.selbstkosten / menge / (1 - marge / 100));
  return { einzelpreis, total: rundeRappen(einzelpreis * menge) };
}

const margeProzent = (erloes, kosten) => (erloes > 0 ? sauber((erloes - kosten) / erloes * 100) : null);

export function berechne(daten, { mindestmarge }) {
  const fehler = pruefeEingaben(daten);
  if (fehler.length) { const e = new Error(fehler.join(' ')); e.status = 400; e.fehler = fehler; throw e; }

  const positionen = daten.positionen.map((p) => {
    const kosten = kostenBeiMenge(p.zeilen, p.menge, daten.zuschlaege);
    const preis = preisFuer(kosten, p.menge, daten.marge, p.preisManuell);
    const staffeln = [...new Set(p.staffeln ?? [])].sort((a, b) => a - b).map((q) => {
      const kq = kostenBeiMenge(p.zeilen, q, daten.zuschlaege);
      const pq = preisFuer(kq, q, daten.marge, null);
      return { menge: q, ...pq, selbstkosten: rundeRappen(kq.selbstkosten), margeProzent: margeProzent(pq.total, kq.selbstkosten) };
    });
    return {
      ...preis,
      kosten: Object.fromEntries(Object.entries(kosten).map(([k, v]) => [k, k === 'minuten' ? sauber(v) : rundeRappen(v)])),
      margeProzent: margeProzent(preis.total, kosten.selbstkosten),
      staffeln,
    };
  });

  const zwischensumme = positionen.reduce((s, p) => s + p.total, 0);
  const selbstkosten = positionen.reduce((s, p) => s + p.kosten.selbstkosten, 0);
  const rabattBetrag = rundeFuenfer(zwischensumme * daten.rabatt / 100);
  const netto = zwischensumme - rabattBetrag;
  const mwstBetrag = rundeRappen(netto * daten.mwst / 100);
  const total = rundeFuenfer(netto + mwstBetrag);
  const marge = margeProzent(netto, selbstkosten);

  let ampel = 'ok';
  const hinweise = [];
  if (positionen.length === 0 || zwischensumme === 0) {
    ampel = 'leer';
    hinweise.push('Die Offerte hat noch keinen Wert.');
  } else if (netto < selbstkosten) {
    ampel = 'verlust';
    hinweise.push('Der Nettopreis liegt unter den Selbstkosten. Diese Offerte kann nicht versandt werden.');
  } else if (marge < mindestmarge) {
    ampel = 'unter_mindestmarge';
    hinweise.push(`Die Marge liegt unter der Mindestmarge von ${mindestmarge} %. Versand nur mit Begründung.`);
  }

  // Höchster Rabatt, bei dem die Mindestmarge noch gehalten wird (auf 0.1 % abgerundet).
  let maxRabatt = null;
  if (zwischensumme > 0 && mindestmarge < 100) {
    const nettoMin = selbstkosten / (1 - mindestmarge / 100);
    maxRabatt = Math.max(0, Math.floor(sauber((1 - nettoMin / zwischensumme) * 1000)) / 10);
    // Die 5-Rappen-Rundung des Rabatts kann die Grenze knapp reissen.
    while (maxRabatt > 0 && (margeProzent(zwischensumme - rundeFuenfer(zwischensumme * maxRabatt / 100), selbstkosten) ?? -1) < mindestmarge) {
      maxRabatt = sauber(maxRabatt - 0.1);
    }
  }

  return {
    positionen, zwischensumme, selbstkosten, rabattBetrag, netto,
    mwstBetrag, total, rundungsdifferenz: total - (netto + mwstBetrag),
    margeProzent: marge, deckungsbetrag: netto - selbstkosten,
    maxRabatt, ampel, hinweise,
  };
}
