// Wirtschaftlichkeitsrechner (software.html#rechner)
// Rechnet zwei Szenarien (vorsichtig, zuversichtlich) getrennt nach Zeitwert,
// tatsächlicher Kosteneinsparung, Mehrumsatz und Mehrgewinn. Läuft nur im Browser,
// sendet nichts. Markup-Vertrag: Formular #rechnerForm mit Feldern name="..."
// (Einzelwert) bzw. name="...-v" / "...-z" (pro Szenario), Ausgabe in #rechnerOut.
(function () {
  'use strict';
  var form = document.getElementById('rechnerForm');
  var out = document.getElementById('rechnerOut');
  if (!form || !out) return;

  var live = document.getElementById('rechnerLive');
  var liveT = 0;
  var chf = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 0 });
  var dec = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 1, minimumFractionDigits: 1 });

  function num(name) {
    var el = form.elements[name];
    if (!el) return 0;
    var v = parseFloat(String(el.value).replace(/['’\s]/g, '').replace(',', '.'));
    if (!isFinite(v) || v < 0) v = 0;
    var max = parseFloat(el.getAttribute('max'));
    if (isFinite(max) && v > max) v = max;
    return v;
  }

  function rechne(s) {
    var stunden = num('personen') * num('std') * num('wochen') * num('quote-' + s) / 100;
    var zeitwert = stunden * num('satz');
    var einsparung = zeitwert * num('wirksam-' + s) / 100;
    var umsatz = num('umsatz-' + s);
    var mehrgewinn = umsatz * num('db') / 100;
    var betrieb = num('betrieb');
    var netto = einsparung + mehrgewinn - betrieb;
    var inv = num('invest');
    var jahre = Math.max(1, Math.min(10, Math.round(num('jahre')) || 1));
    var kum = [];
    for (var j = 0; j <= jahre; j++) kum.push(j * netto - inv);
    return {
      stunden: stunden, zeitwert: zeitwert, einsparung: einsparung, umsatz: umsatz,
      mehrgewinn: mehrgewinn, betrieb: betrieb, netto: netto, inv: inv, jahre: jahre,
      amort: netto > 0 ? inv / netto : null, total: jahre * netto - inv, kum: kum
    };
  }

  // Tausender immer mit typografischem Apostroph, unabhängig von den Sprachdaten des Browsers
  function zahl(v) {
    return chf.format(v).replace(/['\u02bc\u2019]/g, '\u2019');
  }
  function geld(v) {
    var t = 'CHF\u00a0' + zahl(Math.round(Math.abs(v)));
    return v < 0 ? '−' + t : t;
  }
  function amortText(a, jahre) {
    if (a === null) return 'nicht erreicht';
    if (a === 0) return 'sofort';
    if (a < 1) return Math.max(1, Math.round(a * 12)) + ' Monate';
    if (a > jahre) return 'mehr als ' + jahre + ' Jahre';
    return dec.format(a) + ' Jahre';
  }
  // Die Rollen stehen ausdrücklich im Markup: Auf dem Telefon ordnet CSS die Zeilen als Raster an,
  // die Tabelle bleibt für Hilfsmittel trotzdem eine Tabelle.
  function td(v) {
    return '<td role="cell"' + (v < 0 ? ' class="neg"' : '') + '>' + geld(v) + '</td>';
  }
  function zeile(cls, titel, zusatz, a, b) {
    return '<tr role="row"' + (cls ? ' class="' + cls + '"' : '') + '><th role="rowheader" scope="row">' + titel
      + (zusatz ? '<small>' + zusatz + '</small>' : '') + '</th>' + a + b + '</tr>';
  }

  function chart(v, z) {
    // Breite der Zeichenfläche = Breite der Spalte, damit die Beschriftung nie verkleinert wird
    var n = v.kum.length, W = Math.max(260, Math.min(640, Math.round(out.clientWidth || 560))), H = 220, L = 52, R = 8, T = 12, B = 30;
    var all = v.kum.concat(z.kum, [0]);
    var max = Math.max.apply(null, all), min = Math.min.apply(null, all);
    if (max === min) max = min + 1;
    var span = max - min, pad = span * 0.08;
    max += pad; min -= (min < 0 ? pad : 0);
    var y = function (val) { return T + (max - val) / (max - min) * (H - T - B); };
    var gw = (W - L - R) / n, bw = Math.min(22, gw * 0.32), eng = gw < 52;
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Kumulierter Netto-Nutzen pro Jahr, beide Szenarien">';
    var step = Math.pow(10, Math.floor(Math.log10(span / 4)));
    var mult = [1, 2, 2.5, 5, 10];
    for (var m = 0; m < mult.length; m++) if (span / (step * mult[m]) <= 5) { step *= mult[m]; break; }
    for (var g = Math.ceil(min / step) * step; g <= max; g += step) {
      s += '<line class="gl" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(g).toFixed(1) + '" y2="' + y(g).toFixed(1) + '"/>';
      s += '<text x="' + (L - 6) + '" y="' + (y(g) + 4).toFixed(1) + '" text-anchor="end">' + (g < 0 ? '−' : '') + zahl(Math.abs(g / 1000)) + 'k</text>';
    }
    for (var i = 0; i < n; i++) {
      var cx = L + gw * i + gw / 2;
      [[v.kum[i], 's1', -bw - 1], [z.kum[i], 's2', 1]].forEach(function (b) {
        var y0 = y(0), y1 = y(b[0]);
        s += '<rect class="' + b[1] + '" x="' + (cx + b[2]).toFixed(1) + '" y="' + Math.min(y0, y1).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(1, Math.abs(y1 - y0)).toFixed(1) + '"/>';
      });
      s += '<text x="' + cx.toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle">' + (i === 0 ? (eng ? '0' : 'Start') : (eng ? String(i) : 'Jahr ' + i)) + '</text>';
    }
    if (eng) s += '<text x="' + (L - 6) + '" y="' + (H - 10) + '" text-anchor="end">Jahr</text>';
    s += '<line class="axis" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '"/></svg>';
    return s;
  }

  function render() {
    var v = rechne('v'), z = rechne('z');
    var h = '';
    h += '<dl class="key"><div><dt>Amortisation, vorsichtig</dt><dd>' + amortText(v.amort, v.jahre) + '<small>zuversichtlich: ' + amortText(z.amort, z.jahre) + '</small></dd></div>';
    h += '<div><dt>Netto nach ' + v.jahre + ' Jahren, vorsichtig</dt><dd' + (v.total < 0 ? ' class="neg"' : '') + '>' + geld(v.total) + '<small>zuversichtlich: ' + geld(z.total) + '</small></dd></div></dl>';
    h += '<div class="table-wrap"><table role="table"><caption>Pro Jahr, nach Inbetriebnahme</caption><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Position</th><th role="columnheader" scope="col">Vorsichtig</th><th role="columnheader" scope="col">Zuversichtlich</th></tr></thead><tbody role="rowgroup">';
    h += zeile('info', 'Frei gewordene Stunden', 'zur Information', '<td role="cell">' + zahl(v.stunden) + '\u2009h</td>', '<td role="cell">' + zahl(z.stunden) + '\u2009h</td>');
    h += zeile('info', 'Zeitwert dieser Stunden', 'nicht automatisch Geld', td(v.zeitwert), td(z.zeitwert));
    h += zeile('', 'Kosteneinsparung', 'kostenwirksamer Anteil', td(v.einsparung), td(z.einsparung));
    h += zeile('info', 'Mehrumsatz', 'zur Information', td(v.umsatz), td(z.umsatz));
    h += zeile('', 'Mehrgewinn', 'Mehrumsatz × Deckungsbeitrag', td(v.mehrgewinn), td(z.mehrgewinn));
    h += zeile('', 'Betriebskosten', '', td(-v.betrieb), td(-z.betrieb));
    h += zeile('sum', 'Netto-Nutzen pro Jahr', '', td(v.netto), td(z.netto));
    h += '</tbody></table></div>';
    h += '<div class="chart"><div class="legend" aria-hidden="true"><span><i class="k1"></i>Vorsichtig</span><span><i class="k2"></i>Zuversichtlich</span></div>' + chart(v, z) + '</div>';
    h += '<p class="caveat">Kumulierter Netto-Nutzen: Start mit der Investition von ' + geld(v.inv) + ', danach jedes Jahr der Netto-Nutzen. Ohne Zins, Teuerung und Steuern. Eine Rechnung mit Ihren Annahmen, keine Zusage.</p>';
    out.innerHTML = h;
    clearTimeout(liveT);
    liveT = setTimeout(function () {
      if (live) live.textContent = 'Vorsichtig: Amortisation ' + amortText(v.amort, v.jahre) + ', netto nach ' + v.jahre + ' Jahren ' + geld(v.total) + '. Zuversichtlich: Amortisation ' + amortText(z.amort, z.jahre) + ', netto ' + geld(z.total) + '.';
    }, 700);
  }

  form.addEventListener('input', render);
  var breite = out.clientWidth, warten = 0;
  window.addEventListener('resize', function () {
    clearTimeout(warten);
    warten = setTimeout(function () { if (out.clientWidth !== breite) { breite = out.clientWidth; render(); } }, 150);
  });
  form.addEventListener('submit', function (e) { e.preventDefault(); render(); });
  var reset = document.getElementById('rechnerReset');
  if (reset) reset.addEventListener('click', function () { form.reset(); render(); });
  render();
})();
