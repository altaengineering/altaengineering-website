// Bausteine, die beide Demos brauchen: Rahmen, Dialog, Meldung, Symbole, Zahlen und Daten.
export const $ = (s, w = document) => w.querySelector(s);
export const $$ = (s, w = document) => [...w.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const tausender = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, '’');
/** Rappen als «12’345.60» */
export const chf = (r) => {
  if (r == null) return 'offen';
  const [g, d] = (Math.abs(r) / 100).toFixed(2).split('.');
  return `${r < 0 ? '-' : ''}${tausender(g)}.${d}`;
};
/** Rappen auf ganze Franken gerundet, für Übersichten */
export const chfRund = (r) => `${r < 0 ? '-' : ''}${tausender(String(Math.round(Math.abs(r) / 100)))}`;
export const franken = (n) => tausender(String(n));
export const prozent = (p) => (p == null ? '–' : `${(Math.round(p * 10) / 10).toFixed(1)} %`);

const MONATE = ['Jan.', 'Feb.', 'März', 'April', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'];
const TAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const monat = (i) => MONATE[i];
export const datum = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '');
export const datumKurz = (iso) => { const [, m, t] = iso.slice(0, 10).split('-').map(Number); return `${t}. ${MONATE[m - 1]}`; };
export const wochentag = (iso) => TAGE[new Date(`${iso.slice(0, 10)}T12:00:00`).getDay()];
export const zeitpunkt = (z) => { const d = new Date(z); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const tageBis = (von, bis) => Math.round((new Date(`${bis}T12:00:00`) - new Date(`${von}T12:00:00`)) / 864e5);
export function relativ(heute, iso) {
  const n = tageBis(heute, iso);
  if (n === 0) return 'heute';
  if (n === 1) return 'morgen';
  if (n === -1) return 'gestern';
  return n < 0 ? `vor ${-n} Tagen` : `in ${n} Tagen`;
}

const PFADE = {
  board: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="11" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/>',
  liste: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  telefon: '<path d="M21 16.5v3a1.5 1.5 0 0 1-1.7 1.5A17 17 0 0 1 3 4.7 1.5 1.5 0 0 1 4.500 3h3a1.500 1.500 0 0 1 1.500 1.300l.5 2.700a1.500 1.500 0 0 1-.4 1.300L7.800 9.600a13 13 0 0 0 6.600 6.600l1.300-1.300a1.500 1.500 0 0 1 1.300-.4l2.700.5a1.500 1.500 0 0 1 1.300 1.500z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.500 7 8.500 6 8.500-6"/>',
  besuch: '<path d="M12 21s7-6.200 7-11.500A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', haken: '<path d="m4.500 12.500 5 5 10-11"/>',
  zurueck: '<path d="m14 6-6 6 6 6"/>', weiter: '<path d="m10 6 6 6-6 6"/>', pfeil: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  regler: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  warn: '<path d="M12 4 2.800 19.500h18.400z"/><path d="M12 10v4M12 17h.01"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  uhr: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.500 2"/>', kalender: '<rect x="3.500" y="5" width="17" height="15.500" rx="2"/><path d="M3.500 10h17M8 3v4M16 3v4"/>',
  dokument: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>', druck: '<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3"/><path d="M7 14h10v7H7z"/>',
  laden: '<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>', neu: '<path d="M4 12a8 8 0 0 1 14-5.300L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.300L4 15M4 20v-5h5"/>',
  stift: '<path d="m4 20 1-4.500L16 4.500l3.500 3.500L8.500 19z"/>', mond: '<path d="M20 14.500A8 8 0 0 1 9.500 4 8 8 0 1 0 20 14.500z"/>', web: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  material: '<path d="m12 3 8 4.500v9L12 21l-8-4.500v-9z"/><path d="m4 7.500 8 4.500 8-4.500M12 12v9"/>', ruesten: '<path d="M14.500 6.500a4 4 0 0 0 5 5L12 19a2.500 2.500 0 0 1-3.500-3.500z"/><path d="M14.500 6.500 17 4"/>', lkw: '<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17.500" cy="18" r="2"/>',
  auge: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="2.800"/>', schloss: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  nachricht: '<path d="M4 5h16v11H10l-5 4v-4H4z"/>', senden: '<path d="m4 12 16-8-5 16-3.500-6.500z"/>', drehen: '<path d="M20 12c0 2.500-3.600 4.500-8 4.500S4 14.500 4 12s3.600-4.500 8-4.500c2 0 3.900.4 5.300 1.200M18 5v4h-4"/>',
  steuerung: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.200 2.200M16.200 16.200l2.200 2.200M18.400 5.600l-2.200 2.200M7.800 16.200l-2.200 2.200"/>', stopp: '<circle cx="12" cy="12" r="9"/><path d="M9 9h6v6H9z"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4.500 20a7.500 7.500 0 0 1 15 0"/>', kopie: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>', ziehen: '<path d="M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01"/>',
};
export const ic = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${PFADE[n] ?? ''}</svg>`;
export const pille = (text, art = '') => `<span class="pille ${art}">${esc(text)}</span>`;

/** Breiten und Positionen aus data-Attributen setzen. Die CSP der Demo erlaubt keine style-Attribute im HTML. */
export function masse(w = document) {
  for (const e of $$('[data-b]', w)) e.style.width = `${e.dataset.b}%`;
  for (const e of $$('[data-h]', w)) e.style.height = `${e.dataset.h}%`;
  for (const e of $$('[data-l]', w)) e.style.left = `${e.dataset.l}%`;
  for (const e of $$('.mass', w)) e.style.setProperty('--n', e.lastElementChild.textContent.length);
}

let uhr;
export function melde(t) {
  $('#meldung').textContent = t;
  clearTimeout(uhr);
  uhr = setTimeout(() => { $('#meldung').textContent = ''; }, 4200);
}

/** Dialog mit Feldern. Bleibt bei einem Fehler aus `aktion` offen und zeigt ihn an. */
export function frage({ titel, text = '', felder = [], ok, art = 'primaer', aktion }) {
  const d = $('#dialog');
  $('#dialog-titel').textContent = titel;
  $('#dialog-text').textContent = text;
  $('#dialog-ok').textContent = ok;
  $('#dialog-ok').className = `knopf ${art}`;
  $('#dialog-fehler').textContent = '';
  $('#dialog-felder').innerHTML = felder.map((f) => `<label class="feld">${esc(f.name)}${
    f.optionen ? `<select name="${f.id}">${f.optionen.map((o) => { const [w, n] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(w)}">${esc(n)}</option>`; }).join('')}</select>`
    : f.typ === 'textarea' ? `<textarea name="${f.id}" placeholder="${esc(f.platz ?? '')}">${esc(f.wert ?? '')}</textarea>`
    : `<input name="${f.id}" type="${f.typ ?? 'text'}" value="${esc(f.wert ?? '')}" placeholder="${esc(f.platz ?? '')}">`}</label>`).join('');
  d.querySelector('form').onsubmit = async (ev) => {
    if (ev.submitter?.value !== 'ja') return;
    ev.preventDefault();
    const werte = Object.fromEntries(felder.map((f) => [f.id, d.querySelector(`[name="${f.id}"]`).value]));
    $('#dialog-ok').disabled = true;
    try { await aktion(werte); d.close(); } catch (e) { $('#dialog-fehler').textContent = e.message; }
    $('#dialog-ok').disabled = false;
  };
  d.showModal();
  (d.querySelector('#dialog-felder input, #dialog-felder textarea, #dialog-felder select') ?? $('#dialog-ok')).focus();
}

/** Baut Seitenleiste, Inhalt, Meldung und Dialog. */
export function rahmen({ name, info, anleitung, zuruecksetzen }) {
  $('#app').innerHTML = `
    <aside class="seite">
      <a class="marke" href="#/"><img src="../../logo.png" alt="Alta Engineering AG" width="92" height="33"><span>${esc(name)}</span></a>
      <nav aria-label="Hauptnavigation" id="nav"></nav>
      <div class="fuss">
        <div class="demo-info"><b>Demo zum Ausprobieren</b>${esc(info)}<br><a href="../../kontakt.html">So etwas für Ihren Betrieb?</a></div>
        <button class="neben" id="demo-hilfe" type="button">${ic('info')}Anleitung</button>
        <button class="neben" id="demo-reset" type="button">${ic('neu')}Demo zurücksetzen</button>
        <button class="neben" id="demo-hell" type="button">${ic('mond')}Hell oder dunkel</button>
        <a class="neben" href="../../software.html#demos">${ic('web')}Zur Website</a>
      </div>
    </aside>
    <main id="inhalt" tabindex="-1"></main>
    <div id="meldung" role="status" aria-live="polite"></div>
    <dialog id="dialog" aria-labelledby="dialog-titel"><form method="dialog">
      <h2 id="dialog-titel"></h2><p id="dialog-text"></p><div id="dialog-felder"></div><p id="dialog-fehler" role="alert"></p>
      <div class="reihe"><button class="knopf still" value="nein" formnovalidate>Abbrechen</button><button value="ja" id="dialog-ok"></button></div>
    </form></dialog>
    <dialog id="hilfe" aria-labelledby="hilfe-titel"><form method="dialog"><h2 id="hilfe-titel">In zwei Minuten ausprobieren</h2>
      <ol>${anleitung.schritte.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>${anleitung.hinweise.map(([t, x]) => `<p><b>${esc(t)}</b> ${esc(x)}</p>`).join('')}
      <div class="reihe"><button class="knopf primaer">Schliessen</button></div></form></dialog>`;
  $('#demo-hilfe').onclick = () => $('#hilfe').showModal();
  $('#demo-reset').onclick = () => frage({ titel: 'Demo zurücksetzen?', text: 'Alle Eingaben werden gelöscht und die Beispieldaten wiederhergestellt.', ok: 'Zurücksetzen', aktion: zuruecksetzen });
  $('#demo-hell').onclick = () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('theme', t); } catch { /* gilt dann bis zum Neuladen */ }
  };
  return $('#inhalt');
}
export function navigation(punkte, aktiv) {
  $('#nav').innerHTML = punkte.map(([p, n, i, z]) => `<a href="#/${p}" ${p === aktiv ? 'aria-current="page"' : ''}>${ic(i)}<span>${esc(n)}</span>${z ? `<span class="zaehler">${z}</span>` : ''}</a>`).join('');
}
