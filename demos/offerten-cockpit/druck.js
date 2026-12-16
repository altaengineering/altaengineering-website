import { fuerDruck } from './speicher.js';
// Druckansicht für den Kunden. Enthält bewusst keine Kosten, Zuschläge oder Margen:
// sie liest nur Bezeichnung, Menge, Einheit, Preise und Summen.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const chf = (r) => {
  const [g, d] = (Math.abs(r) / 100).toFixed(2).split('.');
  return `${r < 0 ? '-' : ''}${g.replace(/\B(?=(\d{3})+(?!\d))/g, '’')}.${d}`;
};
const datum = (iso) => (iso ? iso.split('-').reverse().join('.') : '');
const mengeText = (m) => String(m).replace(/\B(?=(\d{3})+(?!\d))/, '’');

function druckansicht(a, v, e) {
  const erg = v.ergebnis, d = v.daten;
  const zeilen = d.positionen.map((p, i) => `
    <tr><td>${i + 1}</td><td>${esc(p.bezeichnung)}</td><td class="r">${mengeText(p.menge)} ${esc(p.einheit)}</td>
    <td class="r">${chf(erg.positionen[i].einzelpreis)}</td><td class="r">${chf(erg.positionen[i].total)}</td></tr>`).join('');
  const staffeln = d.positionen.map((p, i) => erg.positionen[i].staffeln.length ? `
    <h3>Staffelpreise zu Position ${i + 1} (zur Information${d.rabatt ? ', vor Rabatt' : ''}, exkl. MWST)</h3>
    <table class="staffel"><thead><tr><th>Menge</th><th class="r">Einzelpreis CHF</th><th class="r">Betrag CHF</th></tr></thead><tbody>
    ${erg.positionen[i].staffeln.map((s) => `<tr><td>${mengeText(s.menge)} ${esc(p.einheit)}</td><td class="r">${chf(s.einzelpreis)}</td><td class="r">${chf(s.total)}</td></tr>`).join('')}
    </tbody></table>` : '').join('');
  return `<div class="demo">Demo mit Beispieldaten. Alle Firmen und Zahlen sind erfunden. Daten bleiben in Ihrem Browser.</div>
<header><div><strong>${esc(e.firma)}</strong><br><span class="klein">${esc(e.firmaZeile)}</span></div>
<div>${esc(a.kunde)}<br>${a.kontakt ? esc(a.kontakt) + '<br>' : ''}${esc(a.ort)}</div></header>
${v.status === 'entwurf' ? '<div class="entwurf">Entwurf, nicht zur Weitergabe.</div>' : ''}
${v.status === 'ersetzt' ? '<div class="entwurf">Diese Version wurde durch eine neuere ersetzt.</div>' : ''}
<h1>Offerte ${esc(a.nr)}, Version ${v.nr}</h1>
<div>${esc(a.betreff)}</div>
<div class="klein">${v.versandt_am ? `Datum ${datum(v.versandt_am)}, gültig bis ${datum(v.gueltig_bis)}` : 'Noch nicht versandt'}</div>
<p>${esc(d.einleitung)}</p>
<table><thead><tr><th>Pos.</th><th>Bezeichnung</th><th class="r">Menge</th><th class="r">Einzelpreis CHF</th><th class="r">Betrag CHF</th></tr></thead><tbody>${zeilen}</tbody></table>
<table class="summe"><tbody>
  <tr><td>Zwischensumme</td><td class="r">${chf(erg.zwischensumme)}</td></tr>
  ${erg.rabattBetrag ? `<tr><td>Rabatt ${d.rabatt} %</td><td class="r">-${chf(erg.rabattBetrag)}</td></tr><tr><td>Netto</td><td class="r">${chf(erg.netto)}</td></tr>` : ''}
  <tr><td>MWST ${d.mwst} %</td><td class="r">${chf(erg.mwstBetrag)}</td></tr>
  ${erg.rundungsdifferenz ? `<tr><td>Rundung auf 5 Rappen</td><td class="r">${chf(erg.rundungsdifferenz)}</td></tr>` : ''}
  <tr class="total"><td>Total CHF inkl. MWST</td><td class="r">${chf(erg.total)}</td></tr>
</tbody></table>
${staffeln}
<p>${esc(d.bedingungen)}</p>
<p>Freundliche Grüsse
${esc(e.firma)}</p>
<p class="nur-schirm klein">Drucken oder als PDF speichern: Ctrl+P.</p>
`;
}

const blatt = document.getElementById('blatt');
function zeige() {
  try {
    const { a, v, e } = fuerDruck(Number(location.hash.slice(1)));
    blatt.innerHTML = druckansicht(a, v, e);
    document.title = `Offerte ${a.nr} v${v.nr} (Demo)`;
  } catch (x) { blatt.textContent = x.message; }
}
window.addEventListener('hashchange', zeige);
zeige();
