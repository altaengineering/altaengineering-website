// Die Offerte, wie sie der Kunde erhält. Enthält bewusst keine Kosten, Zuschläge oder Margen:
// gelesen werden nur Bezeichnung, Menge, Einheit, Preise und Summen.
import { esc, chf, datum, franken } from '../gemeinsam/ui.js?v=4';

const ZEICHEN = '<svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true"><path d="M2 42V2h40v40z" fill="#17222e"/><path d="M10 33V11l12 13 12-13v22" fill="none" stroke="#ffb020" stroke-width="4.500" stroke-linejoin="round"/></svg>';

export function offerte(a, v, e) {
  const erg = v.ergebnis, d = v.daten;
  const stempel = { entwurf: 'Entwurf', ersetzt: 'Ersetzt', angenommen: 'Angenommen', abgelehnt: 'Abgelehnt' }[v.status];
  const staffeln = d.positionen.map((p, i) => erg.positionen[i].staffeln.length ? `
    <section class="staffeln"><h3>Staffelpreise zu Position ${i + 1}</h3>
    <div class="kacheln">${erg.positionen[i].staffeln.map((s) => `<div><span>ab ${franken(s.menge)} ${esc(p.einheit)}</span><b>${chf(s.einzelpreis)}</b></div>`).join('')}</div>
    <p class="fein">Einzelpreise in CHF, exkl. MWST${d.rabatt ? ', vor Rabatt' : ''}.</p></section>` : '').join('');
  return `<article class="blatt">
    <header class="kopfzeile"><div class="firma">${ZEICHEN}<div><b>${esc(e.firma)}</b><span>${esc(e.firmaZeile)}</span></div></div>
      ${stempel ? `<span class="stempel ${v.status}">${stempel}</span>` : ''}</header>
    <div class="adresse"><div><b>${esc(a.kunde)}</b>${a.kontakt ? `<br>${esc(a.kontakt)}` : ''}${a.ort ? `<br>${esc(a.ort)}` : ''}</div>
      <dl><dt>Offerte</dt><dd>${esc(a.nr)}, Version ${v.nr}</dd><dt>Datum</dt><dd>${v.versandt_am ? datum(v.versandt_am) : 'noch nicht versandt'}</dd>
        ${v.gueltig_bis ? `<dt>Gültig bis</dt><dd>${datum(v.gueltig_bis)}</dd>` : ''}</dl></div>
    <h1>${esc(a.betreff)}</h1>
    <p>${esc(d.einleitung)}</p>
    <table><thead><tr><th>Pos.</th><th>Bezeichnung</th><th class="r">Menge</th><th class="r">Preis</th><th class="r">Betrag CHF</th></tr></thead>
      <tbody>${d.positionen.map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.bezeichnung) || '<i>ohne Bezeichnung</i>'}</td><td class="r">${franken(p.menge)} ${esc(p.einheit)}</td>
        <td class="r">${chf(erg.positionen[i].einzelpreis)}</td><td class="r">${chf(erg.positionen[i].total)}</td></tr>`).join('')}</tbody></table>
    <table class="summen"><tbody>
      <tr><td>Zwischensumme</td><td class="r">${chf(erg.zwischensumme)}</td></tr>
      ${erg.rabattBetrag ? `<tr><td>Rabatt ${d.rabatt} %</td><td class="r">-${chf(erg.rabattBetrag)}</td></tr><tr><td>Netto</td><td class="r">${chf(erg.netto)}</td></tr>` : ''}
      <tr><td>MWST ${d.mwst} %</td><td class="r">${chf(erg.mwstBetrag)}</td></tr>
      ${erg.rundungsdifferenz ? `<tr><td>Rundung</td><td class="r">${chf(erg.rundungsdifferenz)}</td></tr>` : ''}
      <tr class="total"><td>Total CHF</td><td class="r">${chf(erg.total)}</td></tr></tbody></table>
    ${staffeln}
    <h3>Bedingungen</h3><p>${esc(d.bedingungen)}</p>
    <div class="unterschrift"><div><span>Freundliche Grüsse</span><b>${esc(e.firma)}</b></div><div><span>Auftrag erteilt: Ort, Datum, Unterschrift</span><i></i></div></div>
  </article>`;
}
