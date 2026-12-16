// Läuft vor dem ersten Zeichnen, damit die Seite nicht kurz in der falschen Helligkeit aufblitzt.
// Derselbe Schlüssel wie auf der Website: Wer dort dunkel gewählt hat, sieht auch die Demo dunkel.
(function () {
  var t = null;
  try { t = localStorage.getItem('theme'); } catch (e) { /* ohne Speicher gilt die Systemeinstellung */ }
  if (t !== 'dark' && t !== 'light') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
})();
