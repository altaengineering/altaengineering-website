// Projektanfrage (kontakt.html): Bereich wählen, passende Fragen, Aufgabe, Kontakt, Zusammenfassung.
//
// Zwei Betriebsarten, gesteuert über ANFRAGE_LIVE in tools/site/build.py (Attribut data-modus am Formular):
//   vorschau  sendet nichts. Beim Absenden wird angezeigt, was übermittelt würde.
//   live      sendet an data-ziel: POST …/api/request-access mit type "kontakt", die bestehende
//             Kontaktschnittstelle des Kundenportals. Am Backend ändert sich dafür nichts.
// Sicherung: Gesendet wird nur, wenn die Seite auf alta-engineering.ch läuft oder das Ziel auf
// localhost liegt (Prüfung mit tools/site/anfrage-attrappe.py). Überall sonst bleibt es bei der Vorschau.
(function () {
  'use strict';
  var form = document.getElementById('anfrage');
  if (!form) return;

  var MAX = 2000;   // Der Worker kürzt die Nachricht hart auf 2000 Zeichen
  var MAIL = 'info@alta-engineering.ch';

  // Fragen pro Bereich. topic = Schlüssel, den der Worker kennt (INQUIRY_TOPICS).
  var CAD = ['Inventor', 'SolidWorks', 'Creo', 'Catia', 'HiCad', 'NX', 'Tekla Structures', 'Anderes', 'Noch offen'];
  var BEREICHE = {
    'konstruktion': { name: 'Konstruktion', fragen: [
      ['Art der Aufgabe', 'radio', ['Neukonstruktion', 'Anpassung oder Variante', 'Zeichnungen ab Bestand']],
      ['Bereich', 'radio', ['Maschinenbau', 'Anlagenbau', 'Metallbau', 'Stahlbau']],
      ['CAD-System', 'select', CAD],
      ['Vorhandene Unterlagen', 'check', ['Skizze', '3D-Modell', 'Zeichnungen', 'Keine']]] },
    'entwicklung': { name: 'Entwicklung und Design', topic: 'konstruktion', fragen: [
      ['Stand', 'radio', ['Idee', 'Konzept vorhanden', 'Prototyp vorhanden']],
      ['Bereich', 'radio', ['Maschinenbau', 'Anlagenbau', 'Metallbau', 'Stahlbau']],
      ['Geplante Stückzahl', 'radio', ['Einzelstück', 'Kleinserie', 'Serie']],
      ['Vorhandene Unterlagen', 'check', ['Skizze', '3D-Modell', 'Zeichnungen', 'Keine']]] },
    'berechnung': { name: 'Berechnung', fragen: [
      ['Art des Nachweises', 'check', ['Festigkeit', 'Tragfähigkeit', 'Verbindungen', 'Verformung', 'Schadensfall']],
      ['Grundlage', 'radio', ['Zeichnung oder Modell vorhanden', 'Nur das Bauteil', 'Noch in Konstruktion']],
      ['Geforderte Norm, falls bekannt', 'text']] },
    'cad-support': { name: 'CAD-Support', fragen: [
      ['CAD-System', 'select', CAD],
      ['Ort', 'radio', ['Vor Ort bei uns', 'Remote', 'Beides möglich']],
      ['Umfang', 'radio', ['Einige Tage', 'Einige Wochen', 'Mehrere Monate']],
      ['Gewünschter Beginn', 'text']] },
    'projektleitung': { name: 'Projektleitung', fragen: [
      ['Projektphase', 'radio', ['In Planung', 'Läuft bereits', 'Im Verzug']],
      ['Beteiligte Parteien', 'radio', ['2 bis 3', '4 bis 6', 'Mehr als 6']],
      ['Art des Projekts', 'text']] },
    'management-systeme': { name: 'Management-Systeme', fragen: [
      ['Normen', 'check', ['ISO 9001', 'ISO 14001', 'ISO 45001', 'EN 1090']],
      ['Ziel', 'radio', ['Erstzertifizierung', 'Rezertifizierung', 'Internes Audit', 'System verbessern']],
      ['Mitarbeitende im Betrieb', 'text']] },
    'betriebssoftware': { name: 'Software und Kundenportal', fragen: [
      ['Thema', 'check', ['Website', 'Portal oder Web-App', 'Betriebssoftware', 'Firmenmodernisierung', 'SCOPELOCK', 'Anderer Ablauf']],
      ['Heute im Einsatz', 'radio', ['Papier', 'Excel', 'Standardsoftware', 'Gemischt']],
      ['Betroffene Personen, ungefähr', 'text']] },
    'automatisierung': { name: 'Automatisierung, Steuerungen, Sicherheit', fragen: [
      ['Thema', 'check', ['Daten übernehmen', 'Berichte automatisch', 'Steuerung oder Hardware', 'KI-Unterstützung', 'Pentesting']],
      ['Wo', 'radio', ['An der Maschine', 'Im Büro', 'Beides']],
      ['Beteiligte Systeme oder Maschinen', 'text']] },
    'sonstiges': { name: 'Etwas anderes', fragen: [] }
  };

  // Ältere Links nennen feinere Themen. Sie wählen die passende Auswahl vor, der genaue Schlüssel bleibt erhalten.
  var ALIAS = { portale: 'betriebssoftware', modernisierung: 'betriebssoftware', websites: 'betriebssoftware',
                hardware: 'automatisierung', pentesting: 'automatisierung' };
  var herkunft = '';

  var pages = form.querySelectorAll('.form-page');
  var bar = document.getElementById('stepsBar');
  var bars = bar ? bar.querySelectorAll('li') : [];
  var fragenBox = document.getElementById('fragen');
  var out = document.getElementById('ergebnis');
  var meldung = document.getElementById('meldung');
  var knopf = document.getElementById('senden');
  var step = 1;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function bereich() { var r = form.querySelector('input[name="bereich"]:checked'); return r ? r.value : ''; }
  function thema() {
    var b = bereich();
    if (herkunft && ALIAS[herkunft] === b) return herkunft;
    return (BEREICHE[b] && BEREICHE[b].topic) || b || 'sonstiges';
  }
  function hatFragen() { var b = BEREICHE[bereich()]; return b && b.fragen.length > 0; }

  // ---------- Betriebsart und Sicherung ----------
  function ziel() { return form.getAttribute('data-ziel') || ''; }
  function darfSenden() {
    if (form.getAttribute('data-modus') !== 'live') return false;
    var host = location.hostname;
    if (host === 'alta-engineering.ch' || host === 'www.alta-engineering.ch') return true;
    try {
      var z = new URL(ziel(), location.href).hostname;
      return z === 'localhost' || z === '127.0.0.1';
    } catch (e) { return false; }
  }

  function show(n, focus) {
    step = n;
    pages.forEach(function (p) { p.hidden = Number(p.dataset.step) !== n; });
    bars.forEach(function (li, i) {
      var nr = i + 1;
      if (nr === Math.min(n, 4)) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
      li.classList.toggle('done', nr < n);
    });
    if (focus) {
      var h = form.querySelector('.form-page[data-step="' + n + '"] h2');
      if (h) { h.setAttribute('tabindex', '-1'); h.focus(); }
    }
  }

  function baueFragen() {
    var b = BEREICHE[bereich()];
    if (!b || fragenBox.dataset.fuer === bereich()) return;
    fragenBox.dataset.fuer = bereich();
    fragenBox.innerHTML = b.fragen.map(function (f, i) {
      var id = 'q' + i, typ = f[1];
      if (typ === 'text') return '<div class="field"><label for="' + id + '">' + esc(f[0]) + ' <span class="hint">optional</span></label><input type="text" id="' + id + '" data-frage="' + esc(f[0]) + '" maxlength="120"></div>';
      if (typ === 'select') return '<div class="field"><label for="' + id + '">' + esc(f[0]) + '</label><select id="' + id + '" data-frage="' + esc(f[0]) + '"><option value="">Keine Angabe</option>' + f[2].map(function (o) { return '<option>' + esc(o) + '</option>'; }).join('') + '</select></div>';
      var t = typ === 'check' ? 'checkbox' : 'radio';
      return '<fieldset class="field" data-frage="' + esc(f[0]) + '"><legend>' + esc(f[0]) + (typ === 'check' ? ' <span class="hint">Mehrfachauswahl möglich</span>' : '') + '</legend><div class="choices">' +
        f[2].map(function (o) { return '<label class="choice"><input type="' + t + '" name="' + id + '" value="' + esc(o) + '"><span>' + esc(o) + '</span></label>'; }).join('') + '</div></fieldset>';
    }).join('');
  }

  function antworten() {
    var list = [];
    fragenBox.querySelectorAll('[data-frage]').forEach(function (el) {
      var wert;
      if (el.tagName === 'FIELDSET') {
        wert = Array.prototype.map.call(el.querySelectorAll('input:checked'), function (i) { return i.value; }).join(', ');
      } else { wert = el.value.trim(); }
      if (wert) list.push([el.dataset.frage, wert]);
    });
    return list;
  }

  function pruefe(n) {
    if (n === 1) {
      var ok = !!bereich(); $('err1').hidden = ok;
      if (!ok) form.querySelector('input[name="bereich"]').focus();
      return ok;
    }
    if (n === 3) {
      var a = $('aufgabe'), ok3 = a.value.trim().length >= 10;
      a.setAttribute('aria-invalid', ok3 ? 'false' : 'true'); $('err3').hidden = ok3;
      if (!ok3) a.focus();
      return ok3;
    }
    if (n === 4) {
      var name = $('name'), mail = $('email'), consent = $('consent'), msgs = [];
      var okN = name.value.trim().length >= 2, okM = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail.value.trim()), okC = consent.checked;
      name.setAttribute('aria-invalid', okN ? 'false' : 'true');
      mail.setAttribute('aria-invalid', okM ? 'false' : 'true');
      if (!okN) msgs.push('Bitte geben Sie Ihren Namen an.');
      if (!okM) msgs.push('Bitte geben Sie eine gültige E-Mail-Adresse an.');
      if (!okC) msgs.push('Bitte stimmen Sie der Verwendung Ihrer Angaben zu.');
      var e4 = $('err4'); e4.textContent = msgs.join(' '); e4.hidden = msgs.length === 0;
      if (msgs.length) (okN ? (okM ? consent : mail) : name).focus();
      return msgs.length === 0;
    }
    return true;
  }

  // Nachricht für den Worker: höchstens MAX Zeichen. Die frei geschriebene Aufgabe bleibt immer ganz,
  // gekürzt wird nur bei den Zusatzangaben (ganze Zeilen, zuletzt genannte zuerst).
  function zusatz() {
    var z = [];
    antworten().forEach(function (a) { z.push(a[0] + ': ' + a[1]); });
    if ($('zeit').value) z.push('Zeitrahmen: ' + $('zeit').value);
    if ($('budget').value) z.push('Budgetrahmen: ' + $('budget').value);
    return z;
  }
  function nachricht() {
    var b = BEREICHE[bereich()];
    var kopf = 'Projektanfrage: ' + (b ? b.name : bereich());
    var aufgabe = $('aufgabe').value.trim();
    var zeilen = zusatz(), vermerk = '(Zusatzangaben gekürzt)';
    var frei = MAX - kopf.length - aufgabe.length - 2;   // zwei Zeilenumbrüche vor der Aufgabe
    var gekuerzt = false;
    while (zeilen.length && zeilen.join('\n').length + 1 + (gekuerzt ? vermerk.length + 1 : 0) > frei) { zeilen.pop(); gekuerzt = true; }
    if (gekuerzt && vermerk.length + 1 + (zeilen.length ? zeilen.join('\n').length + 1 : 0) <= frei) zeilen.push(vermerk);
    return [kopf].concat(zeilen).join('\n') + '\n\n' + aufgabe;
  }

  function nutzlast() {
    return {
      type: 'kontakt',
      name: $('name').value.trim(),
      email: $('email').value.trim(),
      company: $('firma').value.trim(),
      phone: $('tel').value.trim(),
      topic: thema(),
      message: nachricht(),
      consent: $('consent').checked,
      website: $('website').value
    };
  }

  function mailto(d) {
    var betreff = 'Projektanfrage von ' + d.name + (d.company ? ' (' + d.company + ')' : '');
    var text = 'Name: ' + d.name + '\n';
    if (d.company) text += 'Firma: ' + d.company + '\n';
    text += 'E-Mail: ' + d.email + '\n';
    if (d.phone) text += 'Telefon: ' + d.phone + '\n';
    text += '\n' + d.message;
    return 'mailto:' + MAIL + '?subject=' + encodeURIComponent(betreff) + '&body=' + encodeURIComponent(text);
  }

  function zusammenfassung() {
    var b = BEREICHE[bereich()], rows = [['Bereich', b ? b.name : '']];
    antworten().forEach(function (a) { rows.push(a); });
    if ($('zeit').value) rows.push(['Zeitrahmen', $('zeit').value]);
    if ($('budget').value) rows.push(['Budgetrahmen', $('budget').value]);
    rows.push(['Aufgabe', $('aufgabe').value.trim()]);
    rows.push(['Name', $('name').value.trim()]);
    if ($('firma').value.trim()) rows.push(['Firma', $('firma').value.trim()]);
    rows.push(['E-Mail', $('email').value.trim()]);
    if ($('tel').value.trim()) rows.push(['Telefon', $('tel').value.trim()]);
    $('zusammenfassung').innerHTML = rows.map(function (r) { return '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>'; }).join('');
  }

  function weiter() {
    if (!pruefe(step)) return;
    var n = step + 1;
    if (n === 2) { baueFragen(); if (!hatFragen()) n = 3; }
    show(n, true);
  }
  function zurueck() {
    var n = step - 1;
    if (n === 2 && !hatFragen()) n = 1;
    melde('', '');
    show(Math.max(1, n), true);
  }

  form.addEventListener('click', function (e) {
    if (e.target.closest('[data-next]')) weiter();
    else if (e.target.closest('[data-prev]')) zurueck();
  });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (step < 4) { weiter(); return; }   // Eingabetaste in einem Feld: zum nächsten Schritt
    if (step !== 4 || !pruefe(4)) return;
    zusammenfassung();
    show(5, true);
  });
  form.addEventListener('change', function (e) {
    if (e.target.name === 'bereich') { $('err1').hidden = true; fragenBox.dataset.fuer = ''; }
  });

  // Zähler am Feld: Die Aufgabe hat eine feste Obergrenze, damit sie in der Nachricht nie gekürzt wird.
  var aufgabe = $('aufgabe'), count = $('aufgabeCount');
  function zaehle() { count.textContent = aufgabe.value.length + ' / ' + aufgabe.maxLength; }
  aufgabe.addEventListener('input', zaehle);

  // ---------- Meldungen (Live-Region) ----------
  function melde(art, html) {
    meldung.className = 'form-msg' + (art ? ' ' + art : '');
    meldung.innerHTML = html;
  }
  function fertig(html) {
    out.className = 'form-msg';
    out.innerHTML = html;
    form.hidden = true;
    if (bar) bar.hidden = true;
    var hinweis = $('simHinweis'); if (hinweis) hinweis.hidden = true;
    out.focus();
  }
  function mailKnopf(href) {
    return '<p><a class="btn line mail-fallback" href="' + esc(href) + '">E-Mail-Programm öffnen</a></p>';
  }
  function oeffneMail(href) { window.location.href = href; }

  function vorschau(d) {
    fertig('<h3>Vorschau: Anfrage nicht gesendet</h3><p>Auf dieser Adresse wird nichts übermittelt. Diese Angaben gingen im Betrieb an die bestehende Kontaktschnittstelle des Kundenportals.</p>' +
      (d.website ? '<p>Das Schutzfeld gegen Bots ist ausgefüllt. Die Schnittstelle würde die Anfrage stillschweigend verwerfen.</p>' : '') +
      '<pre>' + esc(JSON.stringify(d, null, 2)) + '</pre>');
  }

  function senden() {
    var d = nutzlast();
    if (!darfSenden()) { vorschau(d); return; }
    if (knopf.disabled) return;               // Doppelklick
    knopf.disabled = true;
    knopf.setAttribute('aria-busy', 'true');
    melde('', 'Anfrage wird gesendet.');
    var href = mailto(d);
    fetch(ziel(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(d)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (antwort) { return { ok: r.ok, status: r.status, d: antwort || {} }; });
    }).then(function (res) {
      if (res.ok) {
        // Ohne Mailversand auf dem Server (notified false) öffnet sich zusätzlich das E-Mail-Programm,
        // damit die Anfrage auch per Mail ankommt. Gespeichert ist sie in jedem Fall.
        if (res.d.notified) {
          fertig('<h3>Danke, Ihre Anfrage ist bei uns eingegangen.</h3><p>Wir melden uns kurzfristig bei Ihnen.</p>');
        } else {
          fertig('<h3>Danke, Ihre Anfrage ist bei uns eingegangen.</h3><p>Damit sie uns sofort erreicht, öffnet sich Ihr E-Mail-Programm. Bitte dort auf «Senden» klicken.</p>' + mailKnopf(href));
          setTimeout(function () { oeffneMail(href); }, 600);
        }
      } else if (res.status === 400 || res.status === 429) {
        melde('err', esc(res.d.error || 'Das hat nicht geklappt. Bitte prüfen Sie Ihre Angaben.'));
      } else {
        throw new Error('server');
      }
    }).catch(function () {
      melde('err', 'Der Versand über die Website ist gerade nicht möglich. Wir öffnen Ihr E-Mail-Programm mit Ihrer Anfrage.' + mailKnopf(href));
      oeffneMail(href);
    }).then(function () {
      knopf.disabled = false;
      knopf.removeAttribute('aria-busy');
    });
  }
  knopf.addEventListener('click', senden);

  // Karte erst nach Klick laden (Datenschutz)
  var mapBtn = $('mapLoad');
  if (mapBtn) mapBtn.addEventListener('click', function () {
    $('mapBox').innerHTML = '<iframe title="Standort Alta Engineering AG, Röhrlistrasse 3, Weggis" src="https://www.openstreetmap.org/export/embed.html?bbox=8.4079%2C47.0272%2C8.4419%2C47.0432&amp;layer=mapnik&amp;marker=47.035232%2C8.422893"></iframe>';
  });

  // Vorbelegung über die Adresse: ?bereich=..., ältere Links ?thema=...&nachricht=...
  var q = new URLSearchParams(location.search);
  var vor = (q.get('bereich') || q.get('thema') || '').replace(/[^a-z-]/g, '');
  if (vor && ALIAS[vor]) { herkunft = vor; vor = ALIAS[vor]; }
  if (vor && BEREICHE[vor]) {
    var r = form.querySelector('input[name="bereich"][value="' + vor + '"]');
    if (r) r.checked = true;
  }
  var text = q.get('nachricht');
  if (text) { aufgabe.value = text.slice(0, aufgabe.maxLength); }
  zaehle();
  show(1, false);
})();
