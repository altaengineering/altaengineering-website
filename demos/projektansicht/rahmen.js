/* Rahmen der Demoseite: Tabs, Zurücksetzen, Hell und Dunkel wie die Website. */
(function () {
  'use strict';
  var app = document.getElementById('app'), root = document.documentElement;
  function farbe() { app.setAttribute('data-theme', root.getAttribute('data-theme') || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')); }
  farbe();
  new MutationObserver(farbe).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  var tabs = [['tab-demo', 'panel-demo'], ['tab-man', 'panel-man']];
  function waehle(id) {
    tabs.forEach(function (p) {
      var an = p[0] === id, b = document.getElementById(p[0]);
      b.setAttribute('aria-selected', an ? 'true' : 'false'); b.tabIndex = an ? 0 : -1;
      document.getElementById(p[1]).hidden = !an;
    });
  }
  tabs.forEach(function (p, i) {
    var b = document.getElementById(p[0]);
    b.addEventListener('click', function () { waehle(p[0]); });
    b.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      var o = tabs[1 - i][0]; waehle(o); document.getElementById(o).focus();
    });
  });
  document.getElementById('demo-reset').addEventListener('click', function () {
    if (!window.confirm('Demo auf den Ausgangszustand zurücksetzen?')) return;
    ["demo-kundenportal-projekte-v1","demo-kundenportal-projekte-rolle"].forEach(function (k) { try { window.localStorage.removeItem(k); } catch (e) { /* ohne Speicher */ } });
    window.location.href = window.location.pathname;
  });
})();
