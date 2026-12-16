// Reiter «Projekte» im Kundenportal (portal.html). Server und Rechte: src/projekte.js.
// Was hier angezeigt wird, hat der Server fuer diese Person schon gefiltert. Knoepfe auszublenden ist nur
// Komfort, entschieden wird auf dem Server.
(function(){
  var P = { me: null, rolle: null, liste: [], mitarbeiter: [], projekt: null, filter: 'aktiv', hilfe: null };
  var box;
  var esc, api, fmtDate;

  // Link aus einer Mail (?projekt=...) oder gemerkte Adresse (#projekte/...)
  var startId = new URLSearchParams(location.search).get('projekt') || ((location.hash.match(/^#projekte\/([\w-]+)/) || [])[1] || '');

  var PHASEN = [['anfrage', 'Anfrage'], ['richtpreis', 'Richtpreis'], ['beauftragt', 'Beauftragt'], ['laufend', 'Umsetzung'], ['abgeschlossen', 'Abgeschlossen']];

  function $(id){ return document.getElementById(id); }
  function tag(iso){ // reines Datum JJJJ-MM-TT, ohne Zeitzonen-Verschiebung
    var t = String(iso || '').split('-');
    return t.length === 3 ? t[2] + '.' + t[1] + '.' + t[0] : '';
  }
  function heute(){ var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function chf(n){ return n == null ? '–' : 'CHF ' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "'"); }
  function pill(s, t){ return '<span class="pj-pill pj-' + esc(s) + '">' + esc(t) + '</span>'; }
  function senden(weg, daten){
    return api('/api/projekte' + weg, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(daten) });
  }
  function melden(text, fehler){
    var m = $('pjMeldung');
    if (!m) return;
    m.textContent = text || '';
    m.className = 'pj-meldung' + (fehler ? ' err' : '');
    m.hidden = !text;
    if (text && fehler) m.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  // Aktion ausfuehren, Knopf sperren (kein Doppelklick), Antwort anzeigen
  function tun(btn, weg, daten, ok){
    if (btn) btn.disabled = true;
    return senden(weg, daten).then(function(r){
      if (weg === '/aendern') P.geaendert = false;
      zeigeProjekt(r.projekt);
      melden(r.mail === false ? (ok ? ok + ' ' : '') + 'Die E-Mail konnte aber nicht gesendet werden, bitte direkt Bescheid geben.' : ok, r.mail === false);
      ladeListe();
      return r;
    }).catch(function(e){ melden(e.message, true); if (btn) btn.disabled = false; });
  }

  // ---------- Dialog ----------
  // felder: [{ id, label, art: text|textarea|check|email, wert, pflicht, hinweis }]
  // machen(werte) liefert ein Promise; bei einem Fehler bleibt der Dialog mit allen Eingaben offen.
  function dialog(o){
    var vorher = document.activeElement;
    var ov = document.createElement('div');
    ov.className = 'dlg-overlay';
    ov.innerHTML = '<form class="dlg pj-form" role="dialog" aria-modal="true" aria-labelledby="pjDlgT"><h2 id="pjDlgT">' + esc(o.titel) + '</h2>' +
      (o.text ? '<p class="dlg-text">' + esc(o.text) + '</p>' : '') +
      (o.felder || []).map(function(f){
        if (f.art === 'check') return '<label class="pj-check"><input type="checkbox" data-f="' + f.id + '"' + (f.wert ? ' checked' : '') + '> <span>' + esc(f.label) + '</span></label>';
        var at = ' data-f="' + f.id + '"' + (f.pflicht ? ' required' : '') + ' maxlength="' + (f.max || 150) + '"';
        return '<label class="pj-feld"><span>' + esc(f.label) + '</span>' +
          (f.art === 'textarea' ? '<textarea rows="5"' + at + '>' + esc(f.wert || '') + '</textarea>' : '<input type="' + (f.art || 'text') + '"' + at + ' value="' + esc(f.wert || '') + '">') +
          (f.hinweis ? '<small>' + esc(f.hinweis) + '</small>' : '') + '</label>';
      }).join('') +
      '<div class="dlg-err" role="alert" hidden></div><div class="dlg-btns"><button type="button" class="btn-lg ghost" data-zu>Abbrechen</button><button class="btn-lg primary">' + esc(o.knopf) + '</button></div></form>';
    document.body.appendChild(ov);
    function zu(){ ov.remove(); document.removeEventListener('keydown', taste); if (vorher && vorher.focus) vorher.focus(); }
    function taste(e){
      if (e.key === 'Escape') return zu();
      if (e.key !== 'Tab') return;
      var l = ov.querySelectorAll('input,textarea,button'), a = l[0], z = l[l.length - 1];
      if (e.shiftKey && document.activeElement === a){ e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z){ e.preventDefault(); a.focus(); }
    }
    document.addEventListener('keydown', taste);
    ov.querySelector('[data-zu]').addEventListener('click', zu);
    ov.querySelector('form').addEventListener('submit', function(e){
      e.preventDefault();
      var w = {}, knopf = ov.querySelector('.primary'), err = ov.querySelector('.dlg-err');
      ov.querySelectorAll('[data-f]').forEach(function(i){ w[i.getAttribute('data-f')] = i.type === 'checkbox' ? i.checked : i.value; });
      knopf.disabled = true; err.hidden = true;
      o.machen(w).then(zu).catch(function(x){ err.textContent = x.message; err.hidden = false; knopf.disabled = false; });
    });
    (ov.querySelector('input:not([type=checkbox]),textarea') || ov.querySelector('.primary')).focus();
  }
  function aktion(weg, daten, ok){ // fuer Dialoge: Fehler gehen an den Dialog zurueck
    return senden(weg, daten).then(function(r){
      zeigeProjekt(r.projekt);
      melden(r.mail === false ? ok + ' Die E-Mail konnte aber nicht gesendet werden, bitte direkt Bescheid geben.' : ok, r.mail === false);
      ladeListe();
    });
  }
  var MAIL = { id: 'mail', art: 'check', label: 'Kunde per E-Mail benachrichtigen', wert: true };

  // ---------- Liste ----------
  function ladeListe(){
    return api('/api/projekte').then(function(r){
      P.liste = r.projekte; P.rolle = r.rolle; P.mitarbeiter = r.mitarbeiter || [];
      var n = r.projekte.filter(function(p){ return p.zuTun; }).length;
      var b = $('badgeProjects');
      b.textContent = n; b.hidden = !n;
      if (P.hilfe.anzahl) P.hilfe.anzahl(r.projekte.filter(function(p){ return !p.fertig; }).length);
      if (!P.projekt) zeigeListe();
      return r;
    });
  }
  function zeigeListe(){
    P.projekt = null;
    P.hilfe.adresse();
    var admin = P.rolle === 'admin', kunde = P.rolle === 'kunde';
    var zeigen = P.liste.filter(function(p){ return P.filter === 'alle' || (P.filter === 'fertig') === p.fertig; });
    box.innerHTML =
      '<div class="pj-kopf"><div><h2>Projekte</h2><div class="sub">' +
        (kunde ? 'Stand, Termine, Unterlagen und Nachrichten zu Ihren Projekten.' : admin ? 'Von der Anfrage über den Richtpreis bis zum Abschluss. Kunden sehen nur ihre eigenen Projekte und nur, was Sie freigeben.' : 'Projekte mit eigener Zuteilung. Preise sieht nur die Geschäftsleitung.') + '</div></div>' +
        (P.rolle === 'team' ? '' : '<button type="button" class="btn-lg primary" id="pjNeu">' + (kunde ? 'Neue Anfrage' : 'Neues Projekt') + '</button>') + '</div>' +
      '<div class="pj-meldung" id="pjMeldung" role="status" hidden></div>' +
      '<div class="pj-filter" role="group" aria-label="Filter">' + [['aktiv', 'Aktiv'], ['fertig', 'Abgeschlossen'], ['alle', 'Alle']].map(function(f){
        return '<button type="button" data-filter="' + f[0] + '" aria-pressed="' + (P.filter === f[0]) + '">' + f[1] + '</button>'; }).join('') + '</div>' +
      (zeigen.length ? '<div class="pj-liste">' + zeigen.map(function(p){
        var hin = [];
        if (p.status === 'anfrage' && admin) hin.push('Anfrage prüfen');
        if (p.status === 'beauftragt' && admin) hin.push('Zusage da, Projekt starten');
        if (p.status === 'richtpreis' && kunde) hin.push('Richtpreis ansehen');
        if (p.neueNachricht) hin.push('Nachricht vom Kunden');
        if (p.offeneFreigaben) hin.push(p.offeneFreigaben + (p.offeneFreigaben === 1 ? ' Freigabe offen' : ' Freigaben offen'));
        var spaet = p.naechsterTermin && p.naechsterTermin < heute() && !p.fertig;
        return '<button type="button" class="pj-zeile" data-id="' + esc(p.id) + '"><span class="pj-z1"><span class="pj-nr">' + esc(p.nummer) + '</span><b>' + esc(p.titel) + '</b><span class="pj-firma">' + esc(p.firma) + '</span></span>' +
          '<span class="pj-z2">' + pill(p.status, p.statusText) + (p.naechsterTermin && !p.fertig ? '<span class="pj-datum' + (spaet ? ' spaet' : '') + '">' + (spaet ? 'überfällig seit ' : 'nächster Termin ') + tag(p.naechsterTermin) + '</span>' : '') +
          (hin.length ? '<span class="pj-hin">' + esc(hin.join(', ')) + '</span>' : '') + '</span></button>';
      }).join('') + '</div>' : '<div class="empty">' + (P.filter === 'aktiv' ? (admin ? 'Keine aktiven Projekte. Mit «Neues Projekt» eines anlegen oder im Reiter «Anfragen» eine Website-Anfrage übernehmen.' : 'Keine aktiven Projekte.') : 'Nichts in dieser Ansicht.') + '</div>');
    if ($('pjNeu')) $('pjNeu').addEventListener('click', function(){ neu(); });
    box.querySelectorAll('[data-filter]').forEach(function(b){ b.addEventListener('click', function(){ P.filter = b.getAttribute('data-filter'); zeigeListe(); box.querySelector('[data-filter="' + P.filter + '"]').focus(); }); });
    box.querySelectorAll('.pj-zeile').forEach(function(b){ b.addEventListener('click', function(){ oeffne(b.getAttribute('data-id')); }); });
  }

  function neu(vor){
    vor = vor || {};
    var admin = P.rolle === 'admin';
    dialog({
      titel: admin ? 'Neues Projekt' : 'Neue Anfrage',
      text: admin ? 'Der Kunde wird dabei noch nicht informiert. Er sieht Titel und Beschreibung, sobald er sich im Portal anmeldet.' : 'Beschreiben Sie kurz, worum es geht. Wir melden uns bei Ihnen.',
      felder: [{ id: 'titel', label: 'Titel', wert: vor.titel, pflicht: true }]
        .concat(admin ? [{ id: 'kundeEmail', label: 'E-Mail des Kunden', art: 'email', wert: vor.email, pflicht: true, max: 200, hinweis: 'Bestimmt, wer das Projekt sieht und welcher Dateiordner dazugehört. Lässt sich später nicht ändern.' }] : [])
        .concat([{ id: 'firma', label: 'Firma', wert: vor.firma }, { id: 'beschreibung', label: 'Beschreibung' + (admin ? ' (sieht der Kunde)' : ''), art: 'textarea', max: 5000, wert: vor.beschreibung, pflicht: !admin }]),
      knopf: admin ? 'Projekt anlegen' : 'Anfrage senden',
      machen: function(w){
        if (vor.inqId) w.inqId = vor.inqId;
        return aktion('/neu', w, admin ? 'Projekt angelegt.' : 'Danke, Ihre Anfrage ist bei uns eingegangen.').then(function(){ if (vor.danach) vor.danach(); });
      }
    });
  }

  function oeffne(id, als){
    return api('/api/projekte/detail?id=' + encodeURIComponent(id) + (als ? '&als=kunde' : '')).then(function(r){
      zeigeProjekt(r.projekt);
      var t = box.getBoundingClientRect().top; if (t < 0) box.scrollIntoView({ behavior: 'smooth' });
    }).catch(function(e){ P.projekt = null; zeigeListe(); melden(e.message, true); });
  }

  // ---------- Detail ----------
  function zeigeProjekt(p){
    // Angefangene Texte nicht verlieren, wenn die Ansicht nach einer anderen Aktion neu aufgebaut wird
    var entwurf = P.projekt && P.projekt.id === p.id && !P.projekt.vorschau && $('pjText') ? $('pjText').value : '';
    var angaben = P.geaendert && P.projekt && P.projekt.id === p.id && $('pjForm') ? [].map.call($('pjForm').elements, function(e){ return e.type === 'checkbox' ? e.checked : e.value; }) : null;
    P.projekt = p;
    P.geaendert = false;
    P.hilfe.adresse();
    var admin = p.rolle === 'admin', kunde = p.rolle === 'kunde', intern = !kunde;
    var fest = p.vorschau;
    var phase = { pausiert: 'laufend', abgelehnt: 'richtpreis', geschlossen: 'anfrage' }[p.status] || p.status;
    var pi = PHASEN.map(function(x){ return x[0]; }).indexOf(phase);

    var h = '<div class="pj-kopf"><button type="button" class="iconbtn" id="pjZurueck">← Alle Projekte</button><div class="pj-rechts">' +
      (admin ? '<button type="button" class="iconbtn" id="pjVorschau">So sieht es der Kunde</button>' : '') +
      (fest ? '<button type="button" class="btn-lg primary" id="pjVorschauAus">Vorschau beenden</button>' : '') + '</div></div>' +
      (fest ? '<div class="notice-warn">Vorschau: genau das sieht der Kunde. Die Knöpfe sind hier ohne Funktion.</div>' : '') +
      '<div class="pj-meldung" id="pjMeldung" role="status" hidden></div>' +
      '<div class="pj-titel"><span class="pj-nr">' + esc(p.nummer) + '</span><h2>' + esc(p.titel) + '</h2>' + pill(p.status, p.statusText) + '</div>' +
      '<div class="sub">' + [p.firma, p.leitung ? 'Projektleitung: ' + p.leitung : ''].filter(Boolean).map(esc).join(' · ') + '</div>' +
      '<ol class="pj-phasen">' + PHASEN.map(function(x, i){ return '<li class="' + (i < pi ? 'war' : i === pi ? 'jetzt' : '') + '"' + (i === pi ? ' aria-current="step"' : '') + '>' + x[1] + '</li>'; }).join('') + '</ol>' +
      (p.beschreibung ? '<p class="pj-text">' + esc(p.beschreibung) + '</p>' : '');

    // Richtpreis und naechster Schritt
    var pr = p.preis;
    if ((pr && pr.von != null) || p.schritte.length){
      h += '<section class="pj-schritt">' +
        (pr && pr.von != null ? '<div class="pj-preis"><span>Richtpreis' + (admin && !pr.gezeigtAm ? ' (Entwurf, Kunde sieht ihn nicht)' : '') + '</span><b>' + chf(pr.von) + ' bis ' + chf(pr.bis) + '</b><small>Unverbindliche Schätzung, exkl. MWST.</small>' + (pr.text ? '<p class="pj-text">' + esc(pr.text) + '</p>' : '') + '</div>' : '') +
        (p.schritte.length ? '<div class="pj-knoepfe">' + p.schritte.map(function(s, i){ return '<button type="button" class="btn-lg ' + (i ? 'ghost' : 'primary') + '" data-nach="' + s.nach + '"' + (fest ? ' disabled' : '') + '>' + esc(s.knopf) + '</button>'; }).join('') + '</div>' : '') + '</section>';
    }

    // Freigaben
    if (p.freigaben.length || admin){
      h += '<section><div class="pj-kopf"><h3>Stand freigeben</h3>' + (admin ? '<button type="button" class="iconbtn" id="pjFreigabeNeu">Freigabe anfragen</button>' : '') + '</div>' +
        (p.freigaben.length ? p.freigaben.map(function(f){
          var st = { offen: 'Offen', freigegeben: 'Freigegeben', abgelehnt: 'Nicht freigegeben', zurueckgezogen: 'Zurückgezogen' }[f.status];
          var dok = p.dokumente.filter(function(d){ return d.id === f.dokumentId; })[0];
          return '<div class="pj-karte"><div class="pj-kopf"><b>' + esc(f.titel) + '</b>' + pill('f-' + f.status, st) + '</div>' +
            (f.text ? '<p class="pj-text">' + esc(f.text) + '</p>' : '') +
            (f.datei ? '<p class="meta2">Datei: ' + (dok ? '<a href="' + dateiUrl(p, dok, true) + '" target="_blank" rel="noopener">' + esc(f.datei) + '</a>' : esc(f.datei)) + '</p>' : '') +
            '<p class="meta2">Angefragt am ' + fmtDate(f.am) + (f.entschiedenAm ? ' · ' + st + ' am ' + fmtDate(f.entschiedenAm) + ' von ' + esc(f.entschiedenVon) : '') + '</p>' +
            (f.kommentar ? '<p class="pj-text">«' + esc(f.kommentar) + '»</p>' : '') +
            (f.status === 'offen' && kunde ? '<div class="pj-knoepfe"><button type="button" class="btn-lg primary" data-ja="' + esc(f.id) + '"' + (fest ? ' disabled' : '') + '>Freigeben</button><button type="button" class="btn-lg ghost" data-nein="' + esc(f.id) + '"' + (fest ? ' disabled' : '') + '>Änderung verlangen</button></div>' : '') +
            (f.status === 'offen' && admin ? '<div class="pj-knoepfe"><button type="button" class="iconbtn" data-fzurueck="' + esc(f.id) + '">Anfrage zurückziehen</button></div>' : '') + '</div>';
        }).join('') : '<p class="pj-leer">Noch keine Freigaben angefragt.</p>') + '</section>';
    }

    // Termine
    h += '<section><h3>Termine</h3>' + (p.termine.length ? '<ul class="pj-termine">' + p.termine.map(function(t){
      var darf = admin || (p.rolle === 'team' && !t.sichtbar);
      var spaet = !t.erledigt && t.datum && t.datum < heute();
      return '<li class="' + (t.erledigt ? 'fertig' : '') + '">' +
        (darf ? '<input type="checkbox" data-terledigt="' + esc(t.id) + '"' + (t.erledigt ? ' checked' : '') + ' aria-label="Erledigt: ' + esc(t.titel) + '">' : '<span class="pj-haken" aria-hidden="true">' + (t.erledigt ? '✓' : '○') + '</span>') +
        '<span class="pj-tt">' + esc(t.titel) + (darf ? '' : '<span class="vh">' + (t.erledigt ? ', erledigt' : ', offen') + '</span>') + '</span><span class="pj-datum' + (spaet ? ' spaet' : '') + '">' + (t.datum ? tag(t.datum) : 'ohne Datum') + (spaet ? ' überfällig' : '') + '</span>' +
        (admin ? '<button type="button" class="pj-sicht' + (t.sichtbar ? ' an' : '') + '" data-tsicht="' + esc(t.id) + '" title="Umschalten">' + (t.sichtbar ? 'Kunde sieht es' : 'nur intern') + '</button>' : intern ? '<span class="pj-sicht' + (t.sichtbar ? ' an' : '') + '">' + (t.sichtbar ? 'Kunde sieht es' : 'nur intern') + '</span>' : '') +
        (darf ? '<button type="button" class="iconbtn danger" data-tweg="' + esc(t.id) + '" aria-label="Löschen: ' + esc(t.titel) + '">✕</button>' : '') + '</li>';
    }).join('') + '</ul>' : '<p class="pj-leer">Noch keine Termine.</p>') +
      (intern ? '<form class="pj-inline" id="pjTermin"><input type="text" name="titel" placeholder="Neuer Termin, z.B. Abnahme" maxlength="200" required aria-label="Bezeichnung"><input type="date" name="datum" aria-label="Datum">' + (admin ? '<label class="pj-check"><input type="checkbox" name="sichtbar"> <span>Kunde sieht es</span></label>' : '') + '<button class="iconbtn">Hinzufügen</button></form>' : '') + '</section>';

    // Dokumente
    h += '<section><h3>Dokumente</h3>' + (p.dokumente.length ? '<ul class="pj-dok">' + p.dokumente.map(function(d){
      return '<li><span class="pj-tt">' + esc(d.name) + '</span><span class="actions">' +
        (d.key && P.hilfe.canView3d(d.name) ? '<a class="iconbtn" target="_blank" rel="noopener" href="/viewer?key=' + encodeURIComponent(d.key) + '">3D ansehen</a>' : '') +
        (P.hilfe.canPreview(d.name) ? '<a class="iconbtn" target="_blank" rel="noopener" href="' + dateiUrl(p, d, true) + '">Ansehen</a>' : '') +
        '<a class="iconbtn" href="' + dateiUrl(p, d) + '">Herunterladen</a>' +
        (admin ? '<button type="button" class="iconbtn danger" data-dweg="' + esc(d.id) + '">Entfernen</button>' : '') + '</span></li>';
    }).join('') + '</ul>' : '<p class="pj-leer">Noch keine Dokumente.</p>') +
      (admin ? '<div class="pj-inline"><select id="pjDatei" aria-label="Datei aus dem Kundenordner"><option value="">Datei aus dem Kundenordner wählen …</option></select><button type="button" class="iconbtn" id="pjDateiDazu">Hinzufügen</button><button type="button" class="iconbtn" id="pjHoch">Neue Datei hochladen</button><input type="file" id="pjHochDatei" hidden></div><p class="meta2">Alle Dokumente hier sieht der Kunde. Sie liegen in seinem Ordner unter «Dateien». Interne Unterlagen gehören nicht hierher.</p>'
        : kunde ? '<p class="meta2">Eigene Dateien schicken Sie uns im Reiter «Dateien».</p>' : '') + '</section>';

    // Nachrichten
    h += '<section><h3>Nachrichten</h3><div class="pj-nachr">' + (p.nachrichten.length ? p.nachrichten.map(function(n){
      return '<div class="pj-n ' + (n.seite === 'kunde' ? 'kunde' : 'alta') + (n.intern ? ' intern' : '') + '"><div class="meta2"><b>' + esc(n.von) + '</b>' + (n.seite === 'kunde' ? (intern ? ' (Kunde)' : '') : kunde ? ' (Alta Engineering)' : '') + ' · ' + fmtDate(n.am) + (n.intern ? ' · <b>nur intern</b>' : '') + '</div><p class="pj-text">' + esc(n.text) + '</p></div>';
    }).join('') : '<p class="pj-leer">Noch keine Nachrichten.</p>') + '</div>' +
      '<form id="pjNachricht"><textarea id="pjText" rows="3" maxlength="5000" required placeholder="' + (kunde ? 'Ihre Nachricht an Alta Engineering' : admin ? 'Nachricht schreiben' : 'Interne Nachricht, der Kunde sieht sie nicht') + '" aria-label="Nachricht"' + (fest ? ' disabled' : '') + '></textarea>' +
      (admin ? '<div class="pj-an"><label class="pj-check"><input type="radio" name="an" value="intern" checked> <span>Nur intern</span></label><label class="pj-check"><input type="radio" name="an" value="kunde"> <span>An den Kunden</span></label><label class="pj-check" id="pjMailWahl" hidden><input type="checkbox" name="mail" checked> <span>auch per E-Mail senden</span></label></div>' : '') +
      '<button class="btn-lg primary"' + (fest ? ' disabled' : '') + ' id="pjSenden">' + (admin ? 'Intern speichern' : 'Senden') + '</button></form></section>';

    // Angaben (nur Geschaeftsleitung)
    if (admin){
      var frei = p.status === 'anfrage';
      h += '<section><details id="pjAngaben"' + (P.angabenOffen ? ' open' : '') + '><summary><h3>Angaben, Team und Richtpreis</h3></summary><form class="pj-form" id="pjForm">' +
        '<div class="pj-zwei"><label class="pj-feld"><span>Titel</span><input type="text" name="titel" maxlength="150" required value="' + esc(p.titel) + '"></label><label class="pj-feld"><span>Firma</span><input type="text" name="firma" maxlength="150" value="' + esc(p.firma) + '"></label></div>' +
        '<label class="pj-feld"><span>Beschreibung (sieht der Kunde)</span><textarea name="beschreibung" rows="4" maxlength="5000">' + esc(p.beschreibung) + '</textarea></label>' +
        '<label class="pj-feld"><span>Interne Notiz (sieht das Team, nicht der Kunde)</span><textarea name="notizIntern" rows="3" maxlength="5000">' + esc(p.notizIntern) + '</textarea></label>' +
        '<fieldset' + (frei ? '' : ' disabled') + '><legend>Richtpreis in Franken, exkl. MWST</legend><div class="pj-zwei"><label class="pj-feld"><span>von</span><input type="text" inputmode="numeric" name="preisVon" value="' + (pr.von == null ? '' : pr.von) + '"></label><label class="pj-feld"><span>bis</span><input type="text" inputmode="numeric" name="preisBis" value="' + (pr.bis == null ? '' : pr.bis) + '"></label></div>' +
        '<label class="pj-feld"><span>Annahmen und was nicht enthalten ist</span><textarea name="preisText" rows="3" maxlength="2000">' + esc(pr.text) + '</textarea></label>' +
        '<small>' + (frei ? 'Der Kunde sieht den Richtpreis erst mit «Richtpreis dem Kunden zeigen». Mitarbeitende im Team sehen ihn nie.' : 'Nur im Status «In Prüfung» änderbar, damit sich nichts ändert, was der Kunde schon gesehen hat.') + '</small></fieldset>' +
        '<label class="pj-feld"><span>Projektleitung</span><select name="leitung"><option value="">keine</option>' + P.mitarbeiter.map(function(m){ return '<option value="' + esc(m.email) + '"' + (m.email === p.leitungEmail ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('') + '</select></label>' +
        '<fieldset><legend>Team (sieht das Projekt ohne Preise)</legend><div class="pj-team">' + P.mitarbeiter.map(function(m){ return '<label class="pj-check"><input type="checkbox" name="team" value="' + esc(m.email) + '"' + (p.team.some(function(t){ return t.email === m.email; }) ? ' checked' : '') + '> <span>' + esc(m.name) + '</span></label>'; }).join('') + '</div></fieldset>' +
        '<label class="pj-feld"><span>Weitere Kontakte beim Kunden</span><input type="text" name="kontakte" value="' + esc(p.kontakte.join(', ')) + '"><small>E-Mail-Adressen, durch Komma getrennt. Sie sehen dasselbe wie der Hauptkontakt und dürfen auch beauftragen und freigeben.</small></label>' +
        '<button class="btn-lg primary">Speichern</button></form>' +
        '<h4>Zugang zum Portal</h4><p class="meta2">Wer noch nie im Portal war, braucht zuerst einen Zugang. «Einladen» schaltet die Adresse frei und schickt eine Mail mit dem Link.</p><ul class="pj-dok">' +
        [p.kundeEmail].concat(p.kontakte).map(function(k){ return '<li><span class="pj-tt">' + esc(k) + '</span><button type="button" class="iconbtn" data-einladen="' + esc(k) + '">Einladen</button></li>'; }).join('') + '</ul>' +
        '<p><button type="button" class="iconbtn danger" id="pjWeg">Projekt löschen</button></p></details></section>';
    } else if (intern && p.notizIntern) {
      h += '<section><h3>Interne Notiz</h3><p class="pj-text">' + esc(p.notizIntern) + '</p></section>';
    }

    h += '<section><details><summary><h3>Verlauf</h3></summary><ul class="pj-verlauf">' + p.verlauf.map(function(v){ return '<li><span class="meta2">' + fmtDate(v.am) + ' · ' + esc(v.von) + '</span> ' + esc(v.text) + '</li>'; }).join('') + '</ul></details></section>';
    box.innerHTML = h;
    if (entwurf && $('pjText')) $('pjText').value = entwurf;
    if (angaben && $('pjForm')){
      [].forEach.call($('pjForm').elements, function(e, i){ if (e.disabled || e.closest('fieldset:disabled')) return; if (e.type === 'checkbox') e.checked = angaben[i]; else if (e.name) e.value = angaben[i]; });
      P.geaendert = true;
    }
    verbinde(p, admin, fest);
  }
  function dateiUrl(p, d, ansehen){
    return '/api/projekte/datei?id=' + encodeURIComponent(p.id) + '&dok=' + encodeURIComponent(d.id) + (ansehen ? '&inline=1' : '');
  }
  function jede(attr, fn){ box.querySelectorAll('[' + attr + ']').forEach(function(el){ el.addEventListener(el.type === 'checkbox' ? 'change' : 'click', function(){ fn(el, el.getAttribute(attr)); }); }); }

  function verbinde(p, admin, fest){
    $('pjZurueck').addEventListener('click', function(){ P.projekt = null; zeigeListe(); ladeListe(); });
    if (fest){ $('pjVorschauAus').addEventListener('click', function(){ oeffne(p.id); }); return; }
    if ($('pjVorschau')) $('pjVorschau').addEventListener('click', function(){ oeffne(p.id, true); });

    jede('data-nach', function(btn, nach){
      var daten = { id: p.id, von: p.status, nach: nach };
      if (!admin) return dialog(nach === 'abgelehnt'
        ? { titel: 'Richtpreis ablehnen', felder: [{ id: 'grund', label: 'Was passt nicht?', art: 'textarea', pflicht: true, max: 1000 }], knopf: 'Ablehnen', machen: function(w){ daten.grund = w.grund; return aktion('/status', daten, 'Danke für die Rückmeldung.'); } }
        : { titel: 'Auf Basis des Richtpreises beauftragen?', text: 'Richtpreis ' + chf(p.preis.von) + ' bis ' + chf(p.preis.bis) + ', exkl. MWST. Wir melden uns danach für die Einzelheiten und starten das Projekt.', knopf: 'Ja, beauftragen', machen: function(){ return aktion('/status', daten, 'Vielen Dank. Wir melden uns bei Ihnen.'); } });
      var text = { richtpreis: 'Der Kunde sieht danach: ' + chf(p.preis.von) + ' bis ' + chf(p.preis.bis) + '.' + (p.preis.text ? ' Annahmen: ' + p.preis.text : ''), anfrage: 'Der Kunde sieht den Richtpreis danach nicht mehr.', beauftragt: 'Nur eintragen, wenn der Kunde ausserhalb des Portals zugesagt hat.', abgelehnt: 'Nur eintragen, wenn der Kunde ausserhalb des Portals abgesagt hat.' }[nach];
      if (nach === 'richtpreis' && (p.preis.von == null || p.preis.bis == null)){ $('pjAngaben').open = true; P.angabenOffen = true; box.querySelector('[name=preisVon]').focus(); return melden('Bitte zuerst den Richtpreis eintragen und speichern.', true); }
      dialog({ titel: btn.textContent, text: text, felder: [{ id: 'mail', art: 'check', label: MAIL.label, wert: nach === 'richtpreis' || nach === 'laufend' || nach === 'abgeschlossen' }], knopf: btn.textContent, machen: function(w){ daten.mail = w.mail; return aktion('/status', daten, 'Gespeichert.'); } });
    });

    jede('data-ja', function(_, f){ dialog({ titel: 'Stand freigeben?', text: 'Die Freigabe wird mit Ihrem Namen und der Zeit festgehalten.', felder: [{ id: 'kommentar', label: 'Kommentar (freiwillig)', art: 'textarea', max: 2000 }], knopf: 'Freigeben', machen: function(w){ return aktion('/freigabe-entscheid', { id: p.id, freigabeId: f, ja: true, kommentar: w.kommentar }, 'Danke, Ihre Freigabe ist festgehalten.'); } }); });
    jede('data-nein', function(_, f){ dialog({ titel: 'Änderung verlangen', felder: [{ id: 'kommentar', label: 'Was soll geändert werden?', art: 'textarea', pflicht: true, max: 2000 }], knopf: 'Senden', machen: function(w){ return aktion('/freigabe-entscheid', { id: p.id, freigabeId: f, ja: false, kommentar: w.kommentar }, 'Danke, wir schauen es an.'); } }); });

    if ($('pjNachricht')) $('pjNachricht').addEventListener('submit', function(e){
      e.preventDefault();
      var an = box.querySelector('[name=an]:checked'), anKunde = !!an && an.value === 'kunde', mail = box.querySelector('[name=mail]');
      var feld = $('pjText'), text = feld.value;
      feld.value = '';
      tun($('pjSenden'), '/nachricht', { id: p.id, text: text, anKunde: anKunde, mail: anKunde && mail.checked }, !admin || anKunde ? 'Nachricht gesendet.' : 'Intern gespeichert.').then(function(r){ if (!r && $('pjText')) $('pjText').value = text; });
    });
    box.querySelectorAll('[name=an]').forEach(function(r){ r.addEventListener('change', function(){
      var k = r.value === 'kunde'; $('pjMailWahl').hidden = !k; $('pjSenden').textContent = k ? 'An den Kunden senden' : 'Intern speichern';
    }); });

    if ($('pjTermin')) $('pjTermin').addEventListener('submit', function(e){
      e.preventDefault(); var f = e.target;
      tun(f.querySelector('button'), '/termin', { id: p.id, titel: f.titel.value, datum: f.datum.value, sichtbar: !!(f.sichtbar && f.sichtbar.checked) }, 'Termin erfasst.');
    });
    jede('data-terledigt', function(c, t){ tun(c, '/termin', { id: p.id, terminId: t, erledigt: c.checked }).then(function(r){ if (!r) c.checked = !c.checked; }); });
    jede('data-tweg', function(b, t){ if (confirm('Diesen Termin löschen?')) tun(b, '/termin', { id: p.id, terminId: t, loeschen: true }, 'Termin gelöscht.'); });
    if (!admin) return;

    jede('data-tsicht', function(b, t){ tun(b, '/termin', { id: p.id, terminId: t, sichtbar: !b.classList.contains('an') }); });
    jede('data-fzurueck', function(b, f){ if (confirm('Freigabe-Anfrage zurückziehen? Der Kunde sieht sie dann nicht mehr.')) tun(b, '/freigabe-zurueck', { id: p.id, freigabeId: f }, 'Zurückgezogen.'); });
    jede('data-dweg', function(b, d){ if (confirm('Dokument aus dem Projekt entfernen? Die Datei bleibt im Kundenordner.')) tun(b, '/dokument', { id: p.id, dokumentId: d }, 'Entfernt.'); });
    jede('data-einladen', function(b, k){ dialog({ titel: 'Zum Portal einladen', text: k + ' bekommt Zugang zum Kundenportal und eine E-Mail mit dem Link.', knopf: 'Freischalten und Mail senden', machen: function(){ return aktion('/einladen', { id: p.id, email: k }, 'Zugang freigeschaltet.'); } }); });

    $('pjAngaben').addEventListener('toggle', function(){ P.angabenOffen = this.open; });
    $('pjForm').addEventListener('input', function(){ P.geaendert = true; });
    $('pjForm').addEventListener('submit', function(e){
      e.preventDefault(); var f = e.target;
      tun(f.querySelector('.btn-lg'), '/aendern', {
        id: p.id, version: p.version, titel: f.titel.value, firma: f.firma.value, beschreibung: f.beschreibung.value, notizIntern: f.notizIntern.value,
        preisVon: f.preisVon.value, preisBis: f.preisBis.value, preisText: f.preisText.value, leitung: f.leitung.value, kontakte: f.kontakte.value,
        team: [].slice.call(f.querySelectorAll('[name=team]:checked')).map(function(x){ return x.value; })
      }, 'Gespeichert.');
    });
    $('pjWeg').addEventListener('click', function(){
      dialog({ titel: 'Projekt löschen', text: 'Löscht Termine, Freigaben, Nachrichten und Verlauf endgültig. Dateien im Kundenordner bleiben. Zum Bestätigen die Nummer ' + p.nummer + ' eintippen.', felder: [{ id: 'nr', label: 'Projektnummer', pflicht: true }], knopf: 'Endgültig löschen', machen: function(w){
        if (w.nr.trim() !== p.nummer) return Promise.reject(new Error('Die Nummer stimmt nicht überein.'));
        return api('/api/projekte?id=' + encodeURIComponent(p.id), { method: 'DELETE' }).then(function(){ P.projekt = null; return ladeListe(); }).then(function(){ melden('Projekt gelöscht.'); });
      } });
    });
    $('pjFreigabeNeu').addEventListener('click', function(){
      dialog({ titel: 'Freigabe anfragen', text: 'Der Kunde entscheidet mit «Freigeben» oder «Änderung verlangen». Dokumente müssen zuerst dem Projekt hinzugefügt sein.', felder: [{ id: 'titel', label: 'Was soll freigegeben werden?', pflicht: true, max: 200, hinweis: 'zum Beispiel: 3D-Konzept, Stand Januar' }, { id: 'text', label: 'Hinweise für den Kunden (freiwillig)', art: 'textarea', max: 2000 }, MAIL], knopf: 'Anfragen',
        machen: function(w){ w.id = p.id; w.dokumentId = $('pjFDok') ? $('pjFDok').value : ''; return aktion('/freigabe', w, 'Freigabe angefragt.'); } });
      if (p.dokumente.length){
        var l = document.createElement('label'); l.className = 'pj-feld';
        l.innerHTML = '<span>Dokument dazu</span><select id="pjFDok"><option value="">ohne Dokument</option>' + p.dokumente.map(function(d){ return '<option value="' + esc(d.id) + '">' + esc(d.name) + '</option>'; }).join('') + '</select>';
        document.querySelector('.dlg-overlay .pj-check').before(l);
      }
    });

    // Dateien aus dem Ordner des Kunden
    var wahl = $('pjDatei'), vorhanden = [];
    api('/api/list?folder=' + encodeURIComponent(p.kundeEmail)).then(function(r){
      vorhanden = r.files.map(function(f){ return f.name; });
      var schon = p.dokumente.map(function(d){ return d.key; });
      r.files.filter(function(f){ return schon.indexOf(f.key) < 0; }).forEach(function(f){ var o = document.createElement('option'); o.value = f.key; o.textContent = f.name + ' (' + f.sizeLabel + ')'; wahl.appendChild(o); });
    }).catch(function(){ wahl.options[0].textContent = 'Kundenordner nicht lesbar'; });
    $('pjDateiDazu').addEventListener('click', function(){ if (wahl.value) tun(this, '/dokument', { id: p.id, key: wahl.value }, 'Dokument hinzugefügt.'); else wahl.focus(); });
    $('pjHoch').addEventListener('click', function(){ $('pjHochDatei').click(); });
    $('pjHochDatei').addEventListener('change', function(){
      var datei = this.files[0], knopf = $('pjHoch'); this.value = '';
      if (!datei) return;
      if (vorhanden.indexOf(datei.name) >= 0 && !confirm('Im Kundenordner gibt es schon «' + datei.name + '». Überschreiben?')) return;
      knopf.disabled = true; knopf.textContent = 'Lädt hoch …';
      api('/api/upload-url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filename: datei.name, folder: p.kundeEmail }) }).then(function(u){
        return fetch(u.uploadUrl, { method: 'PUT', body: datei }).then(function(r){ if (!r.ok) throw new Error('Hochladen fehlgeschlagen (' + r.status + ').'); return senden('/dokument', { id: p.id, key: u.key }); });
      }).then(function(r){ if (P.projekt && P.projekt.id === p.id) zeigeProjekt(r.projekt); melden('Datei hochgeladen und hinzugefügt.'); ladeListe(); P.hilfe.dateienNeu(); })
        .catch(function(e){ melden(e.message, true); knopf.disabled = false; knopf.textContent = 'Neue Datei hochladen'; });
    });
  }

  window.AltaProjekte = {
    // hilfe: { api, esc, fmtDate, canPreview, canView3d, adresse(), anzahl(n), dateienNeu() }
    init: function(me, hilfe){
      P.me = me; P.hilfe = hilfe; api = hilfe.api; esc = hilfe.esc; fmtDate = hilfe.fmtDate;
      box = $('projectsPanel');
      return ladeListe().then(function(r){
        if (startId) return oeffne(startId).then(function(){ return r; });
        return r;
      });
    },
    ausAnfrage: function(i, danach){
      neu({ titel: i.topicLabel || 'Anfrage von ' + i.name, email: i.email, firma: i.company || i.name, beschreibung: i.message, inqId: i.id, danach: danach });
    },
    offen: function(){ return P.projekt ? P.projekt.id : ''; },
    start: !!startId
  };
})();
