// Oberfläche des Offerten-Cockpits. Daten und Regeln: speicher.js, Rechnen: kalkulation.js.
import { api, uebergabe, exportAlles, exportCsv, speicherVerfuegbar, VORLAGEN } from './speicher.js?v=4';
import { kostenBeiMenge } from './kalkulation.js?v=4';
import { offerte } from './dokument.js?v=4';
import { $, $$, esc, chf, chfRund, franken, prozent, monat, datum, datumKurz, wochentag, zeitpunkt, relativ, tageBis, ic, pille, masse, melde, frage, rahmen, navigation } from '../gemeinsam/ui.js?v=4';

const NAMEN = { neu: 'Neu', entwurf: 'Entwurf', versandt: 'Beim Kunden', nachfassen: 'Nachfassen', angenommen: 'Gewonnen', abgelehnt: 'Verloren', ersetzt: 'Ersetzt', offen: 'Offen', erledigt: 'Erledigt', hinfaellig: 'Hinfällig' };
const FARBE = { versandt: 'info', nachfassen: 'warn', angenommen: 'ok', abgelehnt: 'err', erledigt: 'ok' };
const marke = (s) => pille(NAMEN[s], FARBE[s]);
const KANAL = { Telefon: 'telefon', 'E-Mail': 'mail', Besuch: 'besuch' };

const inhalt = rahmen({
  name: 'Offerten-Cockpit',
  info: 'Firmen und Zahlen sind erfunden. Ihre Eingaben bleiben in Ihrem Browser.',
  anleitung: {
    schritte: ['«Rohrhalterungen Serie» öffnen: Die Marge liegt unter der Mindestmarge.', 'Rechts den Rabatt verkleinern. Preis, Marge und Staffelpreise rechnen sofort mit.', '«Offerte für den Kunden» ansehen: Kosten und Marge stehen dort nicht.', '«Als versandt markieren». Das Nachfassen ist damit schon geplant.', 'Unter «Nachfassen» sehen Sie, wen Sie heute anrufen sollten.'],
    hinweise: [['Versionen:', 'Was versandt ist, bleibt unverändert. Änderungen laufen über eine neue Version.'], ['Positionen', 'erfassen Sie von Hand oder aus einer Vorlage. Zeichnungen liest diese Demo nicht aus, und sie verschickt keine E-Mails.'], ['Im echten Einsatz', 'kommen Ansätze und Zuschläge aus Ihrem Betrieb, und die Daten liegen auf einem Server mit Benutzerkonten und Sicherung.']],
  },
  zuruecksetzen: async () => { await api('/zuruecksetzen', 'POST'); melde('Beispieldaten wiederhergestellt.'); if (location.hash === '#/' || !location.hash) await route(); else location.hash = '#/'; },
});

async function nav(aktiv) {
  const u = await api('/uebersicht');
  navigation([['', 'Offerten', 'board'], ['nachfassen', 'Nachfassen', 'telefon', u.faellig], ['neu', 'Neue Anfrage', 'plus'], ['einstellungen', 'Ansätze', 'regler']], aktiv);
  return u;
}

function lade(name, typ, daten) {
  const l = document.createElement('a');
  l.href = URL.createObjectURL(new Blob([daten], { type: typ }));
  l.download = name; l.click();
  setTimeout(() => URL.revokeObjectURL(l.href), 1000);
}

// ---------- Hinweisfenster für Diagramme
const tipp = document.createElement('div');
tipp.className = 'tipp'; tipp.hidden = true;
document.body.append(tipp);
function zeigeTipp(ziel) {
  tipp.innerHTML = ziel.dataset.tipp.split('|').map((z, i) => (i ? `<span>${esc(z)}</span>` : `<b>${esc(z)}</b>`)).join('');
  tipp.hidden = false;
  const r = ziel.getBoundingClientRect(), b = tipp.getBoundingClientRect();
  tipp.style.left = `${Math.max(8, Math.min(innerWidth - b.width - 8, r.left + r.width / 2 - b.width / 2))}px`;
  tipp.style.top = `${r.top - b.height - 8 < 8 ? r.bottom + 8 : r.top - b.height - 8}px`;
}
for (const [ein, aus] of [['pointerover', 'pointerout'], ['focusin', 'focusout']]) {
  document.addEventListener(ein, (e) => { const z = e.target.closest?.('[data-tipp]'); if (z) zeigeTipp(z); });
  document.addEventListener(aus, (e) => { if (e.target.closest?.('[data-tipp]')) tipp.hidden = true; });
}

// ---------- Statuswechsel, vom Board und von der Offerte aus gleich
const VERLUSTGRUENDE = ['Preis', 'Lieferzeit', 'Anderer Lieferant', 'Projekt verschoben', 'Keine Rückmeldung'];
async function wechsle(v, nach, danach) {
  const setze = async (extra = {}) => {
    await api(`/versionen/${v.id}/status`, 'POST', { nach, ...extra });
    melde({ versandt: 'Als versandt markiert. Das Nachfassen ist geplant.', angenommen: 'Gewonnen. Gratulation!', abgelehnt: 'Als verloren gespeichert.' }[nach] ?? `Status: ${NAMEN[nach]}.`);
    await danach();
  };
  if (nach === 'versandt') {
    if (v.ampel === 'leer' || v.ampel === 'verlust') return melde(v.ampel === 'leer' ? 'Die Offerte hat noch keinen Wert.' : 'Der Preis liegt unter den Selbstkosten. So kann die Offerte nicht versandt werden.');
    const unter = v.ampel === 'unter_mindestmarge';
    return frage({
      titel: 'Offerte als versandt markieren',
      text: unter ? `Die Marge beträgt nur ${prozent(v.margeProzent)} und liegt unter Ihrer Mindestmarge. Das geht, braucht aber eine Begründung.` : 'Die Version wird eingefroren und das Nachfassen automatisch geplant. Das Cockpit verschickt selbst keine E-Mail.',
      ok: 'Als versandt markieren', felder: unter ? [{ id: 'begruendung', name: 'Begründung', platz: 'zum Beispiel: Einstieg beim Neukunden' }] : [], aktion: setze,
    });
  }
  if (nach === 'abgelehnt') return frage({
    titel: 'Offerte verloren', text: 'Der Grund fliesst in die Auswertung auf der Startseite ein.', ok: 'Speichern',
    felder: [{ id: 'warum', name: 'Hauptgrund', optionen: VERLUSTGRUENDE }, { id: 'notiz', name: 'Bemerkung (freiwillig)' }],
    aktion: (w) => setze({ grund: w.warum + (w.notiz.trim() ? `: ${w.notiz.trim()}` : '') }),
  });
  if (nach === 'angenommen') return frage({ titel: 'Auftrag gewonnen?', text: 'Offenes Nachfassen wird hinfällig. Die Sollstunden können danach ans Projekt übergeben werden.', ok: 'Ja, gewonnen', art: 'gruen', aktion: () => setze() });
  return setze();
}

// ---------- Startseite
let ansicht = 'board';
function diagramm(u) {
  const jetzt = new Date(`${u.heute}T12:00:00`);
  const monate = Array.from({ length: 6 }, (_, i) => { const d = new Date(jetzt.getFullYear(), jetzt.getMonth() - 5 + i, 1); return { k: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, name: monat(d.getMonth()), angenommen: 0, offen: 0, abgelehnt: 0 }; });
  for (const a of u.anfragen) {
    const m = monate.find((x) => a.versandtAm?.startsWith(x.k));
    if (m) m[a.status === 'angenommen' || a.status === 'abgelehnt' ? a.status : 'offen'] += a.netto;
  }
  const roh = Math.max(1, ...monate.map((m) => m.angenommen + m.offen + m.abgelehnt)) / 100;
  const schritt = [1000, 2000, 5000, 10000, 20000, 25000, 50000, 100000, 250000, 1e6].find((s) => roh / s <= 4) ?? Math.ceil(roh / 4);
  const oben = Math.ceil(roh / schritt) * schritt;
  const teile = [['angenommen', 'Gewonnen'], ['offen', 'Offen'], ['abgelehnt', 'Verloren']];
  return `<div class="legende">${teile.map(([k, n]) => `<span><i class="d-${k}"></i>${n}</span>`).join('')}</div>
    <div class="diagramm"><div class="achse" aria-hidden="true">${Array.from({ length: oben / schritt + 1 }, (_, i) => `<span>${i ? franken((oben / schritt - i + 1) * schritt / 1000) + 'k' : franken(oben / 1000) + 'k'}</span>`).slice(1).concat('<span>0</span>').join('')}</div>
      <div class="saeulen">${monate.map((m) => {
        const summe = m.angenommen + m.offen + m.abgelehnt;
        return `<div class="saeule" tabindex="0" data-tipp="${esc([`${m.name}: CHF ${chfRund(summe)}`, ...teile.filter(([k]) => m[k]).map(([k, n]) => `${n}: CHF ${chfRund(m[k])}`)].join('|'))}" aria-label="${esc(`${m.name}, CHF ${chfRund(summe)} offeriert`)}">
          <div class="turm">${[...teile].reverse().filter(([k]) => m[k]).map(([k]) => `<i class="d-${k}" data-h="${m[k] / 100 / oben * 100}"></i>`).join('')}</div><span>${m.name}</span></div>`; }).join('')}</div></div>`;
}
function aufgaben(u) {
  const l = [];
  for (const a of u.anfragen) {
    const offen = ['versandt', 'nachfassen'].includes(a.status);
    if (a.faellig) l.push([tageBis(u.heute, a.naechstesNachfassen) - 100, 'telefon', 'warn', `${a.kunde} nachfassen`, `${a.betreff}, CHF ${chfRund(a.netto)}`, a.naechstesNachfassen === u.heute ? 'heute' : `seit ${-tageBis(u.heute, a.naechstesNachfassen)} Tagen fällig`, a.id]);
    if (offen && a.gueltigBis && tageBis(u.heute, a.gueltigBis) <= 10) l.push([0, 'uhr', 'warn', `Offerte läuft ab: ${a.betreff}`, a.kunde, relativ(u.heute, a.gueltigBis), a.id]);
    if (a.status === 'entwurf' && ['unter_mindestmarge', 'verlust'].includes(a.ampel)) l.push([1, 'warn', 'err', `Marge zu tief: ${a.betreff}`, a.kunde, prozent(a.margeProzent), a.id]);
    if (a.status === 'entwurf' && a.ampel === 'ok') l.push([2, 'senden', 'info', `Bereit zum Versand: ${a.betreff}`, a.kunde, `CHF ${chfRund(a.netto)}`, a.id]);
  }
  return l.sort((x, y) => x[0] - y[0]).slice(0, 5);
}
const tag = (iso) => datum(iso).slice(0, 6);
function ticket(a, heute) {
  const zeile = a.status === 'abgelehnt' ? `<span>${esc(a.grund.split(':')[0])}</span><span>${tag(a.entschiedenAm)}</span>`
    : a.status === 'angenommen' ? `<span>Marge ${prozent(a.margeProzent)}</span><span>${tag(a.entschiedenAm)}</span>`
    : a.status === 'entwurf' || a.status === 'neu' ? `<span>Marge ${prozent(a.margeProzent)}</span><span>${tag(a.eingang)}</span>`
    : `<span>Marge ${prozent(a.margeProzent)}</span><span>${a.naechstesNachfassen && !a.faellig ? `Anruf ${tag(a.naechstesNachfassen)}` : ''}</span>`;
  const hin = a.faellig ? pille(a.naechstesNachfassen === heute ? 'Heute nachfassen' : 'Nachfassen überfällig', 'warn') : a.ampel === 'unter_mindestmarge' && a.status === 'entwurf' ? pille('Marge zu tief', 'err') : '';
  return `<a class="ticket" href="#/a/${a.id}" draggable="${['entwurf', 'versandt', 'nachfassen'].includes(a.status)}" data-id="${a.id}"><span class="klein">${esc(a.kunde)}</span><b>${esc(a.betreff)}</b><span class="wert zahl">${a.netto ? `CHF ${chfRund(a.netto)}` : 'noch ohne Preis'}</span>${hin}<span class="zeile">${zeile}</span></a>`;
}
async function seiteStart() {
  const u = await nav('');
  const entschiedene = u.anfragen.filter((a) => ['versandt', 'nachfassen', 'angenommen'].includes(a.status));
  const erloes = entschiedene.reduce((s, a) => s + a.netto, 0), kosten = entschiedene.reduce((s, a) => s + a.selbstkosten, 0);
  const verloren = {};
  for (const a of u.anfragen) if (a.status === 'abgelehnt') { const g = a.grund.split(':')[0]; verloren[g] = (verloren[g] ?? 0) + 1; }
  const tun = aufgaben(u);
  inhalt.innerHTML = `
    <div class="kopf"><div><h1>Offerten</h1><p class="unter">${wochentag(u.heute)}, ${datum(u.heute)}. ${u.faellig ? `${u.faellig === 1 ? 'Ein Kunde wartet' : `${u.faellig} Kunden warten`} auf Ihren Anruf.` : 'Heute ist kein Nachfassen fällig.'}</p></div>
      <a class="knopf primaer" href="#/neu">${ic('plus')}Neue Anfrage</a></div>
    <div class="kennzahlen">
      <div class="karte kz"><span>Beim Kunden</span><b class="zahl">CHF ${chfRund(u.offertenwertOffen)}</b><small>${u.beimKunden} offene ${u.beimKunden === 1 ? 'Offerte' : 'Offerten'}</small></div>
      <div class="karte kz"><span>Abschlussquote</span><b class="zahl">${u.abschlussquote == null ? '–' : `${Math.round(u.abschlussquote)} %`}</b><small>${u.gewonnen} von ${u.entschieden} entschiedenen</small><div class="strich"><i data-b="${u.abschlussquote ?? 0}"></i></div></div>
      <div class="karte kz"><span>Marge im Schnitt</span><b class="zahl">${erloes ? prozent((erloes - kosten) / erloes * 100) : '–'}</b><small>über alle versandten und gewonnenen</small></div>
      <a class="karte kz ${u.faellig ? 'dringend' : ''}" href="#/nachfassen"><span>Nachfassen fällig</span><b class="zahl">${u.faellig}</b><small>${u.faellig ? 'jetzt anrufen' : 'alles erledigt'}</small></a>
    </div>
    <div class="spalten start">
      <section class="karte"><header><h2>Heute zu tun</h2></header>${tun.length ? `<ul class="tun">${tun.map(([, i, f, t, x, w, id]) => `<li><a href="#/a/${id}"><span class="punkt ${f}">${ic(i)}</span><span class="was"><b>${esc(t)}</b><span>${esc(x)}</span></span><span class="wann ${f}">${esc(w)}</span>${ic('weiter')}</a></li>`).join('')}</ul>` : `<div class="leer">${ic('haken')}Alles erledigt.</div>`}</section>
      <section class="karte"><header><h2>Offeriert pro Monat</h2><span class="klein">CHF netto</span></header>${diagramm(u)}
        ${Object.keys(verloren).length ? `<p class="verlust"><b>Verloren wegen:</b> ${Object.entries(verloren).sort((a, b) => b[1] - a[1]).map(([g, n]) => `${esc(g)}${n > 1 ? ` (${n})` : ''}`).join(', ')}</p>` : ''}</section>
    </div>
    <section class="alle"><header class="werkzeug"><h2>Alle Offerten</h2>
      <label class="suche"><span class="vh">Suchen</span><input id="suche" type="search" placeholder="Kunde, Betreff oder Nummer"></label>
      <div class="wahl" role="group" aria-label="Ansicht"><button data-ansicht="board" aria-pressed="${ansicht === 'board'}">${ic('board')}Board</button><button data-ansicht="liste" aria-pressed="${ansicht === 'liste'}">${ic('liste')}Liste</button></div>
      <button class="knopf eng" id="csv">${ic('laden')}Excel</button></header><div id="alle"></div></section>`;

  const zeichne = () => {
    const q = $('#suche').value.trim().toLowerCase();
    const l = u.anfragen.filter((a) => !q || `${a.nr} ${a.kunde} ${a.betreff}`.toLowerCase().includes(q));
    if (!l.length) { $('#alle').innerHTML = `<div class="karte leer">${ic('info')}Keine Offerte passt zu «${esc(q)}».</div>`; return; }
    if (ansicht === 'board') {
      $('#alle').innerHTML = `<div class="board">${['entwurf', 'versandt', 'nachfassen', 'angenommen', 'abgelehnt'].map((s) => {
        const b = l.filter((a) => a.status === s || (s === 'entwurf' && a.status === 'neu'));
        return `<section class="bahn" data-bahn="${s}" aria-label="${NAMEN[s]}"><header>${NAMEN[s]}<span>${b.length}</span><span class="zahl">${b.length ? chfRund(b.reduce((x, a) => x + (a.netto ?? 0), 0)) : ''}</span></header>${b.map((a) => ticket(a, u.heute)).join('')}</section>`; }).join('')}</div>
        <p class="klein tipp-zeile">${ic('ziehen')}Karten lassen sich in die nächste Spalte ziehen. Beim Versand prüft das Cockpit die Marge.</p>`;
      ziehen(u);
    } else {
      $('#alle').innerHTML = `<div class="karte"><table class="liste faltet"><thead><tr><th>Offerte</th><th>Kunde und Betreff</th><th>Status</th><th class="r">Netto CHF</th><th class="r">Marge</th><th>Nachfassen</th></tr></thead><tbody>${l.map((a) => `<tr class="geht" data-auf="${a.id}">
        <td><a class="zahl" href="#/a/${a.id}">${esc(a.nr)}</a></td><td class="gross"><b>${esc(a.betreff)}</b><br><span class="klein">${esc(a.kunde)}</span></td><td>${marke(a.status)}</td>
        <td class="r">${a.netto == null ? '' : chf(a.netto)}</td><td class="r">${a.margeProzent == null ? '' : prozent(a.margeProzent)}</td>
        <td>${a.naechstesNachfassen ? (a.faellig ? pille(relativ(u.heute, a.naechstesNachfassen), 'warn') : datumKurz(a.naechstesNachfassen)) : ''}</td></tr>`).join('')}</tbody></table></div>`;
      $$('[data-auf]').forEach((z) => z.onclick = (e) => { if (!e.target.closest('a')) location.hash = `#/a/${z.dataset.auf}`; });
    }
  };
  $('#suche').oninput = zeichne;
  $$('[data-ansicht]').forEach((b) => b.onclick = () => { ansicht = b.dataset.ansicht; $$('[data-ansicht]').forEach((x) => x.setAttribute('aria-pressed', x === b)); zeichne(); });
  $('#csv').onclick = () => lade('offerten.csv', 'text/csv', exportCsv());
  zeichne();
  masse(inhalt);
}
function ziehen(u) {
  let a = null;
  const ziele = { entwurf: ['versandt'], versandt: ['nachfassen', 'angenommen', 'abgelehnt'], nachfassen: ['angenommen', 'abgelehnt'] };
  $$('.ticket').forEach((t) => {
    t.ondragstart = (e) => { a = u.anfragen.find((x) => x.id === +t.dataset.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', a.nr); t.classList.add('zieht'); };
    t.ondragend = () => { a = null; t.classList.remove('zieht'); $$('.bahn').forEach((b) => b.classList.remove('ziel')); };
  });
  $$('.bahn').forEach((b) => {
    b.ondragover = (e) => { if (a && ziele[a.status]?.includes(b.dataset.bahn)) { e.preventDefault(); b.classList.add('ziel'); } };
    b.ondragleave = (e) => { if (!b.contains(e.relatedTarget)) b.classList.remove('ziel'); };
    b.ondrop = (e) => { e.preventDefault(); const x = a; wechsle({ id: x.versionId, ampel: x.ampel, margeProzent: x.margeProzent }, b.dataset.bahn, route).catch((f) => melde(f.message)); };
  });
}

// ---------- Nachfassen
function bindeAktionen(neuLaden) {
  $$('[data-erledigen]').forEach((b) => b.onclick = () => frage({
    titel: 'Wie ist es gelaufen?', text: 'Ihre Notiz steht danach im Verlauf der Offerte.', ok: 'Als erledigt speichern',
    felder: [{ id: 'notiz', name: 'Ergebnis', typ: 'textarea', platz: 'zum Beispiel: Entscheid fällt nächste Woche' }],
    aktion: async (w) => { await api(`/nachfassen/${b.dataset.erledigen}/erledigen`, 'POST', w); melde('Im Verlauf festgehalten.'); await neuLaden(); },
  }));
  $$('[data-verschieben]').forEach((b) => b.onclick = () => frage({
    titel: 'Nachfassen verschieben', ok: 'Verschieben',
    felder: [{ id: 'faellig', name: 'Neues Datum', typ: 'date', wert: b.dataset.datum }, { id: 'grund', name: 'Grund (freiwillig)' }],
    aktion: async (w) => { await api(`/nachfassen/${b.dataset.verschieben}/verschieben`, 'POST', w); melde(`Verschoben auf ${datum(w.faellig)}.`); await neuLaden(); },
  }));
}
async function seiteNachfassen() {
  await nav('nachfassen');
  const { heute, aktionen } = await api('/nachfassen');
  const gruppen = [['Überfällig', (n) => n < 0], ['Heute', (n) => n === 0], ['Nächste 7 Tage', (n) => n > 0 && n <= 7], ['Später', (n) => n > 7]]
    .map(([t, f]) => [t, aktionen.filter((x) => f(tageBis(heute, x.faellig)))]).filter(([, l]) => l.length);
  const wert = aktionen.reduce((s, n) => s + (n.netto ?? 0), 0);
  inhalt.innerHTML = `<div class="kopf"><div><h1>Nachfassen</h1><p class="unter">${aktionen.length ? `${aktionen.length} geplante ${aktionen.length === 1 ? 'Kontakt' : 'Kontakte'} mit einem Offertenwert von CHF ${chfRund(wert)}. Beim Versand einer Offerte plant das Cockpit den nächsten Anruf selbst.` : 'Beim Versand einer Offerte plant das Cockpit den nächsten Anruf selbst.'}</p></div></div>
    ${gruppen.length ? gruppen.map(([t, l]) => `<section class="gruppe"><h2>${t}<span>${l.length}</span></h2>${l.map((n) => `<article class="karte anruf">
      <div class="tag ${n.faellig <= heute ? 'jetzt' : ''}"><span>${wochentag(n.faellig)}</span><b>${+n.faellig.slice(8)}</b><span>${monat(+n.faellig.slice(5, 7) - 1)}</span></div>
      <div class="was"><h3><a href="#/a/${n.anfrage_id}">${esc(n.kunde)}</a></h3><p>${esc(n.betreff)}</p>
        <p class="klein">${ic(KANAL[n.art])}${esc(n.art)}${n.kontakt ? ` mit ${esc(n.kontakt)}` : ''}${n.versandtAm ? ` · Offerte ${relativ(heute, n.versandtAm)} versandt` : ''}${n.notiz ? ` · ${esc(n.notiz)}` : ''}</p></div>
      <div class="wert zahl">${n.netto ? `CHF ${chfRund(n.netto)}` : ''}</div>
      <div class="reihe"><button class="knopf ${n.faellig <= heute ? 'primaer' : ''} eng" data-erledigen="${n.id}">${ic('haken')}Erledigt</button><button class="knopf eng" data-verschieben="${n.id}" data-datum="${n.faellig < heute ? heute : n.faellig}">Verschieben</button></div></article>`).join('')}</section>`).join('')
      : `<div class="karte leer">${ic('haken')}Nichts offen.</div>`}`;
  bindeAktionen(seiteNachfassen);
}

// ---------- Neue Anfrage
async function seiteNeu() {
  await nav('neu');
  const symbole = { schweiss: 'ruesten', serie: 'kopie', konstruktion: 'stift' };
  inhalt.innerHTML = `<div class="kopf"><div><h1>Neue Anfrage</h1><p class="unter">Mit einer Vorlage ist die Kalkulation schon vorbereitet. Sie passen nur noch Mengen und Ansätze an.</p></div></div>
    <form id="f" class="karte neu"><fieldset class="vorlagen"><legend>Womit möchten Sie beginnen?</legend>
      ${[...Object.entries(VORLAGEN), ['leer', { name: 'Leere Offerte', text: 'Alles selbst erfassen' }]].map(([k, v], i) => `<label><input type="radio" name="vorlage" value="${k}" ${i ? '' : 'checked'}>${ic(symbole[k] ?? 'dokument')}<b>${v.name}</b><span>${v.text}</span></label>`).join('')}</fieldset>
      <div class="raster"><label class="feld">Kunde<input name="kunde" required placeholder="Firma"></label><label class="feld">Betreff<input name="betreff" required placeholder="Worum geht es?"></label>
        <label class="feld">Kontaktperson<input name="kontakt"></label><label class="feld">Ort<input name="ort"></label><label class="feld breit">Interne Notiz<textarea name="notiz"></textarea></label></div>
      <div class="reihe"><button class="knopf primaer">Weiter zur Kalkulation${ic('pfeil')}</button></div></form>`;
  $('#f').onsubmit = async (ev) => {
    ev.preventDefault();
    try { location.hash = `#/a/${(await api('/anfragen', 'POST', Object.fromEntries(new FormData(ev.target)))).id}`; } catch (e) { melde(e.message); }
  };
}

// ---------- Offerte: Kalkulation, Dokument, Verlauf
const NEUE_ZEILE = {
  material: () => ({ art: 'material', text: '', mengeProStk: 1, einheit: 'kg', preis: 0 }),
  zeit: () => ({ art: 'zeit', text: '', minutenProStk: 10, ansatz: 11000 }),
  ruesten: () => ({ art: 'ruesten', text: '', minuten: 60, ansatz: 11000 }),
  neben: () => ({ art: 'neben', text: '', betrag: 0, basis: 'los' }),
};
const ART = { material: ['Material', 'material'], zeit: ['Arbeitszeit', 'uhr'], ruesten: ['Rüsten', 'ruesten'], neben: ['Fremdleistung', 'lkw'] };
const TEILE = [['material', 'Material'], ['arbeit', 'Arbeit und Rüsten'], ['fremd', 'Fremdleistungen'], ['gemein', 'Gemeinkosten'], ['marge', 'Deckungsbeitrag']];
const massFeld = (name, wert, einheit, label, extra = '') => `<label class="mass"><span class="vh">${label}</span><input ${extra} data-zfeld="${name}" type="number" step="any" min="0" value="${wert}"><span aria-hidden="true">${esc(einheit)}</span></label>`;

let sichereJetzt = async () => {};
let reiter = 'kalkulation';
async function seiteAnfrage(id, versionId) {
  await nav('');
  const a = await api(`/anfragen/${id}`), e = await api('/einstellungen');
  const v = a.versionen.find((x) => x.id === versionId) ?? a.versionen.find((x) => x.status === 'entwurf') ?? a.versionen[0];
  const laden = (vid = v?.id) => seiteAnfrage(id, vid);
  const entwurf = v?.status === 'entwurf';
  const d = v && structuredClone(v.daten);
  let erg = v?.ergebnis, fehler = null;

  inhalt.innerHTML = `
    <div class="kopf"><div><a class="pfad" href="#/">${ic('zurueck')}Alle Offerten</a><h1>${esc(a.betreff)}</h1>
        <p class="unter">${esc(a.nr)} · ${esc(a.kunde)}${a.kontakt ? `, ${esc(a.kontakt)}` : ''} <button class="symbol klein-symbol" id="stammdaten" title="Angaben ändern" aria-label="Angaben ändern">${ic('stift')}</button></p></div>
      <div class="reihe" id="status-knoepfe"></div></div>
    ${a.notiz ? `<div class="hinweis notiz">${ic('info')}<div>${esc(a.notiz)}</div></div>` : ''}
    <div class="werkzeug"><div class="wahl" role="tablist" aria-label="Bereich">${[['kalkulation', 'Kalkulation', 'regler'], ['dokument', 'Offerte für den Kunden', 'dokument'], ['verlauf', 'Verlauf', 'uhr']].map(([k, n, i]) => `<button role="tab" data-reiter="${k}" aria-selected="${reiter === k}">${ic(i)}${n}</button>`).join('')}</div>
      <div class="versionen">${a.versionen.map((x) => `<button data-version="${x.id}" aria-pressed="${x.id === v.id}">Version ${x.nr} ${marke(x.status)}</button>`).join('')}
        ${a.versionen.some((x) => ['entwurf', 'angenommen'].includes(x.status)) ? '' : `<button id="neue-version">${ic('plus')}Neue Version</button>`}</div></div>
    ${v ? '<div id="bereich"></div>' : `<div class="karte leer">${ic('dokument')}Noch keine Version vorhanden.</div>`}`;
  $$('[data-version]').forEach((b) => b.onclick = async () => { await sichereJetzt(); laden(+b.dataset.version); });
  $('#neue-version')?.addEventListener('click', async () => {
    try { const n = await api(`/anfragen/${id}/versionen`, 'POST'); reiter = 'kalkulation'; melde('Neue Version als Kopie angelegt. Die alte bleibt unverändert.'); laden(n.versionen[0].id); } catch (x) { melde(x.message); }
  });
  $('#stammdaten').onclick = () => frage({
    titel: 'Angaben zur Anfrage', ok: 'Speichern',
    felder: [{ id: 'kunde', name: 'Kunde', wert: a.kunde }, { id: 'kontakt', name: 'Kontaktperson', wert: a.kontakt }, { id: 'ort', name: 'Ort', wert: a.ort }, { id: 'betreff', name: 'Betreff', wert: a.betreff }, { id: 'notiz', name: 'Interne Notiz', wert: a.notiz }],
    aktion: async (w) => { await sichereJetzt(); await api(`/anfragen/${id}`, 'PATCH', w); await laden(); },
  });
  if (!v) return;

  // Entwürfe speichern sich selbst, kurz nach der letzten Eingabe und beim Verlassen.
  let uhr = null;
  const stand = (t, art = '') => { const s = $('#stand'); if (s) { s.textContent = t; s.className = `klein ${art}`; } };
  sichereJetzt = async () => {
    if (!uhr) return;
    clearTimeout(uhr); uhr = null;
    if (fehler) return;
    try { v.rev = (await api(`/versionen/${v.id}`, 'PUT', { daten: d, rev: v.rev })).rev; stand(speicherVerfuegbar() ? 'Gespeichert' : 'Ihr Browser erlaubt kein Speichern'); } catch (x) { stand(x.message, 'rot'); }
  };
  async function geaendert() {
    try { erg = await api('/rechnen', 'POST', { daten: d }); fehler = null; } catch (x) { fehler = x.message; }
    clearTimeout(uhr);
    uhr = setTimeout(() => sichereJetzt(), 500);
    stand(fehler ? 'Nicht gespeichert' : 'Speichert …', fehler ? 'rot' : '');
    zeichneErgebnis();
  }

  function knoepfe() {
    const k = $('#status-knoepfe');
    const b = (nach, text, art = '', i = '') => `<button class="knopf ${art}" data-nach="${nach}">${i && ic(i)}${text}</button>`;
    k.innerHTML = {
      entwurf: `<span class="klein" id="stand">Gespeichert</span><button class="symbol" id="verwerfen" title="Entwurf verwerfen" aria-label="Entwurf verwerfen">${ic('x')}</button>${b('versandt', 'Als versandt markieren', 'primaer', 'senden')}`,
      versandt: b('abgelehnt', 'Verloren') + b('nachfassen', 'Auf Nachfassen setzen') + b('angenommen', 'Gewonnen', 'gruen', 'haken'),
      nachfassen: b('abgelehnt', 'Verloren') + b('angenommen', 'Gewonnen', 'gruen', 'haken'),
      angenommen: `<button class="knopf primaer" id="uebergabe">${ic('laden')}Sollstunden ans Projekt übergeben</button>`,
    }[v.status] ?? '';
    $$('[data-nach]', k).forEach((x) => x.onclick = async () => {
      if (fehler) return melde(fehler);
      await sichereJetzt();
      wechsle({ id: v.id, ampel: erg.ampel, margeProzent: erg.margeProzent }, x.dataset.nach, () => laden()).catch((f) => melde(f.message));
    });
    $('#verwerfen')?.addEventListener('click', () => frage({
      titel: `Entwurf Version ${v.nr} verwerfen?`, text: 'Der Entwurf wird gelöscht. Versandte Versionen bleiben bestehen.', ok: 'Verwerfen',
      aktion: async () => { clearTimeout(uhr); uhr = null; await api(`/versionen/${v.id}`, 'DELETE'); await seiteAnfrage(id); },
    }));
    $('#uebergabe')?.addEventListener('click', () => { lade(`${a.nr}-projekt.json`, 'application/json', JSON.stringify(uebergabe(v.id), null, 2)); melde('Positionen und Sollstunden exportiert.'); });
  }

  function zeichneErgebnis() {
    const s = $('#ergebnis');
    if (!s) return;
    $('#rechenfehler').innerHTML = fehler ? `<div class="hinweis err">${ic('warn')}<div>${esc(fehler)}</div></div>` : '';
    if (fehler) return;
    const summe = (...f) => erg.positionen.reduce((x, p) => x + f.reduce((y, k) => y + p.kosten[k], 0), 0);
    const w = { material: summe('material', 'materialzuschlag'), arbeit: summe('zeit', 'ruesten'), fremd: summe('neben'), gemein: summe('verwaltung', 'risiko'), marge: Math.max(0, erg.deckungsbetrag) };
    const ganz = Object.values(w).reduce((x, y) => x + y, 0) || 1;
    const skala = Math.max(30, Math.ceil((erg.margeProzent ?? 0) / 10) * 10, e.mindestmarge + 10);
    const m = Math.max(0, Math.min(skala, erg.margeProzent ?? 0));
    const art = { ok: 'ok', unter_mindestmarge: 'warn', verlust: 'err', leer: '' }[erg.ampel];
    s.innerHTML = `<p class="klein">Nettopreis</p><p class="preis zahl">CHF ${chf(erg.netto)}</p>
      <div class="marge"><div class="reihe zwischen"><span>Marge</span><b class="zahl ${art}">${prozent(erg.margeProzent)}</b></div>
        <div class="skala ${art}"><i data-b="${m / skala * 100}"></i><em data-l="${e.mindestmarge / skala * 100}" title="Mindestmarge"></em></div><span class="klein">Strich: Mindestmarge ${e.mindestmarge} %</span></div>
      ${erg.hinweise.length ? `<div class="hinweis ${art}">${ic('warn')}<div>${esc(erg.hinweise.join(' '))}</div></div>` : ''}
      <div class="stapelbalken" role="img" aria-label="Zusammensetzung des Preises">${TEILE.filter(([k]) => w[k]).map(([k, n]) => `<i class="k-${k}" data-b="${w[k] / ganz * 100}" data-tipp="${n}|CHF ${chf(w[k])}|${prozent(w[k] / ganz * 100)}"></i>`).join('')}</div>
      <dl class="teile">${TEILE.map(([k, n]) => `<dt><i class="k-${k}"></i>${n}</dt><dd>${chf(k === 'marge' ? erg.deckungsbetrag : w[k])}</dd>`).join('')}</dl>
      <dl class="teile unten">${erg.rabattBetrag ? `<dt>davon Rabatt gewährt</dt><dd>-${chf(erg.rabattBetrag)}</dd>` : ''}<dt>MWST ${d.mwst} %</dt><dd>${chf(erg.mwstBetrag)}</dd><dt><b>Total inkl. MWST</b></dt><dd><b>${chf(erg.total)}</b></dd></dl>`;
    const mr = $('#max-rabatt');
    if (mr) mr.textContent = erg.maxRabatt ? `Bis ${String(erg.maxRabatt)} % bleibt die Mindestmarge gewahrt.` : 'Kein Spielraum über der Mindestmarge.';
    for (const f of ['marge', 'rabatt']) { const o = $(`#wert-${f}`); if (o) o.textContent = `${d[f]} %`; }

    d.positionen.forEach((p, i) => {
      const k = $(`[data-p="${i}"]`);
      if (!k) return;
      const x = erg.positionen[i];
      $('.einzel', k).textContent = chf(x.einzelpreis);
      $('.betrag', k).textContent = chf(x.total);
      $$('[data-z]', k).forEach((z, j) => { $('.kosten', z).textContent = chf(Math.round(kostenBeiMenge([p.zeilen[j]], p.menge, { material: 0, verwaltung: 0, risiko: 0 }).herstellkosten)); });
      const hoch = Math.max(x.einzelpreis, ...x.staffeln.map((q) => q.einzelpreis));
      const alle = [...x.staffeln.map((q) => [q.menge, q.einzelpreis, q.total, q.margeProzent, 0]), ...(x.staffeln.some((q) => q.menge === p.menge) || !x.staffeln.length ? [] : [[p.menge, x.einzelpreis, x.total, x.margeProzent, 1]])].sort((q, r) => q[0] - r[0]);
      $('.staffel', k).innerHTML = alle.length ? `<table><thead><tr><th>Menge</th><th>Einzelpreis</th><th class="r">Betrag</th><th class="r">Marge</th></tr></thead><tbody>${alle.map(([q, ep, t, mp, hier]) => `<tr class="${hier ? 'hier' : ''}"><td class="zahl">${franken(q)}${hier ? ' (offeriert)' : ''}</td><td><span class="balken"><i data-b="${ep / hoch * 100}"></i></span><span class="zahl">${chf(ep)}</span></td><td class="r">${chf(t)}</td><td class="r">${prozent(mp)}</td></tr>`).join('')}</tbody></table>` : '';
    });
    masse($('#bereich'));
  }

  function zeichnePositionen() {
    const zeile = (k, j) => {
      const felder = {
        material: () => massFeld('mengeProStk', k.mengeProStk, `${k.einheit || 'kg'}/Stk`, 'Menge pro Stück') + massFeld('preis', k.preis / 100, `CHF/${k.einheit || 'kg'}`, 'Preis pro Einheit', 'data-chf'),
        zeit: () => massFeld('minutenProStk', k.minutenProStk, 'Min./Stk', 'Minuten pro Stück') + massFeld('ansatz', k.ansatz / 100, 'CHF/h', 'Stundenansatz', 'data-chf'),
        ruesten: () => massFeld('minuten', k.minuten, 'Min. total', 'Rüstzeit') + massFeld('ansatz', k.ansatz / 100, 'CHF/h', 'Stundenansatz', 'data-chf'),
        neben: () => `<select data-zfeld="basis" aria-label="Verrechnung"><option value="los" ${k.basis === 'los' ? 'selected' : ''}>einmalig</option><option value="stueck" ${k.basis === 'stueck' ? 'selected' : ''}>pro Stück</option></select>` + massFeld('betrag', k.betrag / 100, 'CHF', 'Betrag', 'data-chf'),
      }[k.art]();
      return `<div class="kz-zeile" data-z="${j}"><span class="art k-text-${k.art}" title="${ART[k.art][0]}">${ic(ART[k.art][1])}</span><input data-zfeld="text" value="${esc(k.text)}" aria-label="Beschreibung ${ART[k.art][0]}" placeholder="${ART[k.art][0]}">${felder}<output class="kosten zahl"></output>${entwurf ? `<button type="button" class="symbol" data-zeile-weg aria-label="Zeile entfernen">${ic('x')}</button>` : '<span></span>'}</div>`;
    };
    $('#positionen').innerHTML = d.positionen.map((p, i) => `<section class="karte position" data-p="${i}">
      <div class="pos-kopf"><span class="nr">${i + 1}</span><input class="titel" data-feld="bezeichnung" value="${esc(p.bezeichnung)}" aria-label="Bezeichnung auf der Offerte" placeholder="Bezeichnung, wie sie auf der Offerte steht">${entwurf ? `<button type="button" class="symbol" data-position-weg aria-label="Position entfernen">${ic('x')}</button>` : ''}</div>
      <div class="pos-zahlen"><label class="feld">Menge<input data-feld="menge" type="number" step="any" min="0" value="${p.menge}"></label><label class="feld">Einheit<input data-feld="einheit" value="${esc(p.einheit)}"></label>
        <div class="feld">Einzelpreis<output class="einzel zahl"></output></div><div class="feld">Betrag CHF<output class="betrag zahl"></output></div></div>
      <div class="zeilen">${p.zeilen.length ? '<div class="zeilen-kopf" aria-hidden="true"><span>Was es kostet</span><span>Kosten CHF</span></div>' : ''}${p.zeilen.map(zeile).join('')}</div>
      ${entwurf ? `<div class="reihe dazu">${Object.entries(ART).map(([k, [n, i2]]) => `<button type="button" class="knopf eng" data-zeile-neu="${k}">${ic(i2)}${n}</button>`).join('')}</div>` : ''}
      <details ${(p.staffeln ?? []).length || p.preisManuell != null ? 'open' : ''}><summary>Staffelpreise und Preis von Hand</summary><div class="raster"><label class="feld">Staffelmengen<input data-feld="staffeln" value="${(p.staffeln ?? []).join(', ')}" placeholder="zum Beispiel 50, 100, 500"></label>
        <label class="feld">Einzelpreis von Hand (CHF)<input data-feld="preisManuell" type="number" step="0.05" min="0" value="${p.preisManuell != null ? p.preisManuell / 100 : ''}" placeholder="leer: wird gerechnet"></label></div><div class="staffel"></div></details></section>`).join('')
      + (entwurf ? `<button type="button" class="knopf neue-pos" id="position-neu">${ic('plus')}Position hinzufügen</button>` : '');
  }

  function zeigeKalkulation() {
    const kopf = (f) => f.split('.').reduce((o, k) => o[k], d);
    $('#bereich').innerHTML = `<div class="kalk"><fieldset class="stapel" id="felder" ${entwurf ? '' : 'disabled'}>
        ${entwurf ? '' : `<div class="hinweis">${ic('schloss')}<div>Diese Version ist eingefroren${v.versandt_am ? `: versandt am ${datum(v.versandt_am)}, gültig bis ${datum(v.gueltig_bis)}` : ''}.${v.grund ? ` Grund: ${esc(v.grund)}.` : ''}${['angenommen', 'ersetzt'].includes(v.status) ? '' : ' Für Änderungen legen Sie eine neue Version an.'}</div></div>`}
        <div class="stapel" id="positionen"></div>
        <details class="karte"><summary>Zuschläge und Texte</summary><div class="raster">${[['zuschlaege.material', 'Materialgemeinkosten'], ['zuschlaege.verwaltung', 'Verwaltung und Vertrieb'], ['zuschlaege.risiko', 'Risiko'], ['mwst', 'MWST']].map(([f, n]) => `<label class="feld">${n}<span class="mass"><input data-kopf="${f}" type="number" step="any" min="0" value="${kopf(f)}"><span>%</span></span></label>`).join('')}
          <label class="feld breit">Einleitung auf der Offerte<textarea data-kopf="einleitung">${esc(d.einleitung)}</textarea></label><label class="feld breit">Bedingungen auf der Offerte<textarea data-kopf="bedingungen">${esc(d.bedingungen)}</textarea></label></div></details>
      </fieldset>
      <aside class="stapel fest"><section class="karte"><div id="rechenfehler"></div><div id="ergebnis"></div></section>
        ${entwurf ? `<section class="karte spiel"><h2>Was wäre, wenn</h2><label class="feld"><span class="reihe zwischen">Zielmarge<output id="wert-marge" class="zahl"></output></span><input type="range" data-kopf="marge" min="0" max="40" step="0.5" value="${d.marge}"></label>
          <label class="feld"><span class="reihe zwischen">Rabatt<output id="wert-rabatt" class="zahl"></output></span><input type="range" data-kopf="rabatt" min="0" max="25" step="0.5" value="${d.rabatt}"><small id="max-rabatt"></small></label></section>` : ''}</aside></div>`;
    zeichnePositionen();
    zeichneErgebnis();
    const felder = $('#bereich');
    felder.oninput = (ev) => {
      const t = ev.target, p = d.positionen[t.closest('[data-p]')?.dataset.p], zahl = t.value === '' ? NaN : Number(t.value);
      if (t.dataset.kopf) {
        const f = t.dataset.kopf;
        if (f === 'einleitung' || f === 'bedingungen') d[f] = t.value;
        else if (f.startsWith('zuschlaege.')) d.zuschlaege[f.split('.')[1]] = zahl;
        else d[f] = zahl;
      } else if (t.dataset.zfeld) {
        const z = p.zeilen[t.closest('[data-z]').dataset.z], f = t.dataset.zfeld;
        z[f] = f === 'text' || f === 'basis' ? t.value : 'chf' in t.dataset ? Math.round(zahl * 10000) / 100 : zahl;
      } else if (t.dataset.feld) {
        const f = t.dataset.feld;
        if (f === 'staffeln') p.staffeln = t.value.split(/[,;\s]+/).filter(Boolean).map(Number);
        else if (f === 'preisManuell') { if (t.value === '') delete p.preisManuell; else p.preisManuell = Math.round(zahl * 100); }
        else if (f === 'menge') p.menge = zahl;
        else p[f] = t.value;
      } else return;
      geaendert();
    };
    felder.onclick = (ev) => {
      const b = ev.target.closest('button');
      if (!b || !entwurf) return;
      const i = b.closest('[data-p]')?.dataset.p;
      let ziel;
      if (b.id === 'position-neu') { d.positionen.push({ bezeichnung: '', menge: 1, einheit: 'Stk', staffeln: [], zeilen: [] }); ziel = `[data-p="${d.positionen.length - 1}"] .titel`; }
      else if ('positionWeg' in b.dataset) d.positionen.splice(i, 1);
      else if (b.dataset.zeileNeu) { d.positionen[i].zeilen.push(NEUE_ZEILE[b.dataset.zeileNeu]()); ziel = `[data-p="${i}"] [data-z="${d.positionen[i].zeilen.length - 1}"] input`; }
      else if ('zeileWeg' in b.dataset) d.positionen[i].zeilen.splice(b.closest('[data-z]').dataset.z, 1);
      else return;
      zeichnePositionen(); geaendert();
      if (ziel) $(ziel).focus();
    };
  }

  function zeigeDokument() {
    $('#bereich').oninput = $('#bereich').onclick = null;
    $('#bereich').innerHTML = `<div class="hinweis">${ic('auge')}<div>So sieht es der Kunde: nur Preise, keine Kosten und keine Marge.</div><a class="knopf eng" target="_blank" rel="noopener" href="druck.html#${v.id}">${ic('druck')}Drucken oder PDF</a></div>
      <div class="pult">${fehler ? `<div class="hinweis err">${ic('warn')}<div>${esc(fehler)}</div></div>` : offerte(a, { ...v, daten: d, ergebnis: erg }, e)}</div>`;
  }
  function zeigeVerlauf() {
    $('#bereich').oninput = $('#bereich').onclick = null;
    $('#bereich').innerHTML = `<div class="spalten"><section class="karte"><header><h2>Was bisher geschah</h2></header><ol class="verlauf">${a.protokoll.map((p) => `<li><time>${zeitpunkt(p.zeit)}</time>${esc(p.text)}</li>`).join('')}</ol></section>
      <section class="karte"><header><h2>Nachfassen</h2><button class="knopf eng" id="nf-neu">${ic('plus')}Planen</button></header>
        ${a.nachfassen.length ? `<ul class="nf">${a.nachfassen.map((n) => `<li><div class="reihe zwischen"><b>${esc(n.art)}, ${datum(n.faellig)}</b>${n.status === 'offen' ? (n.faellig <= a.heute ? pille('Fällig', 'warn') : pille(relativ(a.heute, n.faellig), 'info')) : marke(n.status)}</div>${n.notiz ? `<p class="klein">${esc(n.notiz)}</p>` : ''}
          ${n.status === 'offen' ? `<div class="reihe"><button class="knopf eng" data-erledigen="${n.id}">Erledigt</button><button class="knopf eng still" data-verschieben="${n.id}" data-datum="${n.faellig < a.heute ? a.heute : n.faellig}">Verschieben</button></div>` : ''}</li>`).join('')}</ul>` : `<div class="leer">${ic('telefon')}Wird beim Versand automatisch geplant.</div>`}</section></div>`;
    bindeAktionen(() => laden());
    $('#nf-neu').onclick = () => frage({
      titel: 'Nachfassen planen', ok: 'Planen',
      felder: [{ id: 'art', name: 'Wie?', optionen: ['Telefon', 'E-Mail', 'Besuch'] }, { id: 'faellig', name: 'Wann?', typ: 'date', wert: a.heute }, { id: 'notiz', name: 'Notiz (freiwillig)' }],
      aktion: async (w) => { await api(`/anfragen/${id}/nachfassen`, 'POST', w); await laden(); },
    });
  }
  const zeige = () => { $$('[data-reiter]').forEach((b) => b.setAttribute('aria-selected', b.dataset.reiter === reiter)); ({ kalkulation: zeigeKalkulation, dokument: zeigeDokument, verlauf: zeigeVerlauf })[reiter](); masse(inhalt); };
  $$('[data-reiter]').forEach((b) => b.onclick = async () => { await sichereJetzt(); reiter = b.dataset.reiter; zeige(); });
  knoepfe();
  zeige();
}

// ---------- Ansätze
async function seiteEinstellungen() {
  await nav('einstellungen');
  const e = await api('/einstellungen');
  const G = [
    ['Marge und Zuschläge', 'Gilt als Vorgabe für neue Offerten.', [['zielmarge', 'Zielmarge', '%'], ['mindestmarge', 'Mindestmarge', '%'], ['zuschlagMaterial', 'Materialgemeinkosten', '%'], ['zuschlagVerwaltung', 'Verwaltung und Vertrieb', '%'], ['zuschlagRisiko', 'Risiko', '%'], ['mwst', 'MWST', '%']]],
    ['Fristen', 'Danach richten sich Gültigkeit und automatisches Nachfassen.', [['gueltigTage', 'Offerte gültig', 'Tage'], ['nachfassenTage', 'Nachfassen nach', 'Tagen']]],
    ['Absender', 'Steht im Kopf jeder Offerte.', [['firma', 'Firma'], ['firmaZeile', 'Adresse']]],
  ];
  inhalt.innerHTML = `<div class="kopf"><div><h1>Ansätze</h1><p class="unter">Einmal festgelegt, rechnen alle neuen Offerten gleich. Liegt eine Marge darunter, verlangt das Cockpit vor dem Versand eine Begründung.</p></div></div>
    <form id="f" class="stapel">${G.map(([t, x, l]) => `<section class="karte gruppe-e"><div><h2>${t}</h2><p class="klein">${x}</p></div><div class="raster">${l.map(([k, n, m]) => `<label class="feld">${n}${m ? `<span class="mass"><input name="${k}" type="number" step="any" min="0" value="${esc(e[k])}"><span>${m}</span></span>` : `<input name="${k}" value="${esc(e[k])}">`}</label>`).join('')}</div></section>`).join('')}
      <div class="reihe"><button class="knopf primaer">Speichern</button><button type="button" class="knopf" id="json">${ic('laden')}Alle Daten exportieren</button></div></form>`;
  masse(inhalt);
  $('#json').onclick = () => lade('offerten.json', 'application/json', JSON.stringify(exportAlles(), null, 2));
  $('#f').onsubmit = async (ev) => {
    ev.preventDefault();
    const w = Object.fromEntries(new FormData(ev.target));
    for (const k of Object.keys(w)) if (typeof e[k] === 'number') w[k] = w[k] === '' ? null : Number(w[k]);
    try { await api('/einstellungen', 'PUT', w); melde('Gespeichert.'); } catch (x) { melde(x.message); }
  };
}

// ---------- Adressen
let letzte = null;
async function route() {
  await sichereJetzt();
  sichereJetzt = async () => {};
  tipp.hidden = true;
  const [, seite = '', id] = location.hash.split('/');
  if (letzte !== location.hash) { if (seite === 'a') reiter = 'kalkulation'; scrollTo(0, 0); }
  letzte = location.hash;
  try {
    if (seite === 'a') await seiteAnfrage(+id);
    else if (seite === 'nachfassen') await seiteNachfassen();
    else if (seite === 'neu') await seiteNeu();
    else if (seite === 'einstellungen') await seiteEinstellungen();
    else await seiteStart();
  } catch (e) { inhalt.innerHTML = `<div class="karte leer">${ic('warn')}${esc(e.message)}<a class="knopf" href="#/">Zu den Offerten</a></div>`; }
}
addEventListener('hashchange', route);
addEventListener('pagehide', () => sichereJetzt());
route();
