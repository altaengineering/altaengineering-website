// Oberfläche der Demo.
import { api, ich as werBinIch, rollen, waehleRolle, zuruecksetzen } from './speicher.js';
const $ = (s, w = document) => w.querySelector(s);
const inhalt = $('#inhalt');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const datum = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '');
const franken = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '’');
const FREIGABE = { entwurf: 'Entwurf, für Kunden unsichtbar', beim_kunden: 'Wartet auf Entscheid', erteilt: 'Erteilt', zurueckgewiesen: 'Zurückgewiesen' };

let ich = null;
const kann = (recht) => ich.rechte.includes(recht);

let meldungsUhr;
function melde(t) {
  $('#meldung').textContent = t;
  clearTimeout(meldungsUhr);
  meldungsUhr = setTimeout(() => { $('#meldung').textContent = ''; }, 4500);
}

function frage({ titel, text = '', felder = [], ok, aktion }) {
  const d = $('#dialog');
  $('#dialog-titel').textContent = titel;
  $('#dialog-text').textContent = text;
  $('#dialog-ok').textContent = ok;
  $('#dialog-fehler').textContent = '';
  $('#dialog-felder').innerHTML = felder.map((f) => `<label class="feld">${esc(f.name)}${
    f.optionen ? `<select name="${f.id}">${f.optionen.map(([w, n]) => `<option value="${esc(w)}">${esc(n)}</option>`).join('')}</select>`
    : f.typ === 'textarea' ? `<textarea name="${f.id}">${esc(f.wert ?? '')}</textarea>`
    : `<input name="${f.id}" type="${f.typ ?? 'text'}" value="${esc(f.wert ?? '')}">`}</label>`).join('');
  d.querySelector('form').onsubmit = async (ev) => {
    if (ev.submitter?.value !== 'ja') return;
    ev.preventDefault();
    const werte = Object.fromEntries(felder.map((f) => [f.id, d.querySelector(`[name="${f.id}"]`).value]));
    try { await aktion(werte); d.close(); } catch (e) { $('#dialog-fehler').textContent = e.message; }
  };
  d.showModal();
}

async function tue(pfad, methode, body, text) {
  try { await api(pfad, methode, body); if (text) melde(text); await route(); } catch (e) { melde(e.message); }
}

// ---------- Rollenwahl der Demo
let personen = rollen();
function waehle(id) {
  waehleRolle(id);
  if (location.hash && location.hash !== '#/') history.replaceState(null, '', '#/');
  start();
}
function seiteRollenwahl() {
  $('#kopf').hidden = true;
  inhalt.innerHTML = `<div class="anmeldung karte"><h1>Kundenportal: Projektansicht</h1>
    <p>So könnte ein bestehendes Kundenportal um Projekte erweitert werden: anfragen, Richtpreis erhalten, beauftragen, Meilensteine verfolgen, freigeben. Die Ansicht ist als Erweiterung gedacht, alles Übrige bleibt im bestehenden Portal.</p>
    <p class="klein">Rollenwahl der Demo. Es gibt kein Login: Wählen Sie, aus wessen Sicht Sie den Bereich ansehen. Die Rolle lässt sich oben jederzeit wechseln. Rechte und Kundentrennung sind hier im Browser nachgebildet, in einem echten Portal prüft sie der Server.</p>
    <div class="personen">${personen.map((p) => `<button data-wer="${esc(p.id)}"><span><strong>${esc(p.name)}</strong>${p.firma ? '<br><span class="klein">' + esc(p.firma) + '</span>' : ''}</span></button>`).join('')}</div></div>`;
  inhalt.querySelectorAll('[data-wer]').forEach((b) => b.onclick = () => waehle(b.dataset.wer));
}

function start() {
  ich = werBinIch();
  if (!ich) return seiteRollenwahl();
  $('#kopf').hidden = false;
  $('#benutzer').innerHTML = personen.map((p) => `<option value="${esc(p.id)}" ${p.id === ich.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  $('#benutzer').onchange = (e) => waehle(e.target.value);
  $('#reset').onclick = () => frage({
    titel: 'Demo zurücksetzen', text: 'Alle Eingaben in dieser Demo werden gelöscht und die Beispieldaten wiederhergestellt.', ok: 'Zurücksetzen',
    aktion: async () => { await zuruecksetzen(); if (location.hash !== '#/') history.replaceState(null, '', '#/'); melde('Beispieldaten wiederhergestellt.'); await route(); },
  });
  const nav = ich.rolle === 'kunde'
    ? [['', 'Meine Projekte'], ...(kann('anfrage.erfassen') ? [['neu', 'Neue Anfrage']] : [])]
    : [['', 'Projekte'], ...(kann('system.ansehen') ? [['system', 'System']] : [])];
  $('#nav').innerHTML = nav.map(([p, n]) => `<a href="#/${p}" data-nav="${p}">${n}</a>`).join('');
  route();
}

// ---------- Listen
async function seiteListe() {
  const l = await api('/vorgaenge');
  if (ich.rolle === 'kunde') {
    inhalt.innerHTML = `<h1>Meine Projekte</h1><div class="karte">${l.length ? `<table class="liste"><thead><tr><th>Nummer</th><th>Projekt</th><th>Status</th><th>Erfasst</th></tr></thead><tbody>${l.map((v) => `<tr>
      <td><a href="#/v/${v.id}">${esc(v.nr)}</a></td><td class="gross"><strong>${esc(v.titel)}</strong></td>
      <td><span class="status ${v.wartetAufSie ? 'faellig' : ''}">${esc(v.statusText)}</span>${v.wartetAufSie ? '<br><span class="klein">wartet auf Sie</span>' : ''}</td>
      <td>${datum(v.erstellt)}</td></tr>`).join('')}</tbody></table>` : '<p class="klein">Noch keine Projekte.</p>'}</div>`;
    return;
  }
  inhalt.innerHTML = `<h1>Projekte</h1>
    <div class="kennzahlen">
      <div class="kennzahl"><b>${l.filter((v) => ['eingegangen', 'in_pruefung', 'rueckfrage'].includes(v.status)).length}</b><span>zu prüfen</span></div>
      <div class="kennzahl"><b>${l.filter((v) => v.status === 'richtpreis_entwurf').length}</b><span>Richtpreise warten auf Freigabe</span></div>
      <div class="kennzahl"><b>${l.filter((v) => v.status === 'beauftragt').length}</b><span>beauftragt, noch kein Projekt</span></div>
      <div class="kennzahl"><b>${l.filter((v) => v.faellig).length}</b><span>mit fälligem Nachfassen</span></div>
    </div>
    <div class="karte"><table class="liste"><thead><tr><th>Nummer</th><th>Kunde und Projekt</th><th>Status</th><th>Priorität</th><th>Nachfassen</th></tr></thead><tbody>${l.map((v) => `<tr>
      <td><a href="#/v/${v.id}">${esc(v.nr)}</a></td>
      <td class="gross"><strong>${esc(v.kunde)}</strong><br><span class="klein">${esc(v.titel)}</span></td>
      <td><span class="status">${esc(v.statusText)}</span></td>
      <td>${v.prioritaet === 'hoch' ? '<span class="status abgelehnt">hoch</span>' : esc(v.prioritaet)}</td>
      <td>${v.nachfassen ? (v.faellig ? `<span class="status faellig">fällig seit ${datum(v.nachfassen)}</span>` : datum(v.nachfassen)) : ''}</td></tr>`).join('')}</tbody></table></div>`;
}

function seiteNeu() {
  inhalt.innerHTML = `<h1>Neue Anfrage</h1><form class="karte" id="f"><div class="raster">
    <label class="feld breit">Worum geht es?<input name="titel" maxlength="200" required></label>
    <label class="feld breit">Beschreibung<textarea name="beschreibung" required placeholder="Aufgabe, Umfang, Wunschtermin"></textarea></label>
    </div><div class="knoepfe"><button class="primaer">Anfrage senden</button></div></form>`;
  $('#f').onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      const v = await api('/vorgaenge', 'POST', Object.fromEntries(new FormData(ev.target)));
      melde(`Anfrage ${v.nr} ist eingegangen.`);
      location.hash = `#/v/${v.id}`;
    } catch (e) { melde(e.message); }
  };
}

// ---------- Vorgang
function aktionsKnoepfe(v) {
  return v.aktionen.map((a, i) => `<button ${i === 0 ? 'class="primaer"' : ''} data-wechsel="${esc(a.nach)}">${esc(a.knopf)}</button>`).join('');
}
function bindeAktionen(v) {
  inhalt.querySelectorAll('[data-wechsel]').forEach((b) => b.onclick = () => {
    const a = v.aktionen.find((x) => x.nach === b.dataset.wechsel);
    frage({
      titel: a.knopf, ok: a.knopf,
      text: a.nach === 'beauftragt' ? 'Sie beauftragen die Projektleitung auf Basis des gezeigten Richtpreises und der genannten Annahmen.'
        : a.nach === 'projekt' ? 'Es werden vier Aufträge an die Umsysteme erzeugt (ERP, Zeiterfassung, Dokumente, Benachrichtigung).' : '',
      felder: a.grund ? [{ id: 'grund', name: a.grund, typ: 'textarea' }] : [],
      aktion: async (w) => { await api(`/vorgaenge/${v.id}/status`, 'POST', { von: v.status, nach: a.nach, grund: w.grund }); melde('Gespeichert.'); await route(); },
    });
  });
}

function nachrichtenKarte(v) {
  return `<div class="karte"><h2>Nachrichten</h2>
    ${v.nachrichten.length ? v.nachrichten.map((n) => `<div class="nachricht ${n.intern ? 'intern' : ''}"><span class="klein">${esc(n.autor)}, ${datum(n.zeit)}${n.intern ? ' · nur intern' : ''}</span><p>${esc(n.text)}</p></div>`).join('') : '<p class="klein">Noch keine Nachrichten.</p>'}
    ${kann('nachricht.schreiben') ? `<form id="nachricht"><label class="feld">Neue Nachricht<textarea name="text" required></textarea></label>
      ${ich.rolle !== 'kunde' ? '<label class="check"><input type="checkbox" name="anKunden"> Für den Kunden sichtbar</label>' : ''}
      <div class="knoepfe"><button>Nachricht senden</button></div></form>` : ''}</div>`;
}
function bindeNachricht(v) {
  const f = $('#nachricht');
  if (f) f.onsubmit = (ev) => {
    ev.preventDefault();
    tue(`/vorgaenge/${v.id}/nachrichten`, 'POST', { text: f.text.value, intern: ich.rolle !== 'kunde' && !f.anKunden.checked }, 'Nachricht gespeichert.');
  };
}

function seiteKundenVorgang(v) {
  const p = v.richtpreis;
  inhalt.innerHTML = `<h1>${esc(v.nr)}: ${esc(v.titel)}</h1>
    <p><span class="status">${esc(v.statusText)}</span> <span class="klein">erfasst am ${datum(v.erstellt)}</span></p>
    <div class="zwei"><div class="spalte">
      ${v.hinweis ? `<div class="karte"><h2>Rückfrage an Sie</h2><p>${esc(v.hinweis)}</p><p class="klein">Antworten Sie bitte unten bei den Nachrichten.</p></div>` : ''}
      ${p ? `<div class="karte"><h2>Richtpreis</h2><div class="preis">CHF ${franken(p.von)} bis ${franken(p.bis)}</div>
        <p>${esc(p.annahmen)}</p><p class="klein">Exkl. MWST, unverbindlicher Richtpreis, gültig bis ${datum(p.gueltigBis)}.</p>
        ${v.aktionen.length ? `<div class="knoepfe">${aktionsKnoepfe(v)}</div>` : ''}</div>` : ''}
      <div class="karte"><h2>Ihr Anliegen</h2><p class="umbruch">${esc(v.beschreibung)}</p></div>
      <div class="karte"><h2>Projektstand freigeben</h2>${v.freigaben.length ? v.freigaben.map((f) => `<div class="eintrag"><div class="was"><strong>${esc(f.titel)}</strong><br>${esc(f.beschreibung)}<br>
        <span class="klein">${f.status === 'beim_kunden' ? 'Wartet auf Ihren Entscheid' : FREIGABE[f.status] + ' am ' + datum(f.entschieden_am)}${f.kommentar ? ': ' + esc(f.kommentar) : ''}</span></div>
        ${f.status === 'beim_kunden' ? `<button class="primaer" data-erteilen="${f.id}">Freigeben</button><button data-zurueck="${f.id}">Zurückweisen</button>` : ''}</div>`).join('') : '<p class="klein">Im Moment ist nichts freizugeben.</p>'}</div>
    </div><div class="spalte">
      <div class="karte"><h2>Meilensteine und Termine</h2>${v.eintraege.length ? v.eintraege.map((e) => `<div class="eintrag"><div class="was">${esc(e.titel)}<br><span class="klein">${e.art === 'termin' ? 'Termin' : 'Meilenstein'}, ${datum(e.datum)}</span></div>${e.erledigt ? '<span class="status angenommen">erledigt</span>' : '<span class="status">geplant</span>'}</div>`).join('') : '<p class="klein">Noch keine Einträge.</p>'}</div>
      ${nachrichtenKarte(v)}
    </div></div>`;
  bindeAktionen(v);
  bindeNachricht(v);
  inhalt.querySelectorAll('[data-erteilen]').forEach((b) => b.onclick = () => frage({
    titel: 'Freigabe erteilen', ok: 'Freigeben', felder: [{ id: 'kommentar', name: 'Kommentar (freiwillig)', typ: 'textarea' }],
    aktion: async (w) => { await api(`/freigaben/${b.dataset.erteilen}/entscheid`, 'POST', { erteilt: true, ...w }); melde('Freigabe erteilt.'); await route(); },
  }));
  inhalt.querySelectorAll('[data-zurueck]').forEach((b) => b.onclick = () => frage({
    titel: 'Freigabe zurückweisen', ok: 'Zurückweisen', felder: [{ id: 'kommentar', name: 'Was soll geändert werden?', typ: 'textarea' }],
    aktion: async (w) => { await api(`/freigaben/${b.dataset.zurueck}/entscheid`, 'POST', { erteilt: false, ...w }); melde('Freigabe zurückgewiesen.'); await route(); },
  }));
}

function seiteInternVorgang(v) {
  const preisOffen = kann('richtpreis.bearbeiten') && (v.status === 'in_pruefung' || (v.status === 'richtpreis_entwurf' && ich.rolle === 'projektleitung'));
  inhalt.innerHTML = `<h1>${esc(v.nr)}: ${esc(v.titel)}</h1>
    <p><span class="status">${esc(v.statusText)}</span> <span class="klein">${esc(v.kunde.name)}, ${esc(v.kunde.ort)} · erfasst am ${datum(v.erstellt)}</span></p>
    <div class="zwei"><div class="spalte">
      <div class="karte"><h2>Nächster Schritt</h2>
        ${v.aktionen.length ? `<div class="knoepfe oben">${aktionsKnoepfe(v)}</div>` : '<p class="klein">In diesem Status gibt es für Ihre Rolle keinen Schritt.</p>'}
        ${kann('vorgang.priorisieren') ? `<label class="feld abstand">Priorität<select id="prio">${['hoch', 'normal', 'tief'].map((p) => `<option ${p === v.prioritaet ? 'selected' : ''}>${p}</option>`).join('')}</select></label>` : ''}</div>
      <div class="karte"><h2>Anfrage</h2><p class="umbruch knapp">${esc(v.beschreibung)}</p></div>
      <div class="karte"><h2>Richtpreis</h2>${preisOffen ? `<form id="preis"><div class="raster">
          <label class="feld">Von (CHF)<input name="von" type="number" min="1" step="1" value="${v.preis_von ?? ''}" required></label>
          <label class="feld">Bis (CHF)<input name="bis" type="number" min="1" step="1" value="${v.preis_bis ?? ''}" required></label>
          <label class="feld">Gültig bis<input name="gueltigBis" type="date" value="${esc(v.preis_gueltig_bis ?? '')}" required></label>
          <label class="feld breit">Annahmen (sieht der Kunde nach der Freigabe)<textarea name="annahmen" required>${esc(v.preis_annahmen)}</textarea></label>
        </div><div class="knoepfe"><button>Richtpreis speichern</button></div></form>`
        : v.preis_von != null ? `<div class="preis">CHF ${franken(v.preis_von)} bis ${franken(v.preis_bis)}</div><p>${esc(v.preis_annahmen)}</p><p class="klein">Gültig bis ${datum(v.preis_gueltig_bis)}</p>`
        : '<p class="klein">Noch kein Richtpreis. Er wird im Status «In Prüfung» erfasst.</p>'}</div>
      <div class="karte"><h2>Nachfassen</h2>${v.nachfassen.map((n) => `<div class="eintrag"><div class="was">${esc(n.text)}<br><span class="klein">${datum(n.faellig)}${n.notiz ? ' · ' + esc(n.notiz) : ''}</span></div>
          ${n.status === 'offen' ? `${n.faellig <= ich.heute ? '<span class="status faellig">fällig</span>' : ''}<button data-nf-erledigen="${n.id}">Erledigen</button><button data-nf-verschieben="${n.id}" data-datum="${n.faellig}">Verschieben</button>` : '<span class="status angenommen">erledigt</span>'}</div>`).join('') || '<p class="klein">Nichts geplant.</p>'}
        ${kann('nachfassen.verwalten') ? '<div class="knoepfe"><button id="nf-neu">Nachfassen planen</button></div>' : ''}</div>
      <div class="karte"><h2>Verlauf</h2>${v.historie.map((h) => `<div class="eintrag"><div class="was">${h.von ? esc(h.von) + ' &rarr; ' : ''}<strong>${esc(h.nach)}</strong>${h.grund ? '<br>' + esc(h.grund) : ''}<br><span class="klein">${esc(h.wer)}, ${datum(h.zeit)}</span></div></div>`).join('')}</div>
    </div><div class="spalte">
      <div class="karte"><h2>Meilensteine und Termine</h2>${v.eintraege.map((e) => `<div class="eintrag"><div class="was">${esc(e.titel)}<br><span class="klein">${e.art === 'termin' ? 'Termin' : 'Meilenstein'}, ${datum(e.datum)} · ${e.sichtbar ? 'für Kunden sichtbar' : 'nur intern'}${e.erledigt ? ' · erledigt' : ''}</span></div>
          ${kann('eintrag.erfassen') ? `<button data-eintrag="${e.id}" data-feld="erledigt" data-wert="${!e.erledigt}">${e.erledigt ? 'Wieder öffnen' : 'Erledigt'}</button>` : ''}
          ${kann('eintrag.sichtbar') ? `<button data-eintrag="${e.id}" data-feld="sichtbar" data-wert="${!e.sichtbar}">${e.sichtbar ? 'Verbergen' : 'Dem Kunden zeigen'}</button>` : ''}</div>`).join('') || '<p class="klein">Noch keine Einträge.</p>'}
        ${kann('eintrag.erfassen') ? '<div class="knoepfe"><button id="eintrag-neu">Meilenstein oder Termin erfassen</button></div>' : ''}</div>
      <div class="karte"><h2>Projektstände zur Freigabe</h2>${v.freigaben.map((f) => `<div class="eintrag"><div class="was"><strong>${esc(f.titel)}</strong><br>${esc(f.beschreibung)}<br><span class="klein">${FREIGABE[f.status]}${f.kommentar ? ': ' + esc(f.kommentar) : ''}</span></div>
          ${f.status === 'entwurf' && kann('freigabe.senden') ? `<button data-senden="${f.id}">An Kunden senden</button>` : ''}</div>`).join('') || '<p class="klein">Keine Freigaben.</p>'}
        ${kann('freigabe.entwerfen') ? '<div class="knoepfe"><button id="freigabe-neu">Freigabe vorbereiten</button></div>' : ''}</div>
      ${nachrichtenKarte(v)}
    </div></div>`;

  bindeAktionen(v);
  bindeNachricht(v);
  $('#prio')?.addEventListener('change', (e) => tue(`/vorgaenge/${v.id}/prioritaet`, 'PUT', { prioritaet: e.target.value }, 'Priorität gespeichert.'));
  const pf = $('#preis');
  if (pf) pf.onsubmit = (ev) => {
    ev.preventDefault();
    tue(`/vorgaenge/${v.id}/richtpreis`, 'PUT', { von: Number(pf.von.value), bis: Number(pf.bis.value), gueltigBis: pf.gueltigBis.value, annahmen: pf.annahmen.value }, 'Richtpreis gespeichert.');
  };
  inhalt.querySelectorAll('[data-eintrag]').forEach((b) => b.onclick = () => tue(`/eintraege/${b.dataset.eintrag}`, 'PATCH', { [b.dataset.feld]: b.dataset.wert === 'true' }));
  inhalt.querySelectorAll('[data-senden]').forEach((b) => b.onclick = () => frage({
    titel: 'Freigabe an den Kunden senden', text: 'Titel und Beschreibung werden für den Kunden sichtbar.', ok: 'Senden',
    aktion: async () => { await api(`/freigaben/${b.dataset.senden}/senden`, 'POST'); melde('Freigabe gesendet.'); await route(); },
  }));
  $('#eintrag-neu')?.addEventListener('click', () => frage({
    titel: 'Meilenstein oder Termin', text: 'Neue Einträge sind zuerst nur intern sichtbar.', ok: 'Erfassen',
    felder: [{ id: 'art', name: 'Art', optionen: [['meilenstein', 'Meilenstein'], ['termin', 'Termin']] }, { id: 'titel', name: 'Titel' }, { id: 'datum', name: 'Datum', typ: 'date', wert: ich.heute }],
    aktion: async (w) => { await api(`/vorgaenge/${v.id}/eintraege`, 'POST', w); await route(); },
  }));
  $('#freigabe-neu')?.addEventListener('click', () => frage({
    titel: 'Freigabe vorbereiten', ok: 'Als Entwurf speichern',
    felder: [{ id: 'titel', name: 'Titel' }, { id: 'beschreibung', name: 'Was soll der Kunde prüfen?', typ: 'textarea' }],
    aktion: async (w) => { await api(`/vorgaenge/${v.id}/freigaben`, 'POST', w); await route(); },
  }));
  $('#nf-neu')?.addEventListener('click', () => frage({
    titel: 'Nachfassen planen', ok: 'Planen',
    felder: [{ id: 'text', name: 'Was ist zu tun?' }, { id: 'faellig', name: 'Fällig am', typ: 'date', wert: ich.heute }],
    aktion: async (w) => { await api(`/vorgaenge/${v.id}/nachfassen`, 'POST', w); await route(); },
  }));
  inhalt.querySelectorAll('[data-nf-erledigen]').forEach((b) => b.onclick = () => frage({
    titel: 'Nachfassen erledigen', ok: 'Als erledigt speichern', felder: [{ id: 'notiz', name: 'Was kam dabei heraus?' }],
    aktion: async (w) => { await api(`/nachfassen/${b.dataset.nfErledigen}`, 'PATCH', { tun: 'erledigen', ...w }); await route(); },
  }));
  inhalt.querySelectorAll('[data-nf-verschieben]').forEach((b) => b.onclick = () => frage({
    titel: 'Nachfassen verschieben', ok: 'Verschieben', felder: [{ id: 'faellig', name: 'Neues Datum', typ: 'date', wert: b.dataset.datum }],
    aktion: async (w) => { await api(`/nachfassen/${b.dataset.nfVerschieben}`, 'PATCH', { tun: 'verschieben', ...w }); await route(); },
  }));
}

// ---------- System
const JOB = { wartet: '', laeuft: '', erledigt: 'angenommen', fehlgeschlagen: 'faellig', unklar: 'faellig', eskaliert: 'abgelehnt' };
async function seiteSystem() {
  const s = await api('/system');
  const flags = kann('flags.schalten');
  inhalt.innerHTML = `<h1>System</h1>
    ${s.stopp ? '<div class="stopp"><strong>Notfallschalter ist aktiv.</strong> Es geht nichts an Umsysteme. Aufträge warten in der Warteschlange.</div>' : ''}
    <div class="zwei"><div class="karte"><h2>Notfallschalter</h2>
      <p class="klein">Hält alle Aufträge an ERP, Zeiterfassung, Dokumente und Benachrichtigungen an. Geprüft wird vor jedem einzelnen Auftrag. Was bereits abgesendet ist, kann er nicht zurückholen.</p>
      <div class="knoepfe"><button id="stopp" ${s.stopp ? '' : 'class="primaer"'}>${s.stopp ? 'Notfallschalter lösen' : 'Alles anhalten'}</button></div></div>
    <div class="karte"><h2>Feature-Flags</h2>
      ${s.flags.map((f) => `<label class="check"><input type="checkbox" data-flag="${esc(f.name)}" ${f.an ? 'checked' : ''} ${flags ? '' : 'disabled'}> ${esc(f.text)}</label>`).join('')}
      ${flags ? '' : '<p class="klein">Flags ändert nur die Administration.</p>'}</div></div>
    <div class="karte abstand-gross"><h2>Warteschlange an Umsysteme</h2>
      ${s.jobs.length ? `<table class="liste"><thead><tr><th>Adapter</th><th>Auftrag</th><th>Status</th><th>Versuche</th><th></th></tr></thead><tbody>${s.jobs.map((j) => `<tr>
        <td>${esc(j.adapter)}<br><span class="klein">simuliert</span></td>
        <td class="gross"><code>${esc(j.schluessel)}</code><br><span class="klein">${esc(j.meldung)}</span></td>
        <td><span class="status ${JOB[j.status]}">${esc(j.status)}</span></td><td>${j.versuche}</td>
        <td>${j.status === 'eskaliert' ? `<button data-erneut="${j.id}">Erneut freigeben</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="klein">Keine Aufträge. Sie entstehen, wenn ein beauftragter Vorgang in ein Projekt überführt wird.</p>'}
      <div class="knoepfe"><button id="abarbeiten">Warteschlange abarbeiten</button></div></div>
    ${kann('sandbox.stoeren') ? `<div class="karte"><h2>Störung simulieren</h2>
      <p class="klein">Gilt für den nächsten Auftrag an diesen Adapter. Vormerken als Administration, danach als Projektleitung ein beauftragtes Projekt überführen.</p>
      <div class="raster"><label class="feld">Adapter<select id="stoer-adapter"><option value="erp">ERP</option><option value="zeiterfassung">Zeiterfassung</option><option value="dokumente">Dokumente</option><option value="benachrichtigung">Benachrichtigung</option></select></label>
      <label class="feld">Störung<select id="stoer-modus"><option value="fehler">Fehler vor dem Schreiben</option><option value="timeout">Abbruch nach dem Schreiben</option></select></label></div>
      <div class="knoepfe"><button id="stoeren">Störung vormerken</button></div>
      ${s.stoerungen.map((x) => `<p class="klein">Vorgemerkt: ${esc(x.adapter)}, ${x.modus === 'timeout' ? 'Abbruch nach dem Schreiben' : 'Fehler vor dem Schreiben'}</p>`).join('')}</div>` : ''}
    <div class="karte"><h2>Audit-Log</h2>
      <p>${s.kette.ok ? `<span class="status angenommen">Hash-Kette intakt, ${s.kette.eintraege} Einträge</span>` : `<span class="status abgelehnt">Hash-Kette gebrochen bei Eintrag ${s.kette.bruchBei}</span>`}</p>
      <table class="liste"><thead><tr><th>Zeit</th><th>Aktion</th><th>Wer</th><th>Objekt</th></tr></thead><tbody>${s.audit.map((a) => `<tr>
        <td>${new Date(a.zeit).toLocaleString('de-CH', { dateStyle: 'short', timeStyle: 'short' })}</td><td class="gross">${esc(a.aktion)}</td><td>${esc(a.akteur)}</td><td>${esc(a.objekt)}</td></tr>`).join('')}</tbody></table></div>`;
  $('#stopp').onclick = () => tue('/system/schalter/stopp', 'PUT', { an: !s.stopp }, s.stopp ? 'Notfallschalter gelöst.' : 'Notfallschalter aktiv.');
  inhalt.querySelectorAll('[data-flag]').forEach((c) => c.onchange = () => tue(`/system/schalter/${c.dataset.flag}`, 'PUT', { an: c.checked }, 'Gespeichert.'));
  $('#abarbeiten').onclick = () => tue('/system/jobs/abarbeiten', 'POST', {}, 'Warteschlange abgearbeitet.');
  inhalt.querySelectorAll('[data-erneut]').forEach((b) => b.onclick = () => tue(`/system/jobs/${b.dataset.erneut}/erneut`, 'POST', {}, 'Auftrag wieder freigegeben.'));
  $('#stoeren')?.addEventListener('click', () => tue('/system/stoerung', 'POST', { adapter: $('#stoer-adapter').value, modus: $('#stoer-modus').value }, 'Störung vorgemerkt.'));
}

// ---------- Router
async function route() {
  if (!ich) return;
  const [, seite = '', id] = location.hash.split('/');
  document.querySelectorAll('nav a').forEach((l) => l.toggleAttribute('aria-current', l.dataset.nav === seite));
  try {
    if (seite === 'v') {
      const v = await api(`/vorgaenge/${+id}`);
      ich.rolle === 'kunde' ? seiteKundenVorgang(v) : seiteInternVorgang(v);
    }
    else if (seite === 'neu') seiteNeu();
    else if (seite === 'system') await seiteSystem();
    else await seiteListe();
  } catch (e) {
    if (e.status === 401) { ich = null; return seiteRollenwahl(); }
    inhalt.innerHTML = `<div class="karte"><p class="fehler">${esc(e.message)}</p><p><a href="#/">Zur Übersicht</a></p></div>`;
  }
}
window.addEventListener('hashchange', route);
start();
