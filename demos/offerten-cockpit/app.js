// Oberfläche der Demo.
import { api, uebergabe, exportAlles, exportCsv, speicherVerfuegbar } from './speicher.js';
const $ = (s, w = document) => w.querySelector(s);
const inhalt = $('#inhalt');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const chf = (r) => {
  if (r == null) return 'offen';
  const [g, d] = (Math.abs(r) / 100).toFixed(2).split('.');
  return `${r < 0 ? '-' : ''}${g.replace(/\B(?=(\d{3})+(?!\d))/g, '’')}.${d}`;
};
const prozent = (p) => (p == null ? 'keine Angabe' : `${(Math.round(p * 10) / 10).toFixed(1)} %`);
const datum = (iso) => (iso ? iso.split('-').reverse().join('.') : '');
const NAMEN = { neu: 'Neu', entwurf: 'Entwurf', versandt: 'Versandt', nachfassen: 'Nachfassen', angenommen: 'Angenommen', abgelehnt: 'Abgelehnt', ersetzt: 'Ersetzt', offen: 'Offen', erledigt: 'Erledigt', hinfaellig: 'Hinfällig' };
const marke = (s) => `<span class="status ${s}">${NAMEN[s]}</span>`;

function lade(name, typ, inhalt) {
  const url = URL.createObjectURL(new Blob([inhalt], { type: typ }));
  const l = document.createElement('a');
  l.href = url; l.download = name; l.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-export]');
  if (!b) return;
  const was = b.dataset.export;
  if (was === 'csv') lade('offerten.csv', 'text/csv', exportCsv());
  else if (was === 'json') lade('offerten.json', 'application/json', JSON.stringify(exportAlles(), null, 2));
  else lade('projektuebergabe.json', 'application/json', JSON.stringify(uebergabe(Number(was)), null, 2));
});

let meldungsUhr;
function melde(t) {
  $('#meldung').textContent = t;
  clearTimeout(meldungsUhr);
  meldungsUhr = setTimeout(() => { $('#meldung').textContent = ''; }, 4500);
}

// Dialog mit Feldern. Bleibt bei einem Fehler aus `aktion` offen und zeigt ihn an.
function frage({ titel, text = '', felder = [], ok, aktion }) {
  const d = $('#dialog');
  $('#dialog-titel').textContent = titel;
  $('#dialog-text').textContent = text;
  $('#dialog-ok').textContent = ok;
  $('#dialog-fehler').textContent = '';
  $('#dialog-felder').innerHTML = felder.map((f) => `<label class="feld">${esc(f.name)}${
    f.optionen ? `<select name="${f.id}">${f.optionen.map((o) => `<option>${esc(o)}</option>`).join('')}</select>`
    : `<input name="${f.id}" type="${f.typ ?? 'text'}" value="${esc(f.wert ?? '')}">`}</label>`).join('');
  d.querySelector('form').onsubmit = async (ev) => {
    if (ev.submitter?.value !== 'ja') return;
    ev.preventDefault();
    const werte = Object.fromEntries(felder.map((f) => [f.id, d.querySelector(`[name="${f.id}"]`).value]));
    try { await aktion(werte); d.close(); } catch (e) { $('#dialog-fehler').textContent = e.message; }
  };
  d.showModal();
}

// ---------- Pipeline
async function seitePipeline() {
  const u = await api('/uebersicht');
  inhalt.innerHTML = `
    <h1>Pipeline</h1>
    <p class="klein">Offerten kalkulieren und nachfassen. Positionen werden von Hand erfasst, Zeichnungen werden nicht ausgelesen.</p>
    <div class="kennzahlen">
      <div class="kennzahl"><b>${u.offen}</b><span>offene Anfragen, davon ${u.beimKunden} beim Kunden</span></div>
      <div class="kennzahl"><b>${u.faellig}</b><span>Nachfassen fällig</span></div>
      <div class="kennzahl"><b>${u.abschlussquote == null ? 'keine' : u.abschlussquote + ' %'}</b><span>Abschlussquote (${u.gewonnen} von ${u.entschieden} entschiedenen)</span></div>
      <div class="kennzahl"><b>${chf(u.offertenwertOffen)}</b><span>CHF Offertenwert beim Kunden, netto</span></div>
    </div>
    <div class="karte">
      <div class="raster">
        <label class="feld">Suchen<input id="suche" type="search" placeholder="Kunde, Betreff, Nummer"></label>
        <label class="feld">Status<select id="filter"><option value="">Alle</option>${['entwurf', 'versandt', 'nachfassen', 'angenommen', 'abgelehnt'].map((s) => `<option value="${s}">${NAMEN[s]}</option>`).join('')}</select></label>
      </div>
      <table class="liste"><thead><tr><th>Offerte</th><th>Kunde und Betreff</th><th>Status</th><th class="r">Netto CHF</th><th class="r">Marge</th><th>Nächstes Nachfassen</th></tr></thead><tbody></tbody></table>
      <p class="klein" id="leer" hidden>Keine Treffer.</p>
      <div class="knoepfe">
        <button type="button" data-export="csv">Export CSV (Excel)</button>
        <button type="button" data-export="json">Export JSON</button>
      </div>
    </div>`;
  const zeichne = () => {
    const q = $('#suche').value.toLowerCase(), f = $('#filter').value;
    const l = u.anfragen.filter((a) => (!f || a.status === f) && (!q || `${a.nr} ${a.kunde} ${a.betreff}`.toLowerCase().includes(q)));
    $('#leer').hidden = l.length > 0;
    $('table.liste tbody').innerHTML = l.map((a) => `<tr>
      <td><a href="#/a/${a.id}">${esc(a.nr)}</a></td>
      <td class="gross"><strong>${esc(a.kunde)}</strong><br><span class="klein">${esc(a.betreff)}</span></td>
      <td>${marke(a.status)}</td>
      <td class="r">${a.netto == null ? '' : chf(a.netto)}</td>
      <td class="r">${a.margeProzent == null ? '' : prozent(a.margeProzent)}</td>
      <td>${a.naechstesNachfassen ? (a.faellig ? `<span class="status faellig">fällig seit ${datum(a.naechstesNachfassen)}</span>` : datum(a.naechstesNachfassen)) : ''}</td>
    </tr>`).join('');
  };
  $('#suche').oninput = $('#filter').onchange = zeichne;
  zeichne();
}

// ---------- Nachfassen
function aktionHtml(n, heute, mitKunde) {
  return `<div class="aktion"><div class="was">
      ${mitKunde ? `<a href="#/a/${n.anfrage_id}">${esc(n.nr)}</a> <strong>${esc(n.kunde)}</strong><br>` : ''}
      ${esc(n.art)} am ${datum(n.faellig)} ${n.status !== 'offen' ? marke(n.status) : n.faellig <= heute ? '<span class="status faellig">fällig</span>' : ''}
      ${n.notiz ? `<br><span class="klein">${esc(n.notiz)}</span>` : ''}
    </div>${n.status === 'offen' ? `<button data-erledigen="${n.id}">Erledigen</button><button data-verschieben="${n.id}" data-datum="${n.faellig}">Verschieben</button>` : ''}</div>`;
}
function bindeAktionen(neuLaden) {
  inhalt.querySelectorAll('[data-erledigen]').forEach((b) => b.onclick = () => frage({
    titel: 'Nachfassen erledigen', ok: 'Als erledigt protokollieren',
    felder: [{ id: 'notiz', name: 'Was kam dabei heraus?' }],
    aktion: async (w) => { await api(`/nachfassen/${b.dataset.erledigen}/erledigen`, 'POST', w); melde('Nachfassen protokolliert.'); await neuLaden(); },
  }));
  inhalt.querySelectorAll('[data-verschieben]').forEach((b) => b.onclick = () => frage({
    titel: 'Nachfassen verschieben', ok: 'Verschieben',
    felder: [{ id: 'faellig', name: 'Neues Datum', typ: 'date', wert: b.dataset.datum }, { id: 'grund', name: 'Grund (freiwillig)' }],
    aktion: async (w) => { await api(`/nachfassen/${b.dataset.verschieben}/verschieben`, 'POST', w); melde('Nachfassen verschoben.'); await neuLaden(); },
  }));
}
async function seiteNachfassen() {
  const d = await api('/nachfassen');
  inhalt.innerHTML = `<h1>Nachfassen</h1><div class="karte">${d.aktionen.length ? d.aktionen.map((n) => aktionHtml(n, d.heute, true)).join('') : '<p class="klein">Nichts offen. Beim Versand einer Offerte wird automatisch ein Nachfassen geplant.</p>'}</div>`;
  bindeAktionen(seiteNachfassen);
}

// ---------- Neue Anfrage
function seiteNeu() {
  inhalt.innerHTML = `<h1>Neue Anfrage</h1>
    <form class="karte" id="f"><div class="raster">
      <label class="feld">Kunde (Firma)<input name="kunde" required></label>
      <label class="feld">Ort<input name="ort"></label>
      <label class="feld">Kontaktperson<input name="kontakt"></label>
      <label class="feld">Betreff<input name="betreff" required></label>
      <label class="feld breit">Interne Notiz<textarea name="notiz"></textarea></label>
    </div><div class="knoepfe"><button class="primaer">Anfrage anlegen und kalkulieren</button></div></form>`;
  $('#f').onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      const a = await api('/anfragen', 'POST', Object.fromEntries(new FormData(ev.target)));
      location.hash = `#/a/${a.id}`;
    } catch (e) { melde(e.message); }
  };
}

// ---------- Anfrage mit Editor
const NEUE_ZEILE = {
  material: () => ({ art: 'material', text: '', mengeProStk: 1, einheit: 'kg', preis: 0 }),
  zeit: () => ({ art: 'zeit', text: '', minutenProStk: 10, ansatz: 11000 }),
  ruesten: () => ({ art: 'ruesten', text: '', minuten: 60, ansatz: 11000 }),
  neben: () => ({ art: 'neben', text: '', betrag: 0, basis: 'los' }),
};
const ARTNAME = { material: 'Material', zeit: 'Zeit', ruesten: 'Rüsten', neben: 'Nebenkosten' };
const FELDER = {
  material: [['mengeProStk', 'Menge pro Stück'], ['preis', 'CHF pro Einheit', 'chf']],
  zeit: [['minutenProStk', 'Minuten pro Stück'], ['ansatz', 'CHF pro Stunde', 'chf']],
  ruesten: [['minuten', 'Minuten pro Los'], ['ansatz', 'CHF pro Stunde', 'chf']],
  neben: [['betrag', 'Betrag CHF', 'chf'], ['basis', 'Basis', 'basis']],
};

let ungesichert = false;
window.addEventListener('beforeunload', (e) => { if (ungesichert) e.preventDefault(); });

async function seiteAnfrage(id, versionId) {
  const a = await api(`/anfragen/${id}`);
  const v = a.versionen.find((x) => x.id === versionId) ?? a.versionen.find((x) => x.status === 'entwurf') ?? a.versionen[0];
  const laden = (vid = v?.id) => seiteAnfrage(id, vid);
  const entwurf = v?.status === 'entwurf';
  const d = v ? structuredClone(v.daten) : null;
  let erg = v?.ergebnis;
  ungesichert = false;

  inhalt.innerHTML = `
    <h1>${esc(a.nr)}: ${esc(a.betreff)}</h1>
    <p class="klein">${esc(a.kunde)}${a.ort ? ', ' + esc(a.ort) : ''}${a.kontakt ? ' · ' + esc(a.kontakt) : ''} · Eingang ${datum(a.eingang)}
      <button id="stammdaten">Stammdaten ändern</button></p>
    ${a.notiz ? `<p>${esc(a.notiz)}</p>` : ''}
    <div class="versionen">${a.versionen.map((x) => `<button data-version="${x.id}" aria-pressed="${x.id === v.id}">v${x.nr}&nbsp;${marke(x.status)}</button>`).join('')}
      ${!a.versionen.some((x) => ['entwurf', 'angenommen'].includes(x.status)) ? '<button id="neue-version">Neue Version anlegen</button>' : ''}</div>
    ${v ? `<div class="editor"><div>
      ${entwurf ? '' : `<div class="karte klein">Version ${v.nr} ist eingefroren${v.versandt_am ? `, versandt am ${datum(v.versandt_am)}, gültig bis ${datum(v.gueltig_bis)}` : ''}.${v.grund ? ' Grund: ' + esc(v.grund) : ''}</div>`}
      <fieldset id="felder" class="blank" ${entwurf ? '' : 'disabled'}></fieldset>
      </div>
      <aside class="summe"><div class="karte"><h2>Ergebnis</h2><div id="summe"></div><div class="knoepfe" id="status-knoepfe"></div></div></aside>
    </div>` : '<div class="karte">Keine Version vorhanden.</div>'}
    <div class="karte"><h2>Nachfassen</h2>
      ${a.nachfassen.length ? a.nachfassen.map((n) => aktionHtml(n, a.heute, false)).join('') : '<p class="klein">Noch nichts geplant.</p>'}
      <div class="knoepfe"><button id="nf-neu">Nachfassen planen</button></div></div>
    <div class="karte"><h2>Protokoll</h2><ul class="protokoll">${a.protokoll.map((p) => `<li><time>${new Date(p.zeit).toLocaleString('de-CH', { dateStyle: 'short', timeStyle: 'short' })}</time>${esc(p.text)}</li>`).join('')}</ul></div>`;

  inhalt.querySelectorAll('[data-version]').forEach((b) => b.onclick = () => { if (verwerfenOk()) laden(+b.dataset.version); });
  const verwerfenOk = () => !ungesichert || confirm('Es gibt ungesicherte Änderungen. Verwerfen?');
  $('#neue-version')?.addEventListener('click', async () => {
    try { const n = await api(`/anfragen/${id}/versionen`, 'POST'); laden(n.versionen[0].id); } catch (e) { melde(e.message); }
  });
  $('#stammdaten').onclick = () => frage({
    titel: 'Stammdaten ändern', ok: 'Speichern',
    felder: [{ id: 'kunde', name: 'Kunde', wert: a.kunde }, { id: 'ort', name: 'Ort', wert: a.ort }, { id: 'kontakt', name: 'Kontaktperson', wert: a.kontakt }, { id: 'betreff', name: 'Betreff', wert: a.betreff }, { id: 'notiz', name: 'Interne Notiz', wert: a.notiz }],
    aktion: async (w) => { await api(`/anfragen/${id}`, 'PATCH', w); await laden(); },
  });
  $('#nf-neu').onclick = () => frage({
    titel: 'Nachfassen planen', ok: 'Planen',
    felder: [{ id: 'art', name: 'Art', optionen: ['Telefon', 'E-Mail', 'Besuch'] }, { id: 'faellig', name: 'Fällig am', typ: 'date', wert: a.heute }, { id: 'notiz', name: 'Notiz (freiwillig)' }],
    aktion: async (w) => { await api(`/anfragen/${id}/nachfassen`, 'POST', w); await laden(); },
  });
  bindeAktionen(() => laden());
  if (!v) return;

  const felder = $('#felder');
  function zeichneFelder() {
    felder.innerHTML = `
      ${d.positionen.map((p, i) => `<div class="position" data-p="${i}">
        <div class="raster">
          <label class="feld breit">Position ${i + 1}: Bezeichnung (steht auf der Offerte)<input data-feld="bezeichnung" value="${esc(p.bezeichnung)}"></label>
          <label class="feld">Menge<input data-feld="menge" type="number" step="any" min="0" value="${p.menge}"></label>
          <label class="feld">Einheit<input data-feld="einheit" value="${esc(p.einheit)}"></label>
          <label class="feld">Staffelmengen, mit Komma getrennt<input data-feld="staffeln" value="${(p.staffeln ?? []).join(', ')}"></label>
          <label class="feld">Einzelpreis von Hand (CHF, leer = gerechnet)<input data-feld="preisManuell" type="number" step="0.05" min="0" value="${p.preisManuell != null ? p.preisManuell / 100 : ''}"></label>
        </div>
        ${p.zeilen.map((k, j) => `<div class="zeile" data-z="${j}">
          <label class="feld">Art<select data-zfeld="art">${Object.entries(ARTNAME).map(([w, n]) => `<option value="${w}" ${w === k.art ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <label class="feld zt">Beschreibung (intern)<input data-zfeld="text" value="${esc(k.text)}"></label>
          ${FELDER[k.art].map(([f, n, t]) => t === 'basis'
            ? `<label class="feld">${n}<select data-zfeld="basis"><option value="los" ${k.basis === 'los' ? 'selected' : ''}>pro Los</option><option value="stueck" ${k.basis === 'stueck' ? 'selected' : ''}>pro Stück</option></select></label>`
            : `<label class="feld">${n}<input data-zfeld="${f}" ${t ? 'data-chf' : ''} type="number" step="any" min="0" value="${t === 'chf' ? k[f] / 100 : k[f]}"></label>`).join('')}
          <button type="button" data-zeile-weg aria-label="Zeile entfernen">&#215;</button>
        </div>`).join('')}
        <div class="knoepfe">
          ${Object.entries(ARTNAME).map(([w, n]) => `<button type="button" data-zeile-neu="${w}">+ ${n}</button>`).join('')}
          <button type="button" data-position-weg>Position entfernen</button>
        </div>
        <div data-staffel></div>
      </div>`).join('')}
      <div class="knoepfe frei"><button type="button" id="position-neu">+ Position</button></div>
      <div class="karte"><h2>Zuschläge und Konditionen</h2><div class="raster">
        ${[['zuschlaege.material', 'Materialgemeinkosten %'], ['zuschlaege.verwaltung', 'Verwaltung und Vertrieb %'], ['zuschlaege.risiko', 'Risiko %'], ['marge', 'Zielmarge % vom Erlös'], ['rabatt', 'Rabatt %'], ['mwst', 'MWST %']]
          .map(([f, n]) => `<label class="feld">${n}<input data-kopf="${f}" type="number" step="any" min="0" value="${f.split('.').reduce((o, k) => o[k], d)}"></label>`).join('')}
        <label class="feld breit">Einleitung auf der Offerte<textarea data-kopf="einleitung">${esc(d.einleitung)}</textarea></label>
        <label class="feld breit">Bedingungen auf der Offerte<textarea data-kopf="bedingungen">${esc(d.bedingungen)}</textarea></label>
      </div></div>`;
  }

  function zeichneSumme(fehler) {
    const s = $('#summe');
    if (fehler) { s.innerHTML = `<div class="ampel verlust">${esc(fehler)}</div>`; return; }
    s.innerHTML = `<dl>
      <dt>Selbstkosten</dt><dd>${chf(erg.selbstkosten)}</dd>
      <dt>Zwischensumme</dt><dd>${chf(erg.zwischensumme)}</dd>
      <dt>Rabatt</dt><dd>${erg.rabattBetrag ? '-' : ''}${chf(erg.rabattBetrag)}</dd>
      <hr><dt class="total">Netto CHF</dt><dd class="total">${chf(erg.netto)}</dd>
      <dt>Deckungsbetrag</dt><dd>${chf(erg.deckungsbetrag)}</dd>
      <dt>Marge</dt><dd>${prozent(erg.margeProzent)}</dd>
      <dt>Rabatt möglich bis Mindestmarge</dt><dd>${erg.maxRabatt == null ? 'keine Angabe' : erg.maxRabatt + ' %'}</dd>
      <hr><dt>MWST</dt><dd>${chf(erg.mwstBetrag)}</dd>
      ${erg.rundungsdifferenz ? `<dt>Rundung</dt><dd>${chf(erg.rundungsdifferenz)}</dd>` : ''}
      <dt class="total">Total CHF inkl. MWST</dt><dd class="total">${chf(erg.total)}</dd>
    </dl>
    <div class="ampel ${erg.ampel}">${erg.hinweise.length ? esc(erg.hinweise.join(' ')) : 'Marge in Ordnung.'}</div>`;
    erg.positionen.forEach((p, i) => {
      const ziel = felder.querySelector(`[data-p="${i}"] [data-staffel]`);
      if (!ziel) return;
      ziel.innerHTML = `<p class="klein zwischenzeile">Selbstkosten ${chf(p.kosten.selbstkosten)} · Einzelpreis ${chf(p.einzelpreis)} · Betrag ${chf(p.total)} · Marge ${prozent(p.margeProzent)}</p>` +
        (p.staffeln.length ? `<table class="staffel"><thead><tr><th>Menge</th><th>Einzelpreis</th><th>Betrag</th><th>Marge</th></tr></thead><tbody>${p.staffeln.map((x) => `<tr><td>${x.menge}</td><td>${chf(x.einzelpreis)}</td><td>${chf(x.total)}</td><td>${prozent(x.margeProzent)}</td></tr>`).join('')}</tbody></table>` : '');
    });
  }

  let uhr, lauf = 0, rechenFehler = null;
  async function rechneNeu() {
    const meiner = ++lauf;
    try {
      const r = await api('/rechnen', 'POST', { daten: d });
      if (meiner !== lauf) return;
      erg = r; rechenFehler = null; zeichneSumme();
    } catch (e) { if (meiner === lauf) { rechenFehler = e.message; zeichneSumme(e.message); } }
  }
  function geaendert(sofort) {
    ungesichert = true;
    knoepfe();
    clearTimeout(uhr);
    uhr = setTimeout(rechneNeu, sofort ? 0 : 250);
  }
  async function speichern() {
    const r = await api(`/versionen/${v.id}`, 'PUT', { daten: d, rev: v.rev });
    v.rev = r.rev; ungesichert = false; knoepfe();
  }

  function knoepfe() {
    const k = $('#status-knoepfe');
    const druck = `<a class="knopf" href="druck.html#${v.id}" target="_blank" rel="noopener">Druckansicht</a>`;
    if (v.status === 'entwurf') k.innerHTML = `<button data-tun="speichern" ${ungesichert ? '' : 'disabled'}>${ungesichert ? 'Entwurf speichern' : 'Gespeichert'}</button><button class="primaer" data-tun="versandt">Als versandt markieren</button>${druck}<button data-tun="verwerfen">Entwurf verwerfen</button>`;
    else if (v.status === 'versandt') k.innerHTML = `<button data-tun="nachfassen">Auf Nachfassen setzen</button><button class="primaer" data-tun="angenommen">Angenommen</button><button data-tun="abgelehnt">Abgelehnt</button>${druck}`;
    else if (v.status === 'nachfassen') k.innerHTML = `<button class="primaer" data-tun="angenommen">Angenommen</button><button data-tun="abgelehnt">Abgelehnt</button>${druck}`;
    else if (v.status === 'angenommen') k.innerHTML = `${druck}<button type="button" data-export="${v.id}">Projektübergabe (JSON)</button>`;
    else k.innerHTML = druck;
    k.querySelectorAll('[data-tun]').forEach((b) => b.onclick = () => tun(b.dataset.tun));
  }

  const status = async (nach, extra = {}) => {
    await api(`/versionen/${v.id}/status`, 'POST', { nach, ...extra });
    melde(`Version ${v.nr}: ${NAMEN[nach]}.`);
    await laden(v.id);
  };
  async function tun(was) {
    try {
      if (was === 'speichern') { await speichern(); melde(speicherVerfuegbar() ? 'Entwurf gespeichert.' : 'Ihr Browser erlaubt kein Speichern. Die Eingaben gehen beim Schliessen verloren.'); }
      else if (was === 'versandt') {
        if (rechenFehler) throw new Error(rechenFehler);
        if (ungesichert) await speichern();
        await rechneNeu();
        const unter = erg.ampel === 'unter_mindestmarge';
        frage({
          titel: `Version ${v.nr} als versandt markieren`,
          text: `Die Version wird eingefroren und ein Nachfassen geplant. Das Cockpit verschickt selbst keine E-Mail.${unter ? ' Die Marge liegt unter der Mindestmarge, darum braucht es eine Begründung.' : ''}`,
          ok: 'Als versandt markieren', felder: unter ? [{ id: 'begruendung', name: 'Begründung' }] : [],
          aktion: (w) => status('versandt', w),
        });
      }
      else if (was === 'verwerfen') frage({
        titel: `Entwurf v${v.nr} verwerfen`, text: 'Dieser Entwurf wird gelöscht. Versandte Versionen bleiben bestehen.', ok: 'Verwerfen',
        aktion: async () => { await api(`/versionen/${v.id}`, 'DELETE'); ungesichert = false; await seiteAnfrage(id); },
      });
      else if (was === 'abgelehnt') frage({ titel: 'Offerte abgelehnt', ok: 'Als abgelehnt speichern', felder: [{ id: 'grund', name: 'Grund der Absage' }], aktion: (w) => status('abgelehnt', w) });
      else if (was === 'angenommen') frage({ titel: 'Offerte angenommen', text: 'Offene Nachfass-Aktionen werden hinfällig.', ok: 'Als angenommen speichern', aktion: () => status('angenommen') });
      else await status(was);
    } catch (e) { melde(e.message); }
  }

  felder.addEventListener('input', (ev) => {
    const t = ev.target;
    const p = d.positionen[t.closest('[data-p]')?.dataset.p];
    const zahl = t.value === '' ? NaN : Number(t.value);
    if (t.dataset.kopf) {
      const f = t.dataset.kopf;
      if (f === 'einleitung' || f === 'bedingungen') d[f] = t.value;
      else if (f.startsWith('zuschlaege.')) d.zuschlaege[f.split('.')[1]] = zahl;
      else d[f] = zahl;
    } else if (t.dataset.zfeld) {
      const j = t.closest('[data-z]').dataset.z, f = t.dataset.zfeld;
      if (f === 'art') { p.zeilen[j] = { ...NEUE_ZEILE[t.value](), text: p.zeilen[j].text }; zeichneFelder(); }
      else if (f === 'text' || f === 'basis') p.zeilen[j][f] = t.value;
      else p.zeilen[j][f] = 'chf' in t.dataset ? Math.round(zahl * 10000) / 100 : zahl;
    } else if (t.dataset.feld) {
      const f = t.dataset.feld;
      if (f === 'staffeln') p.staffeln = t.value.split(/[,;\s]+/).filter(Boolean).map(Number);
      else if (f === 'preisManuell') { if (t.value === '') delete p.preisManuell; else p.preisManuell = Math.round(zahl * 100); }
      else if (f === 'menge') p.menge = zahl;
      else p[f] = t.value;
    } else return;
    geaendert(false);
  });
  felder.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    const i = b.closest('[data-p]')?.dataset.p;
    if (b.id === 'position-neu') d.positionen.push({ bezeichnung: '', menge: 1, einheit: 'Stk', staffeln: [], zeilen: [NEUE_ZEILE.material()] });
    else if ('positionWeg' in b.dataset) d.positionen.splice(i, 1);
    else if (b.dataset.zeileNeu) d.positionen[i].zeilen.push(NEUE_ZEILE[b.dataset.zeileNeu]());
    else if ('zeileWeg' in b.dataset) d.positionen[i].zeilen.splice(b.closest('[data-z]').dataset.z, 1);
    else return;
    zeichneFelder(); zeichneSumme(); geaendert(true);
  });

  zeichneFelder();
  zeichneSumme();
  knoepfe();
}

// ---------- Einstellungen
async function seiteEinstellungen() {
  const e = await api('/einstellungen');
  const F = [
    ['firma', 'Firmenname auf der Offerte'], ['firmaZeile', 'Adresszeile auf der Offerte'],
    ['mwst', 'MWST %'], ['zielmarge', 'Zielmarge % (Vorgabe für neue Offerten)'], ['mindestmarge', 'Mindestmarge %'],
    ['zuschlagMaterial', 'Materialgemeinkosten %'], ['zuschlagVerwaltung', 'Verwaltung und Vertrieb %'], ['zuschlagRisiko', 'Risiko %'],
    ['gueltigTage', 'Offerte gültig (Tage)'], ['nachfassenTage', 'Nachfassen nach (Tagen)'],
  ];
  inhalt.innerHTML = `<h1>Einstellungen</h1>
    <form class="karte" id="f"><div class="raster">${F.map(([k, n]) => `<label class="feld">${n}<input name="${k}" ${typeof e[k] === 'number' ? 'type="number" step="any" min="0"' : ''} value="${esc(e[k])}" ></label>`).join('')}</div>
    <div class="knoepfe"><button class="primaer">Speichern</button></div></form>
    <div class="karte"><h2>Testdaten</h2><p class="klein">Setzt alles auf die sechs erfundenen Beispielofferten und die Standardeinstellungen zurück.</p>
      <div class="knoepfe"><button id="reset">Auf Beispieldaten zurücksetzen</button></div></div>`;
  $('#f').onsubmit = async (ev) => {
    ev.preventDefault();
    const w = Object.fromEntries(new FormData(ev.target));
    for (const k of Object.keys(w)) if (typeof e[k] === 'number') w[k] = w[k] === '' ? null : Number(w[k]);
    try { await api('/einstellungen', 'PUT', w); melde('Einstellungen gespeichert.'); seiteEinstellungen(); } catch (x) { melde(x.message); }
  };
  $('#reset').onclick = () => frage({
    titel: 'Zurücksetzen', text: 'Alle eingegebenen Anfragen, Offerten und Protokolle in diesem Test werden gelöscht und durch die Beispieldaten ersetzt.', ok: 'Zurücksetzen',
    aktion: async () => { await api('/zuruecksetzen', 'POST'); melde('Beispieldaten wiederhergestellt.'); location.hash = '#/'; },
  });
}

// ---------- Router
let letzterHash = location.hash;
async function route() {
  if (ungesichert && !confirm('Es gibt ungesicherte Änderungen. Verwerfen?')) { history.replaceState(null, '', letzterHash); return; }
  ungesichert = false;
  letzterHash = location.hash;
  const [, seite = '', id] = location.hash.split('/');
  document.querySelectorAll('nav a').forEach((l) => l.toggleAttribute('aria-current', l.dataset.nav === seite));
  try {
    if (seite === 'a') await seiteAnfrage(+id);
    else if (seite === 'nachfassen') await seiteNachfassen();
    else if (seite === 'neu') seiteNeu();
    else if (seite === 'einstellungen') await seiteEinstellungen();
    else await seitePipeline();
  } catch (e) { inhalt.innerHTML = `<div class="karte"><p class="fehler">${esc(e.message)}</p><p><a href="#/">Zur Pipeline</a></p></div>`; }
}
window.addEventListener('hashchange', route);
route();
