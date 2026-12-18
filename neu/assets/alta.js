/* Alta Engineering AG, Website 2027: Navigation, Farbmodus, sanftes Einblenden. Ohne Abhaengigkeiten. */
(function () {
  var root = document.documentElement;

  // Farbmodus
  var tb = document.getElementById('themeBtn');
  function current() {
    var s = root.getAttribute('data-theme');
    if (s) return s;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function label() {
    if (!tb) return;
    var dark = current() === 'dark';
    tb.setAttribute('aria-label', dark ? 'Hellen Farbmodus verwenden' : 'Dunklen Farbmodus verwenden');
    tb.setAttribute('title', dark ? 'Heller Modus' : 'Dunkler Modus');
  }
  if (tb) {
    label();
    tb.addEventListener('click', function () {
      var next = current() === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('theme', next); } catch (e) {}
      label();
    });
  }

  // Untermenues (Disclosure-Muster)
  var subs = Array.prototype.slice.call(document.querySelectorAll('.nav .sub'));
  function closeAll(except) {
    subs.forEach(function (s) {
      if (s === except) return;
      var b = s.querySelector('button'), p = s.querySelector('.panel');
      b.setAttribute('aria-expanded', 'false'); p.classList.remove('open');
    });
  }
  subs.forEach(function (s) {
    var b = s.querySelector('button'), p = s.querySelector('.panel');
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = b.getAttribute('aria-expanded') !== 'true';
      closeAll(s);
      b.setAttribute('aria-expanded', String(open));
      p.classList.toggle('open', open);
    });
    s.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { b.setAttribute('aria-expanded', 'false'); p.classList.remove('open'); b.focus(); }
    });
    s.addEventListener('focusout', function (e) {
      if (!s.contains(e.relatedTarget) && window.innerWidth > 1180) { b.setAttribute('aria-expanded', 'false'); p.classList.remove('open'); }
    });
  });
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('.nav .sub')) closeAll(null);
  });

  // Mobiles Menue
  var burger = document.getElementById('burger'), nav = document.getElementById('nav');
  if (burger && nav) {
    burger.addEventListener('click', function () {
      var open = !nav.classList.contains('open');
      nav.classList.toggle('open', open);
      document.body.classList.toggle('nav-open', open);
      burger.setAttribute('aria-expanded', String(open));
      burger.setAttribute('aria-label', open ? 'Menü schliessen' : 'Menü öffnen');
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && nav.classList.contains('open')) { burger.click(); burger.focus(); }
    });
  }

  // Zeichnungen: Ist eine Zeichnung breiter als ihre Fläche, lässt sie sich seitlich verschieben.
  // Nur dann ist die Fläche mit der Tastatur erreichbar und für Hilfsmittel benannt.
  var flaechen = Array.prototype.slice.call(document.querySelectorAll('.zf'));
  function zeichnungenPruefen() {
    flaechen.forEach(function (f) {
      if (f.scrollWidth > f.clientWidth + 1) {
        var t = f.querySelector('title');
        f.setAttribute('tabindex', '0');
        f.setAttribute('role', 'group');
        f.setAttribute('aria-label', (t ? t.textContent : 'Zeichnung') + ', seitlich verschiebbar');
      } else if (f.hasAttribute('tabindex')) {
        f.removeAttribute('tabindex');
        f.removeAttribute('role');
        f.removeAttribute('aria-label');
      }
    });
  }
  if (flaechen.length) {
    zeichnungenPruefen();
    if (window.ResizeObserver) {
      var beobachter = new ResizeObserver(zeichnungenPruefen);
      flaechen.forEach(function (f) { beobachter.observe(f); });
    } else {
      window.addEventListener('resize', zeichnungenPruefen);
    }
  }

  // Jahr in der Fusszeile
  var yr = document.getElementById('yr');
  if (yr) yr.textContent = String(new Date().getFullYear());
})();
