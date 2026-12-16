// Oberfläche des Kundenportals. Daten und Rechte: speicher.js und regeln.js, 3D-Darstellung: modelle.js.
import { api, ich as werBinIch, rollen, waehleRolle, zuruecksetzen } from './speicher.js?v=4';
import { modell, markenText } from './modelle.js?v=4';
import { $, $$, esc, franken, datum, datumKurz, zeitpunkt, relativ, tageBis, ic, pille, masse, melde, frage, rahmen, navigation } from '../gemeinsam/ui.js?v=4';

const PHASEN = ['Anfrage', 'Richtpreis', 'Auftrag', 'Umsetzung', 'Abschluss'];
const PHASE = { eingegangen: 0, in_pruefung: 0, rueckfrage: 0, richtpreis_entwurf: 1, richtpreis_beim_kunden: 1, beauftragt: 2, projekt: 3, abgeschlossen: 4, abgelehnt: 1, nicht_weiterverfolgt: 0 };
const FARBE = { eingegangen: 'info', rueckfrage: 'warn', richtpreis_entwurf: 'warn', richtpreis_beim_kunden: 'info', beauftragt: 'ok', projekt: 'info', abgeschlossen: 'ok', abgelehnt: 'err' };
const FREIGABE = { entwurf: ['Noch nicht gesendet', ''], beim_kunden: ['Wartet auf Kunde', 'warn'], erteilt: ['Freigegeben', 'ok'], zurueckgewiesen: ['Änderung verlangt', 'err'] };
const ROLLE = { projektleitung: ['Projektleitung', 'person'], team: ['Engineering', 'stift'], admin: ['Administration', 'steuerung'] };

const inhalt = rahmen({
  name: 'Kundenportal',
  info: 'Alle Firmen und Projekte sind erfunden. Anbindungen an andere Systeme sind nachgestellt.',
  anleitung: {
    schritte: ['Als «Kunde Muster» das Förderband öffnen, die Skizze mit der Maus drehen und den Stand freigeben.', 'Unter «Neue Anfrage» etwas einreichen.', 'Oben zu «Engineering» wechseln, die Anfrage in Prüfung nehmen und einen Richtpreis erfassen.', 'Als «Projektleitung» den Richtpreis freigeben. Erst jetzt sieht der Kunde eine Zahl.', 'Als «Kunde Muster» beauftragen und danach als «Projektleitung» das Projekt starten.', 'Unter «Technik» sehen Sie, was dabei an andere Systeme geht.'],
    hinweise: [['Kein Login:', 'Oben wählen Sie, aus wessen Sicht Sie das Portal sehen. Rechte und Anbindungen sind hier im Browser nachgestellt.'], ['Im echten Einsatz', 'prüft der Server die Rechte, und Anbindungen an ERP oder Zeiterfassung werden pro Firma gebaut.']],
  },
  zuruecksetzen: async () => { await zuruecksetzen(); melde('Beispieldaten wiederhergestellt.'); await route(); },
});
inhalt.insertAdjacentHTML('beforebegin', '<div class="haupt"><div class="sicht" id="sicht"></div></div>');
$('.haupt').append(inhalt);

let ich = werBinIch();
if (!ich) { waehleRolle('kunde-a'); ich = werBinIch(); }
const kann = (r) => ich.rechte.includes(r);
const istKunde = () => ich.rolle === 'kunde';

function zeichneSicht() {
  $('#sicht').innerHTML = `<span>Sie sehen das Portal als</span><div class="wahl" role="group" aria-label="Ansicht wechseln">${rollen().map((p) => `<button data-wer="${p.id}" aria-pressed="${p.id === ich.id}">${ic(ROLLE[p.id]?.[1] ?? 'person')}${p.firma ? `Kunde ${esc(p.firma.split(' ')[0])}` : ROLLE[p.id][0]}</button>`).join('')}</div>`;
  $$('[data-wer]').forEach((b) => b.onclick = async () => {
    waehleRolle(b.dataset.wer); ich = werBinIch(); zeichneSicht();
    melde(istKunde() ? 'Kunden sehen nur ihre eigenen Projekte und nur Freigegebenes.' : `Ansicht: ${ich.rollenName}.`);
    // Im selben Projekt bleiben, sofern diese Person es sehen darf.
    if (location.hash.startsWith('#/v/')) { try { await api(`/vorgaenge/${+location.hash.split('/')[2]}`); return route(); } catch { /* gehört einem anderen Kunden */ } }
    if (location.hash === '#/' || !location.hash) route(); else location.hash = '#/';
  });
  $('#sicht [aria-pressed="true"]').scrollIntoView({ block: 'nearest', inline: 'center' });
}
function nav(aktiv) {
  navigation(istKunde() ? [['', 'Meine Projekte', 'board'], ['neu', 'Neue Anfrage', 'plus']] : [['', 'Projekte', 'board'], ...(kann('system.ansehen') ? [['system', 'Technik', 'steuerung']] : [])], aktiv);
}
async function tue(pfad, methode, body, text) {
  try { await api(pfad, methode, body); if (text) melde(text); await route(); } catch (e) { melde(e.message); }
}
const phasenbalken = (s) => `<div class="phasen-klein" role="img" aria-label="Phase ${PHASE[s] + 1} von 5: ${PHASEN[PHASE[s]]}">${PHASEN.map((_, i) => `<i class="${i < PHASE[s] || s === 'abgeschlossen' ? 'war' : i === PHASE[s] ? 'jetzt' : ''}"></i>`).join('')}</div>`;

// ---------- Übersicht
async function seiteListe() {
  nav('');
  const l = await api('/vorgaenge');
  if (istKunde()) return listeKunde(l);
  const zahl = (f) => l.filter(f).length;
  const kz = [['Zu prüfen', zahl((v) => ['eingegangen', 'in_pruefung'].includes(v.status)), 'neue und laufende Anfragen'], ['Richtpreis freigeben', zahl((v) => v.status === 'richtpreis_entwurf'), 'wartet auf die Projektleitung'],
    ['Bereit zum Start', zahl((v) => v.status === 'beauftragt'), 'vom Kunden beauftragt'], ['Nachfassen fällig', zahl((v) => v.faellig), 'heute oder überfällig']];
  const bahnen = [['Anfragen', ['eingegangen', 'in_pruefung', 'rueckfrage']], ['Richtpreis', ['richtpreis_entwurf', 'richtpreis_beim_kunden']], ['Auftrag', ['beauftragt']], ['Umsetzung', ['projekt']], ['Abgeschlossen', ['abgeschlossen', 'abgelehnt', 'nicht_weiterverfolgt']]];
  inhalt.innerHTML = `<div class="kopf"><div><h1>Projekte</h1><p class="unter">${ich.rolle === 'admin' ? 'Die Administration sieht alles, entscheidet aber nicht über Projekte.' : 'Von der Anfrage bis zum Abschluss, alle Kunden auf einen Blick.'}</p></div></div>
    <div class="kennzahlen">${kz.map(([n, z, t]) => `<div class="karte kz"><span>${n}</span><b class="zahl ${z ? '' : 'null'}">${z}</b><small>${t}</small></div>`).join('')}</div>
    <div class="board">${bahnen.map(([n, st]) => { const b = l.filter((v) => st.includes(v.status)); return `<section class="bahn" aria-label="${n}"><header>${n}<span>${b.length}</span></header>${b.map((v) => `<a class="ticket mitbild" href="#/v/${v.id}">
      <div class="bild">${modell(v.bild)}${v.prioritaet === 'hoch' ? '<span class="eilig">Eilig</span>' : ''}</div><span class="klein">${esc(v.kunde)}</span><b>${esc(v.titel)}</b>${pille(v.statusText, FARBE[v.status])}
      ${v.faellig ? `<span class="zeile hin">${ic('telefon')}Nachfassen fällig</span>` : ''}${v.vonKunde ? `<span class="zeile hin">${ic('nachricht')}Antwort vom Kunden</span>` : ''}${v.freigabeOffen ? `<span class="zeile">${ic('uhr')}Freigabe beim Kunden</span>` : ''}</a>`).join('') || '<p class="klein leerbahn">Nichts</p>'}</section>`; }).join('')}</div>`;
}
function listeKunde(l) {
  const firma = rollen().find((r) => r.id === ich.id).firma;
  // Laufendes zuerst, Abgeschlossenes zuletzt.
  l.sort((a, b) => (a.status === 'abgeschlossen') - (b.status === 'abgeschlossen') || PHASE[b.status] - PHASE[a.status]);
  const tun = l.filter((v) => v.wartet), [erstes, ...weitere] = tun;
  inhalt.innerHTML = `<div class="kopf"><div><h1>Guten Tag, ${esc(ich.name)}</h1><p class="unter">${esc(firma)}. ${tun.length ? `${tun.length === 1 ? 'Ein Projekt wartet' : `${tun.length} Projekte warten`} auf Ihre Antwort.` : 'Im Moment wartet nichts auf Sie.'}</p></div><a class="knopf primaer" href="#/neu">${ic('plus')}Neue Anfrage</a></div>
    ${erstes ? `<a class="gross-karte" href="#/v/${erstes.id}"><div class="text"><span class="pille warn">Wartet auf Sie</span><h2>${esc(erstes.titel)}</h2><p>${esc(erstes.beschreibung)}</p><span class="knopf hell">${esc(erstes.wartet)}${ic('pfeil')}</span></div><div class="bild">${modell(erstes.bild)}</div></a>` : ''}
    ${weitere.length ? `<div class="auch">${weitere.map((v) => `<a href="#/v/${v.id}" class="karte"><span class="punkt">${ic('uhr')}</span><span><b>${esc(v.wartet)}</b><span class="klein">${esc(v.titel)}</span></span>${ic('weiter')}</a>`).join('')}</div>` : ''}
    <h2 class="titel-2">Alle Projekte</h2>
    <div class="projekte">${l.map((v) => `<a class="karte projekt" href="#/v/${v.id}"><div class="bild">${modell(v.bild)}</div><div class="text"><span class="klein zahl">${esc(v.nr)}</span><h3>${esc(v.titel)}</h3>${phasenbalken(v.status)}
      <div class="reihe zwischen">${pille(v.statusText, FARBE[v.status])}<span class="klein">${v.naechster ? `${esc(v.naechster.titel)}, ${datumKurz(v.naechster.datum)}` : `erfasst ${datumKurz(v.erstellt)}`}</span></div></div></a>`).join('')}</div>`;
}

async function seiteNeu() {
  nav('neu');
  if (!kann('anfrage.erfassen')) throw new Error('Anfragen erfassen nur Kunden.');
  inhalt.innerHTML = `<div class="kopf"><div><h1>Neue Anfrage</h1><p class="unter">Ein paar Sätze genügen. Sie erhalten danach hier einen Richtpreis und können in Ruhe entscheiden.</p></div></div>
    <div class="spalten"><form class="karte stapel" id="f"><label class="feld">Worum geht es?<input name="titel" maxlength="200" required placeholder="zum Beispiel: Schutzhaube für Anlage 4"></label>
      <label class="feld">Beschreibung<textarea name="beschreibung" rows="7" required placeholder="Aufgabe, Umfang, Wunschtermin"></textarea></label><div class="reihe"><button class="knopf primaer">${ic('senden')}Anfrage senden</button></div></form>
      <section class="karte"><header><h2>So geht es weiter</h2></header><ol class="schritte">${[['Prüfung', 'Wir sehen uns die Aufgabe an und fragen nach, falls etwas fehlt.'], ['Richtpreis', 'Sie sehen einen Preisbereich mit allen Annahmen.'], ['Ihr Entscheid', 'Sie beauftragen oder lehnen ab, mit einem Klick.'], ['Umsetzung', 'Termine, Stände und Nachrichten bleiben an einem Ort.']].map(([t, x], i) => `<li><span>${i + 1}</span><div><b>${t}</b><p class="klein">${x}</p></div></li>`).join('')}</ol></section></div>`;
  $('#f').onsubmit = async (ev) => {
    ev.preventDefault();
    try { const v = await api('/vorgaenge', 'POST', Object.fromEntries(new FormData(ev.target))); melde(`Danke. Ihre Anfrage ${v.nr} ist eingegangen.`); location.hash = `#/v/${v.id}`; } catch (e) { melde(e.message); }
  };
}

// ---------- Projekt: gemeinsame Teile
let drehung = -32;
function kartModell(v) {
  const marken = v.bild === 'foerderband' || v.bild === 'schutzgitter' || v.bild === 'kran' ? markenText(v.bild) : [];
  return `<div class="buehne" id="buehne" tabindex="0" role="img" aria-label="3D-Skizze ${esc(v.titel)}. Mit den Pfeiltasten drehen.">${modell(v.bild, { drehung, fest: true, marken: true })}<span class="griff">${ic('drehen')}Ziehen zum Drehen</span></div>
    ${marken.length ? `<ol class="marken">${marken.map((t, i) => `<li><span>${i + 1}</span>${esc(t)}</li>`).join('')}</ol>` : ''}`;
}
function bindeModell(v) {
  const b = $('#buehne');
  if (!b) return;
  const zeichne = () => { b.querySelector('svg').outerHTML = modell(v.bild, { drehung, fest: true, marken: true }); };
  let von = null;
  b.onpointerdown = (e) => { von = [e.clientX, drehung]; b.setPointerCapture(e.pointerId); b.classList.add('dreht'); };
  b.onpointermove = (e) => { if (von) { drehung = von[1] - (e.clientX - von[0]) * .5; requestAnimationFrame(zeichne); } };
  b.onpointerup = b.onpointercancel = () => { von = null; b.classList.remove('dreht'); };
  b.onkeydown = (e) => { const n = { ArrowLeft: 8, ArrowRight: -8 }[e.key]; if (n) { e.preventDefault(); drehung += n; zeichne(); } };
}
const phasenKarte = (v) => `<ol class="phasen">${PHASEN.map((p, i) => { const jetzt = i === PHASE[v.status], war = i < PHASE[v.status] || v.status === 'abgeschlossen'; return `<li class="${war ? 'war' : jetzt ? 'jetzt' : ''}" ${jetzt ? 'aria-current="step"' : ''}><span>${war ? ic('haken') : i + 1}</span><b>${p}</b></li>`; }).join('')}</ol>`;
const preisKarte = (von, bis, gueltig, annahmen, heute) => `<p class="preis zahl">CHF ${franken(von)} <span>bis</span> ${franken(bis)}</p><p class="klein">Unverbindlicher Richtpreis, exkl. MWST. Gültig bis ${datum(gueltig)}${gueltig >= heute ? ` (${relativ(heute, gueltig)})` : ', abgelaufen'}.</p><div class="annahmen"><b>Annahmen</b><p>${esc(annahmen)}</p></div>`;
const knoepfe = (v) => v.aktionen.map((a, i) => `<button class="knopf ${i ? '' : a.nach === 'beauftragt' ? 'gruen' : 'primaer'}" data-wechsel="${esc(a.nach)}">${esc(a.knopf)}</button>`).join('');
function bindeAktionen(v) {
  $$('[data-wechsel]').forEach((b) => b.onclick = () => {
    const a = v.aktionen.find((x) => x.nach === b.dataset.wechsel);
    frage({
      titel: a.nach === 'beauftragt' ? 'Auftrag erteilen?' : a.knopf, ok: a.nach === 'beauftragt' ? 'Ja, beauftragen' : a.knopf, art: a.nach === 'beauftragt' ? 'gruen' : 'primaer',
      text: { beauftragt: 'Sie beauftragen auf Basis des Richtpreises und der genannten Annahmen.', projekt: 'Aus dem Auftrag wird ein Projekt. ERP, Zeiterfassung, Projektablage und Kunde werden automatisch informiert (in der Demo nachgestellt).', richtpreis_beim_kunden: 'Der Kunde sieht danach den Preisbereich und die Annahmen.' }[a.nach] ?? '',
      felder: a.grund ? [{ id: 'grund', name: a.grund, typ: 'textarea' }] : [],
      aktion: async (w) => { await api(`/vorgaenge/${v.id}/status`, 'POST', { von: v.status, nach: a.nach, grund: w.grund }); melde(a.nach === 'beauftragt' ? 'Vielen Dank für den Auftrag.' : 'Gespeichert.'); await route(); },
    });
  });
}
function termine(v, intern) {
  if (!v.eintraege.length) return `<div class="leer">${ic('kalender')}Noch keine Termine.</div>`;
  const naechster = v.eintraege.findIndex((e) => !e.erledigt);
  return `<ol class="zeitachse">${v.eintraege.map((e, i) => `<li class="${e.erledigt ? 'fertig' : i === naechster ? 'naechster' : ''}"><span class="knoten">${e.erledigt ? ic('haken') : ''}</span><div class="was"><b>${esc(e.titel)}</b><span class="klein">${datum(e.datum)}${e.erledigt ? '' : `, ${relativ(ich.heute, e.datum)}`}${e.art === 'termin' ? ' · Termin' : ''}</span></div>
    ${intern ? `${kann('eintrag.sichtbar') ? `<button class="sichtbar ${e.sichtbar ? 'an' : ''}" data-eintrag="${e.id}" data-feld="sichtbar" data-wert="${!e.sichtbar}" title="Umschalten">${ic(e.sichtbar ? 'auge' : 'schloss')}${e.sichtbar ? 'Kunde sieht es' : 'nur intern'}</button>` : `<span class="sichtbar ${e.sichtbar ? 'an' : ''}">${ic(e.sichtbar ? 'auge' : 'schloss')}${e.sichtbar ? 'Kunde sieht es' : 'nur intern'}</span>`}
      ${kann('eintrag.erfassen') ? `<button class="symbol" data-eintrag="${e.id}" data-feld="erledigt" data-wert="${!e.erledigt}" aria-label="${e.erledigt ? 'Wieder öffnen' : 'Als erledigt markieren'}: ${esc(e.titel)}" title="${e.erledigt ? 'Wieder öffnen' : 'Erledigt'}">${ic(e.erledigt ? 'neu' : 'haken')}</button>` : ''}` : ''}</li>`).join('')}</ol>`;
}
function nachrichten(v) {
  return `<section class="karte chat"><header><h2>Nachrichten</h2></header><div class="verlauf-n" id="chat">${v.nachrichten.map((n) => { const eigen = istKunde() === n.kunde; return `<div class="blase ${eigen ? 'eigen' : ''} ${n.intern ? 'intern' : ''}"><span class="von">${esc(n.autor)}${n.intern ? ` · ${ic('schloss')}nur intern` : ''}</span><p>${esc(n.text)}</p><time>${zeitpunkt(n.zeit)}</time></div>`; }).join('') || `<div class="leer">${ic('nachricht')}Noch keine Nachrichten.</div>`}</div>
    ${kann('nachricht.schreiben') ? `<form id="nachricht"><label class="vh" for="n-text">Nachricht</label><textarea id="n-text" name="text" required rows="2" placeholder="${istKunde() ? 'Nachricht an die Projektleitung' : 'Nachricht schreiben'}"></textarea>
      <div class="reihe zwischen">${istKunde() ? '<span></span>' : '<div class="wahl"><button type="button" data-an="intern" aria-pressed="true">Nur intern</button><button type="button" data-an="kunde" aria-pressed="false">An den Kunden</button></div>'}<button class="knopf primaer eng">${ic('senden')}Senden</button></div></form>` : ''}</section>`;
}
function bindeNachrichten(v) {
  const c = $('#chat'); c.scrollTop = c.scrollHeight;
  const f = $('#nachricht');
  if (!f) return;
  let intern = !istKunde();
  $$('[data-an]', f).forEach((b) => b.onclick = () => { intern = b.dataset.an === 'intern'; $$('[data-an]', f).forEach((x) => x.setAttribute('aria-pressed', x === b)); f.classList.toggle('an-kunde', !intern); });
  f.onsubmit = (ev) => { ev.preventDefault(); tue(`/vorgaenge/${v.id}/nachrichten`, 'POST', { text: f.text.value, intern }, intern ? 'Intern gespeichert.' : 'Nachricht gesendet.'); };
}
const kopf = (v, unter) => `<div class="kopf"><div><a class="pfad" href="#/">${ic('zurueck')}${istKunde() ? 'Meine Projekte' : 'Alle Projekte'}</a><h1>${esc(v.titel)}</h1><p class="unter">${esc(v.nr)} · ${unter}</p></div>${pille(v.statusText, FARBE[v.status])}</div>${phasenKarte(v)}`;

// ---------- Projekt aus Sicht des Kunden
function projektKunde(v) {
  const p = v.richtpreis, offen = v.freigaben.find((f) => f.status === 'beim_kunden'), entschieden = v.freigaben.filter((f) => f !== offen);
  inhalt.innerHTML = `${kopf(v, `erfasst am ${datum(v.erstellt)}`)}<div class="spalten"><div class="stapel">
      ${v.hinweis ? `<section class="karte betont"><span class="pille warn">Rückfrage an Sie</span><p class="gross">${esc(v.hinweis)}</p><button class="knopf primaer" id="antworten">${ic('nachricht')}Antworten</button></section>` : ''}
      ${p && v.aktionen.length ? `<section class="karte betont"><span class="pille warn">Ihr Entscheid</span>${preisKarte(p.von, p.bis, p.gueltigBis, p.annahmen, ich.heute)}<div class="reihe">${knoepfe(v)}</div></section>` : ''}
      <section class="karte ${offen ? 'betont' : ''}">${offen ? `<span class="pille warn">Bitte prüfen</span><h2 class="gross-titel">${esc(offen.titel)}</h2><p class="absatz">${esc(offen.beschreibung)}</p>` : '<header><h2>3D-Skizze</h2></header>'}${kartModell(v)}
        ${offen ? `<div class="reihe"><button class="knopf gruen" data-erteilen="${offen.id}">${ic('haken')}Stand freigeben</button><button class="knopf" data-zurueck="${offen.id}">Änderung verlangen</button></div>` : ''}</section>
      ${entschieden.length ? `<section class="karte"><header><h2>Ihre Freigaben</h2></header><ul class="posten">${entschieden.map((f) => `<li><div class="was"><b>${esc(f.titel)}</b><span class="klein">${datum(f.entschieden_am)}${f.kommentar ? `: «${esc(f.kommentar)}»` : ''}</span></div>${pille(...FREIGABE[f.status])}</li>`).join('')}</ul></section>` : ''}
      <section class="karte"><header><h2>Ihr Auftrag an uns</h2></header><p class="absatz">${esc(v.beschreibung)}</p>${p && !v.aktionen.length ? `<div class="trenner">${preisKarte(p.von, p.bis, p.gueltigBis, p.annahmen, '0')}</div>` : ''}</section>
    </div><div class="stapel"><section class="karte"><header><h2>Termine</h2></header>${termine(v, false)}</section>${nachrichten(v)}</div></div>`;
  $('#antworten')?.addEventListener('click', () => $('#n-text').focus());
  bindeAktionen(v); bindeNachrichten(v); bindeModell(v);
  const entscheid = (id, erteilt, kommentar) => async (w) => { await api(`/freigaben/${id}/entscheid`, 'POST', { erteilt, ...w }); melde(kommentar); await route(); };
  $$('[data-erteilen]').forEach((b) => b.onclick = () => frage({ titel: 'Stand freigeben?', text: 'Ihre Freigabe wird mit Name und Datum festgehalten. Danach geht es mit den Zeichnungen weiter.', ok: 'Freigeben', art: 'gruen', felder: [{ id: 'kommentar', name: 'Kommentar (freiwillig)', typ: 'textarea' }], aktion: entscheid(b.dataset.erteilen, true, 'Danke, der Stand ist freigegeben.') }));
  $$('[data-zurueck]').forEach((b) => b.onclick = () => frage({ titel: 'Was soll geändert werden?', ok: 'Senden', felder: [{ id: 'kommentar', name: 'Ihre Änderungswünsche', typ: 'textarea', platz: 'zum Beispiel: Abstützung 3 weiter nach links, sonst ist der Schaltschrank verstellt' }], aktion: entscheid(b.dataset.zurueck, false, 'Danke, wir überarbeiten den Stand.') }));
}

// ---------- Projekt aus Sicht des Teams
function projektIntern(v) {
  const preisOffen = kann('richtpreis.bearbeiten') && (v.status === 'in_pruefung' || (v.status === 'richtpreis_entwurf' && ich.rolle === 'projektleitung'));
  const schrittText = { eingegangen: 'Neue Anfrage. Wer nimmt sie in die Hand?', in_pruefung: 'Richtpreis erfassen und der Projektleitung vorlegen, oder beim Kunden nachfragen.', rueckfrage: 'Der Kunde ist am Zug. Seine Antwort erscheint bei den Nachrichten.', richtpreis_entwurf: 'Die Projektleitung prüft den Richtpreis, bevor ihn der Kunde sieht.', richtpreis_beim_kunden: 'Der Kunde entscheidet über den Richtpreis.', beauftragt: 'Der Kunde hat beauftragt. Das Projekt kann starten.', projekt: 'Das Projekt läuft.', abgeschlossen: 'Das Projekt ist abgeschlossen.', abgelehnt: 'Der Kunde hat abgelehnt.', nicht_weiterverfolgt: 'Wird nicht weiterverfolgt.' }[v.status];
  inhalt.innerHTML = `${kopf(v, `${esc(v.kunde.name)}, ${esc(v.kunde.ort)}`)}
    <section class="karte naechstes"><div><h2>Nächster Schritt</h2><p>${schrittText}</p></div><div class="reihe">${knoepfe(v)}</div></section>
    <div class="spalten"><div class="stapel">
      <section class="karte"><header><h2>Anfrage</h2>${kann('vorgang.priorisieren') ? `<label class="prio"><span>Priorität</span><select id="prio">${['hoch', 'normal', 'tief'].map((p) => `<option ${p === v.prioritaet ? 'selected' : ''}>${p}</option>`).join('')}</select></label>` : ''}</header><p class="absatz">${esc(v.beschreibung)}</p>${kartModell(v)}</section>
      <section class="karte"><header><h2>Richtpreis</h2>${v.preis_von != null ? pille(['richtpreis_beim_kunden', 'beauftragt', 'projekt', 'abgeschlossen', 'abgelehnt'].includes(v.status) ? 'Kunde sieht ihn' : 'Nur intern', '') : ''}</header>${preisOffen ? `<form id="preis" class="stapel"><div class="raster">
          <label class="feld">Von<span class="mass"><input name="von" type="number" min="1" step="1" value="${v.preis_von ?? ''}" required><span>CHF</span></span></label><label class="feld">Bis<span class="mass"><input name="bis" type="number" min="1" step="1" value="${v.preis_bis ?? ''}" required><span>CHF</span></span></label>
          <label class="feld">Gültig bis<input name="gueltigBis" type="date" value="${esc(v.preis_gueltig_bis ?? '')}" required></label><label class="feld breit">Annahmen<textarea name="annahmen" required placeholder="Was ist enthalten, was nicht?">${esc(v.preis_annahmen)}</textarea><small>Der Kunde sieht sie erst nach der Freigabe durch die Projektleitung.</small></label></div><div class="reihe"><button class="knopf">Richtpreis speichern</button></div></form>`
        : v.preis_von != null ? preisKarte(v.preis_von, v.preis_bis, v.preis_gueltig_bis, v.preis_annahmen, '0') : `<div class="leer">${ic('dokument')}Wird erfasst, sobald die Anfrage in Prüfung ist.</div>`}</section>
      <section class="karte"><header><h2>Stände zur Freigabe</h2>${kann('freigabe.entwerfen') ? `<button class="knopf eng" id="freigabe-neu">${ic('plus')}Vorbereiten</button>` : ''}</header>${v.freigaben.length ? `<ul class="posten">${v.freigaben.map((f) => `<li><div class="was"><b>${esc(f.titel)}</b><span class="klein">${esc(f.kommentar ? `«${f.kommentar}»` : f.beschreibung)}</span></div>${pille(...FREIGABE[f.status])}${f.status === 'entwurf' && kann('freigabe.senden') ? `<button class="knopf eng" data-senden="${f.id}">An Kunden senden</button>` : ''}</li>`).join('')}</ul>` : `<div class="leer">${ic('haken')}Noch keine.</div>`}</section>
      <details class="karte"><summary>Verlauf</summary><ol class="historie">${v.historie.map((h) => `<li><time>${zeitpunkt(h.zeit)}</time><b>${esc(h.text)}</b> <span class="klein">${esc(h.wer)}${h.grund ? `: ${esc(h.grund)}` : ''}</span></li>`).join('')}</ol></details>
    </div><div class="stapel">
      <section class="karte"><header><h2>Termine</h2>${kann('eintrag.erfassen') ? `<button class="knopf eng" id="eintrag-neu">${ic('plus')}Termin</button>` : ''}</header>${termine(v, true)}</section>
      ${nachrichten(v)}
      <section class="karte"><header><h2>Nachfassen</h2>${kann('nachfassen.verwalten') ? `<button class="knopf eng" id="nf-neu">${ic('plus')}Planen</button>` : ''}</header>${v.nachfassen.length ? `<ul class="posten">${v.nachfassen.map((n) => `<li><div class="was"><b>${esc(n.text)}</b><span class="klein">${datum(n.faellig)}, ${relativ(ich.heute, n.faellig)}${n.notiz ? ` · ${esc(n.notiz)}` : ''}</span></div>${n.status === 'offen' ? `${tageBis(ich.heute, n.faellig) <= 0 ? pille('Fällig', 'warn') : ''}${kann('nachfassen.verwalten') ? `<button class="symbol" data-nf-erledigen="${n.id}" title="Erledigt" aria-label="Erledigt">${ic('haken')}</button><button class="symbol" data-nf-verschieben="${n.id}" data-datum="${n.faellig < ich.heute ? ich.heute : n.faellig}" title="Verschieben" aria-label="Verschieben">${ic('kalender')}</button>` : ''}` : pille('Erledigt', 'ok')}</li>`).join('')}</ul>` : `<div class="leer">${ic('telefon')}Nichts geplant.</div>`}</section>
    </div></div>`;
  bindeAktionen(v); bindeNachrichten(v); bindeModell(v);
  const an = (id, f) => $(id)?.addEventListener('click', f);
  $('#prio')?.addEventListener('change', (e) => tue(`/vorgaenge/${v.id}/prioritaet`, 'PUT', { prioritaet: e.target.value }, 'Priorität gespeichert.'));
  const pf = $('#preis');
  if (pf) pf.onsubmit = (ev) => { ev.preventDefault(); tue(`/vorgaenge/${v.id}/richtpreis`, 'PUT', { von: Number(pf.von.value), bis: Number(pf.bis.value), gueltigBis: pf.gueltigBis.value, annahmen: pf.annahmen.value }, 'Richtpreis gespeichert.'); };
  $$('[data-eintrag]').forEach((b) => b.onclick = () => tue(`/eintraege/${b.dataset.eintrag}`, 'PATCH', { [b.dataset.feld]: b.dataset.wert === 'true' }, b.dataset.feld === 'sichtbar' ? (b.dataset.wert === 'true' ? 'Der Kunde sieht den Termin jetzt.' : 'Der Termin ist jetzt nur intern sichtbar.') : ''));
  $$('[data-senden]').forEach((b) => b.onclick = () => frage({ titel: 'Stand dem Kunden zeigen?', text: 'Der Kunde kann ihn danach freigeben oder Änderungen verlangen.', ok: 'Senden', aktion: async () => { await api(`/freigaben/${b.dataset.senden}/senden`, 'POST'); melde('Beim Kunden zur Freigabe.'); await route(); } }));
  an('#eintrag-neu', () => frage({ titel: 'Neuer Termin', text: 'Zuerst nur intern sichtbar.', ok: 'Erfassen', felder: [{ id: 'titel', name: 'Bezeichnung' }, { id: 'datum', name: 'Datum', typ: 'date', wert: ich.heute }, { id: 'art', name: 'Art', optionen: [['meilenstein', 'Meilenstein'], ['termin', 'Besprechung oder Termin']] }], aktion: async (w) => { await api(`/vorgaenge/${v.id}/eintraege`, 'POST', w); await route(); } }));
  an('#freigabe-neu', () => frage({ titel: 'Freigabe vorbereiten', ok: 'Vorbereiten', felder: [{ id: 'titel', name: 'Was soll freigegeben werden?' }, { id: 'beschreibung', name: 'Worauf soll der Kunde achten?', typ: 'textarea' }], aktion: async (w) => { await api(`/vorgaenge/${v.id}/freigaben`, 'POST', w); await route(); } }));
  an('#nf-neu', () => frage({ titel: 'Nachfassen planen', ok: 'Planen', felder: [{ id: 'text', name: 'Was ist zu tun?' }, { id: 'faellig', name: 'Wann?', typ: 'date', wert: ich.heute }], aktion: async (w) => { await api(`/vorgaenge/${v.id}/nachfassen`, 'POST', w); await route(); } }));
  $$('[data-nf-erledigen]').forEach((b) => b.onclick = () => frage({ titel: 'Wie ist es gelaufen?', ok: 'Als erledigt speichern', felder: [{ id: 'notiz', name: 'Ergebnis' }], aktion: async (w) => { await api(`/nachfassen/${b.dataset.nfErledigen}`, 'PATCH', { tun: 'erledigen', ...w }); await route(); } }));
  $$('[data-nf-verschieben]').forEach((b) => b.onclick = () => frage({ titel: 'Verschieben', ok: 'Verschieben', felder: [{ id: 'faellig', name: 'Neues Datum', typ: 'date', wert: b.dataset.datum }], aktion: async (w) => { await api(`/nachfassen/${b.dataset.nfVerschieben}`, 'PATCH', { tun: 'verschieben', ...w }); await route(); } }));
}

// ---------- Technik
const JOB = { wartet: ['Wartet', ''], erledigt: ['Erledigt', 'ok'], fehlgeschlagen: ['Neuer Versuch folgt', 'warn'], unklar: ['Wird nachgeprüft', 'warn'], eskaliert: ['Braucht Hilfe', 'err'] };
const SYSTEM = { erp: ['ERP', 'Auftrag anlegen', 'kopie'], zeiterfassung: ['Zeiterfassung', 'Projekt anlegen', 'uhr'], dokumente: ['Projektablage', 'Ordner anlegen', 'dokument'], benachrichtigung: ['E-Mail', 'Kunde informieren', 'mail'] };
const klartext = (a) => (a[0].toUpperCase() + a.slice(1)).replaceAll('.', ': ').replaceAll('_', ' ').replace('zurueck', 'zurück').replace('geaendert', 'geändert').replace('eroeffnet', 'eröffnet').replace('gewaehlt', 'gewählt');
async function seiteSystem() {
  nav('system');
  const s = await api('/system'), darf = kann('flags.schalten');
  const flag = (f) => `<label class="schalter"><span>${esc(f.text)}</span><input type="checkbox" role="switch" data-flag="${esc(f.name)}" ${f.an ? 'checked' : ''} ${darf ? '' : 'disabled'}></label>`;
  inhalt.innerHTML = `<div class="kopf"><div><h1>Technik</h1><p class="unter">Startet ein Projekt, informiert das Portal die anderen Systeme. Hier sehen Sie, ob alles angekommen ist, und können jederzeit anhalten.</p></div>
      <button class="knopf ${s.stopp ? 'gruen' : 'rot'}" id="stopp">${ic(s.stopp ? 'haken' : 'stopp')}${s.stopp ? 'Wieder freigeben' : 'Alles anhalten'}</button></div>
    ${s.stopp ? `<div class="hinweis err stopp">${ic('stopp')}<div><b>Angehalten.</b> Es geht nichts an andere Systeme. Aufträge warten, bis Sie wieder freigeben.</div></div>` : ''}
    <div class="systeme">${Object.entries(SYSTEM).map(([k, [n, t, i]]) => { const an = s.flags.find((f) => f.name === `adapter_${k}`).an, j = s.jobs.find((x) => x.adapter === k); return `<section class="karte system">${ic(i)}<div><b>${n}</b><span class="klein">${t}</span></div>${s.stopp ? pille('Angehalten', 'err') : !an ? pille('Aus', '') : j ? pille(...JOB[j.status]) : pille('Bereit', 'ok')}</section>`; }).join('')}</div>
    <div class="spalten"><div class="stapel">
      <section class="karte"><header><h2>Aufträge an andere Systeme</h2><button class="knopf eng" id="abarbeiten">${ic('neu')}Jetzt verarbeiten</button></header>${s.jobs.length ? `<ul class="posten">${s.jobs.map((j) => `<li><div class="was"><b>${SYSTEM[j.adapter][0]}: ${SYSTEM[j.adapter][1]}</b><span class="klein">${esc(j.schluessel.split('.')[0])} · ${esc(j.status === 'erledigt' ? 'ist angekommen' : j.meldung || 'wartet auf Verarbeitung')}${j.versuche > 1 ? ` · ${j.versuche} Versuche` : ''}</span></div>${pille(...JOB[j.status])}${j.status === 'eskaliert' ? `<button class="knopf eng" data-erneut="${j.id}">Nochmals versuchen</button>` : ''}</li>`).join('')}</ul>` : `<div class="leer">${ic('senden')}Noch keine. Starten Sie als Projektleitung das beauftragte Projekt «Treppenturm Aussen».</div>`}</section>
      <section class="karte"><header><h2>Protokoll</h2>${s.kette.ok ? pille(`Unverändert, ${s.kette.eintraege} Einträge`, 'ok') : pille(`Verändert ab Eintrag ${s.kette.bruchBei}`, 'err')}</header><p class="klein absatz">Jeder Eintrag ist mit dem vorherigen verkettet. Eine nachträgliche Änderung fällt sofort auf.</p><ol class="historie">${s.audit.slice(0, 12).map((a) => `<li><time>${zeitpunkt(a.zeit)}</time><b>${esc(klartext(a.aktion))}</b> <span class="klein">${esc(a.objekt)}, ${esc(a.akteur)}</span></li>`).join('')}</ol></section></div>
    <div class="stapel"><section class="karte"><header><h2>Funktionen</h2></header>${s.flags.map(flag).join('')}${darf ? '' : '<p class="klein absatz">Umschalten darf nur die Administration.</p>'}</section>
      ${kann('sandbox.stoeren') ? `<section class="karte"><header><h2>Störung nachstellen</h2></header><p class="klein absatz">So sehen Sie, wie sich das Portal bei einem Ausfall verhält. Gilt für den nächsten Auftrag.</p><div class="stapel eng-stapel"><label class="feld">System<select id="stoer-adapter">${Object.entries(SYSTEM).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('')}</select></label><label class="feld">Was passiert?<select id="stoer-modus"><option value="fehler">System ist nicht erreichbar</option><option value="timeout">Verbindung bricht mitten drin ab</option></select></label><button class="knopf" id="stoeren">Vormerken</button></div>${s.stoerungen.map((x) => `<p class="klein absatz">Vorgemerkt: ${SYSTEM[x.adapter][0]}</p>`).join('')}</section>` : ''}</div></div>`;
  $('#stopp').onclick = () => tue('/system/schalter/stopp', 'PUT', { an: !s.stopp }, s.stopp ? 'Wieder freigegeben.' : 'Angehalten.');
  $$('[data-flag]').forEach((c) => c.onchange = () => tue(`/system/schalter/${c.dataset.flag}`, 'PUT', { an: c.checked }, 'Gespeichert.'));
  $('#abarbeiten').onclick = () => tue('/system/jobs/abarbeiten', 'POST', {}, 'Verarbeitet.');
  $$('[data-erneut]').forEach((b) => b.onclick = () => tue(`/system/jobs/${b.dataset.erneut}/erneut`, 'POST', {}, 'Der Auftrag wartet wieder auf Verarbeitung.'));
  $('#stoeren')?.addEventListener('click', () => tue('/system/stoerung', 'POST', { adapter: $('#stoer-adapter').value, modus: $('#stoer-modus').value }, 'Vorgemerkt. Starten Sie jetzt als Projektleitung ein beauftragtes Projekt.'));
}

// ---------- Adressen
let letzte = null;
async function route() {
  const [, seite = '', id] = location.hash.split('/'), neu = letzte !== location.hash;
  if (neu) drehung = -32;
  letzte = location.hash;
  try {
    if (seite === 'v') { nav(''); const v = await api(`/vorgaenge/${+id}`); istKunde() ? projektKunde(v) : projektIntern(v); }
    else if (seite === 'neu') await seiteNeu();
    else if (seite === 'system') await seiteSystem();
    else await seiteListe();
  } catch (e) { inhalt.innerHTML = `<div class="karte leer">${ic('warn')}${esc(e.message)}<a class="knopf" href="#/">Zur Übersicht</a></div>`; }
  masse(inhalt);
  if (neu) scrollTo(0, 0);
}
addEventListener('hashchange', route);
zeichneSicht();
route();
