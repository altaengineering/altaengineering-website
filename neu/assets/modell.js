// Drehbares Konstruktionsmodell als SVG, ohne Bibliothek.
// Nutzt die Modelle der Projektansicht-Demo (demos/projektansicht/modelle.js), damit es nur eine Quelle gibt.
//
// Markup:  <figure class="model" data-modell="kran" data-drehung="-32" data-marken="1">
//            <div class="model-stage"></div>
//            <input class="model-range" type="range" min="-180" max="180" aria-label="Modell drehen">
//            <ol class="model-notes"></ol>
//          </figure>
import { modell, markenText } from '../../demos/projektansicht/modelle.js';

const reduziert = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function aufbauen(fig) {
  const name = fig.dataset.modell || 'gestell';
  const marken = fig.dataset.marken === '1';
  const stage = fig.querySelector('.model-stage');
  const range = fig.querySelector('.model-range');
  const notes = fig.querySelector('.model-notes');
  const out = fig.querySelector('.model-deg');
  let winkel = Number(fig.dataset.drehung || -32);

  // Marken bleiben am Bildschirm gleich gross, unabhängig von der Breite des Modells:
  // Kreis 22 px, Ziffer 12 px. Das Modell rechnet in eigenen Einheiten, darum hier umrechnen.
  const MARKE = 22, ZIFFER = 12;
  const markenGroesse = () => {
    const svg = stage.querySelector('svg.modell');
    if (!svg || !marken) return;
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return;
    // Einheiten je Bildschirmpunkt. Das Modell wird eingepasst, massgebend ist darum die engere Richtung.
    const e = Math.max(svg.viewBox.baseVal.width / r.width, svg.viewBox.baseVal.height / r.height);
    svg.querySelectorAll('.mk').forEach((g) => {
      const kreis = g.querySelector('circle'), ziffer = g.querySelector('text');
      kreis.setAttribute('r', (MARKE / 2 * e).toFixed(2));
      ziffer.setAttribute('font-size', (ZIFFER * e).toFixed(2));
      ziffer.setAttribute('y', (Number(kreis.getAttribute('cy')) + ZIFFER * e * 0.36).toFixed(2));
    });
  };

  const zeichne = () => {
    stage.innerHTML = modell(name, { drehung: winkel, fest: true, marken });
    markenGroesse();
    if (range) range.value = String(Math.round(winkel));
    if (out) out.textContent = `${Math.round(((winkel % 360) + 360) % 360)}°`;
  };
  zeichne();

  if (marken && window.ResizeObserver) new ResizeObserver(markenGroesse).observe(stage);

  if (notes && marken && !notes.children.length) {
    notes.innerHTML = markenText(name).map((t) => `<li>${t.replace(/[<>&]/g, '')}</li>`).join('');
  }
  if (range) {
    range.addEventListener('input', () => { winkel = Number(range.value); stopp(); zeichne(); });
  }

  // Ziehen mit Maus, Stift oder Finger (nur waagrecht, damit Scrollen auf dem Handy bleibt)
  let start = null;
  stage.addEventListener('pointerdown', (e) => { start = { x: e.clientX, w: winkel }; stage.setPointerCapture(e.pointerId); stopp(); });
  stage.addEventListener('pointermove', (e) => {
    if (!start) return;
    winkel = start.w + (e.clientX - start.x) * 0.6;
    if (winkel > 180) winkel -= 360; if (winkel < -180) winkel += 360;
    zeichne();
  });
  const ende = () => { start = null; };
  stage.addEventListener('pointerup', ende);
  stage.addEventListener('pointercancel', ende);

  // Langsame Drehung als Hinweis, dass man drehen kann. Stoppt bei Interaktion, nie bei reduzierter Bewegung.
  let timer = null;
  function stopp() { if (timer) { clearInterval(timer); timer = null; } }
  if (!reduziert && fig.dataset.auto === '1') {
    let schritte = 0;
    timer = setInterval(() => { winkel += 0.5; schritte++; zeichne(); if (schritte > 120) stopp(); }, 40);
  }
}

document.querySelectorAll('figure.model').forEach(aufbauen);
