// Kleine 3D-Darstellung ohne Bibliothek: Quader und Zylinder, gezeichnet als SVG.
// Alle Körper sind achsparallel und überschneiden sich nicht, darum lässt sich die Reihenfolge exakt bestimmen.
const B = (x, y, z, w, d, h, f = '') => ({ min: [x, y, z], max: [x + w, y + d, z + h], f });
// Zylinder: Mitte der Stirnfläche, Radius, Länge, Achse (0 = x, 1 = y, 2 = z)
const Z = (m, r, l, achse, f = '') => {
  const min = m.map((v, i) => (i === achse ? v : v - r)), max = m.map((v, i) => (i === achse ? v + l : v + r));
  return { min, max, f, rund: { m, r, l, achse } };
};

function flaechen(k) {
  const [x0, y0, z0] = k.min, [x1, y1, z1] = k.max;
  if (!k.rund) return [
    [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]], [[1, 0, 0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]], [[-1, 0, 0], [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]]],
    [[0, 1, 0], [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]], [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]]];
  const { m, r, l, achse } = k.rund, [u, v] = [0, 1, 2].filter((i) => i !== achse), n = 20;
  const punkt = (i, ende) => { const p = [...m], w = i / n * 2 * Math.PI; p[u] += r * Math.cos(w); p[v] += r * Math.sin(w); if (ende) p[achse] += l; return p; };
  const normal = (i) => { const p = [0, 0, 0], w = (i + .5) / n * 2 * Math.PI; p[u] = Math.cos(w); p[v] = Math.sin(w); return p; };
  const stirn = (e) => { const p = [0, 0, 0]; p[achse] = e ? 1 : -1; return [p, Array.from({ length: n }, (_, i) => punkt(i, e))]; };
  return [...Array.from({ length: n }, (_, i) => [normal(i), [punkt(i, 0), punkt(i + 1, 0), punkt(i + 1, 1), punkt(i, 1)], 'g']), stirn(0), stirn(1)];
}

function sortiere(ks, blick) {
  const vorne = (a, b) => [0, 1, 2].some((i) => (blick[i] > 0 ? a.min[i] >= b.max[i] - 1e-6 : a.max[i] <= b.min[i] + 1e-6));
  const hinter = ks.map((a) => ks.filter((b) => a !== b && vorne(a, b) && !vorne(b, a)));
  const fertig = [], gesehen = new Set();
  const besuche = (k) => { if (gesehen.has(k)) return; gesehen.add(k); hinter[ks.indexOf(k)].forEach(besuche); fertig.push(k); };
  ks.forEach(besuche);
  return fertig;
}

/** Zeichnet ein Modell. drehung in Grad. fest: gleicher Ausschnitt in jeder Drehung. */
export function modell(name, { drehung = -32, fest = false, marken = false } = {}) {
  const m = MODELLE[name] ?? MODELLE.gestell, a = drehung * Math.PI / 180, b = 27 * Math.PI / 180;
  const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
  const ks = m.koerper, mitte = [0, 1, 2].map((i) => (Math.min(...ks.map((k) => k.min[i])) + Math.max(...ks.map((k) => k.max[i]))) / 2);
  const pr = ([x, y, z]) => { const X = x - mitte[0], Y = y - mitte[1]; return [X * ca - Y * sa, (X * sa + Y * ca) * sb - (z - mitte[2]) * cb]; };
  const blick = [sa * cb, ca * cb, sb];
  let xs = [], ys = [];
  const pfade = sortiere(ks, blick).flatMap((k) => flaechen(k).filter(([n]) => n[0] * blick[0] + n[1] * blick[1] + n[2] * blick[2] > 1e-6).map(([n, ps, glatt = '']) => {
    const q = ps.map(pr); q.forEach(([x, y]) => { xs.push(x); ys.push(y); });
    const seite = n[2] > .55 ? 'o' : n[0] * ca - n[1] * sa < 0 ? 'l' : 'r';
    return `<path class="${seite}${k.f ? ` ${k.f}` : ''}${glatt ? ' g' : ''}" d="M${q.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}z"/>`;
  })).join('');
  let [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  if (fest) {
    const r = Math.hypot(...[0, 1].map((i) => Math.max(...ks.map((k) => k.max[i])) - mitte[i])), h = (Math.max(...ks.map((k) => k.max[2])) - mitte[2]) * cb;
    [x0, x1, y0, y1] = [-r, r, -h - r * sb, h + r * sb];
  }
  const rand = (x1 - x0) * .05, g = (x1 - x0) / 34;
  const punkte = marken ? (m.marken ?? []).map(([ort], i) => { const [x, y] = pr(ort); return `<g class="mk"><circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${g.toFixed(2)}"/><text x="${x.toFixed(2)}" y="${(y + g * .36).toFixed(2)}" font-size="${(g * 1.1).toFixed(2)}">${i + 1}</text></g>`; }).join('') : '';
  return `<svg class="modell" viewBox="${[x0 - rand, y0 - rand, x1 - x0 + 2 * rand, y1 - y0 + 2 * rand].map((v) => v.toFixed(2)).join(' ')}" aria-hidden="true">${pfade}${punkte}</svg>`;
}
export const markenText = (name) => (MODELLE[name]?.marken ?? []).map(([, t]) => t);

// ---------- Die Modelle
const stuetze = (x, f) => [B(x, .2, 0, 1.2, 1.2, 9, f), B(x, 6.6, 0, 1.2, 1.2, 9, f), B(x + .2, 1.4, 3, .8, 5.2, .9, f), B(x - .6, -.2, -.4, 2.4, 2, .4, f), B(x - .6, 6.2, -.4, 2.4, 2, .4, f)];
const bahn = (x, l, f) => [B(x, 0, 9, l, .8, 2, f), B(x, 7.2, 9, l, .8, 2, f), B(x, .8, 9.6, l, 6.4, .7, f ? `${f} d` : 'd')];
const reihe = (n, f) => Array.from({ length: n }, (_, i) => f(i)).flat();
const zaun = (x, y, l, achse, f) => {
  const q = (s, z, a, h) => (achse ? B(x, y + s, z, .4, a, h, f) : B(x + s, y, z, a, .4, h, f));
  return [q(0, 0, .7, 13), q(l - .7, 0, .7, 13), q(.7, 1, l - 1.4, .5), q(.7, 11.8, l - 1.4, .5), ...reihe(Math.floor((l - 2) / 1.3), (i) => q(1.5 + i * 1.3, 1.5, .25, 10.3))];
};
const stufen = (x0, z0, r) => reihe(8, (i) => B(r > 0 ? x0 + i * 1.5 : x0 - (i + 1) * 1.5, r > 0 ? .8 : 5, z0 + (i + 1) * 1.2, 1.5, 3.4, .35, 'a'));

const MODELLE = {
  foerderband: {
    koerper: [...bahn(0, 34), ...stuetze(3), ...stuetze(27), ...bahn(34, 22, 'a'), ...stuetze(38, 'a'), ...stuetze(51, 'a'), Z([57, .9, 10], 1.15, 6.2, 1, 'd'), B(10, 8.2, 6, 5, 3.2, 3), Z([15, 9.8, 7.5], 1.3, 3.4, 0),
      B(6, 2, 10.3, 5, 4, 3.4, 'k'), B(21, 2.4, 10.3, 4, 3.4, 4.4, 'k'), B(43, 2, 10.3, 5.5, 4, 3, 'k')],
    marken: [[[39, 8, 4.5], 'Abstützung 3, neue Lage'], [[52, 8, 4.5], 'Abstützung 4'], [[45, 0, 12], 'Verlängerung 3.5 m']],
  },
  schutzgitter: {
    koerper: [...zaun(0, 0, 30, 0), ...zaun(0, .4, 23.2, 1), ...zaun(29.6, .4, 23.2, 1), ...zaun(0, 23.6, 8, 0), ...zaun(8.2, 23.6, 6.6, 0, 'a'), ...zaun(15, 23.6, 6.6, 0, 'a'), ...zaun(21.8, 23.6, 8.2, 0),
      Z([11, 11, 0], 3, 2, 2), Z([11, 11, 2], 2, 5, 2, 'd'), B(9.8, 9.8, 7, 2.4, 2.4, 4, 'a'), B(12.2, 10.1, 9, 8, 1.8, 1.8, 'a'), B(18.6, 10.1, 6.6, 1.6, 1.8, 2.4), B(16.4, 8, 5.4, 6, 6, 1.2, 'd'), B(16, 7.4, 0, 7, 7, 1, 'k'), B(16.4, 7.8, 1, 6.2, 6.2, 2, 'k')],
    marken: [[[11.500, 24, 9], 'Wartungstür links'], [[18.300, 24, 9], 'Wartungstür rechts']],
  },
  ersatzteile: {
    koerper: [Z([2, 4, 3], 1.4, 5, 0), Z([7, 4, 3], 2.2, 2, 0, 'a'), Z([9, 4, 3], 1.4, 9, 0), Z([18, 4, 3], 1, 4, 0), Z([6, 15, 0], 4.6, 1.2, 2), Z([6, 15, 1.2], 2.4, 2.6, 2, 'a'),
      B(15, 11, 0, 9, 8, 1.2), B(15, 17.8, 1.2, 9, 1.2, 7, 'a'), B(19, 13.4, 1.2, 1, 4.4, 3.6), Z([30, 5, 0], 3, 5, 2), Z([30, 5, 5], 1.5, 3, 2, 'd'), B(28, 12.500, 0, 6, 6, 3), Z([31, 15.500, 3], 2, 1.5, 2, 'a')],
  },
  kran: {
    koerper: [B(0, 5, 0, 2, 2, 22), B(38, 5, 0, 2, 2, 22), B(-1.500, 3.500, -.6, 5, 5, .6, 'd'), B(36.500, 3.500, -.6, 5, 5, .6, 'd'), B(-1, 4, 22, 42, 4, .9, 'a'), B(-1, 5.600, 22.900, 42, .8, 4, 'a'), B(-1, 4, 26.900, 42, 4, .9, 'a'),
      B(17, 3, 27.800, 7, 6, 1.6), Z([18.500, 2.400, 28.600], 1, .6, 1, 'd'), Z([22.500, 2.400, 28.600], 1, .6, 1, 'd'), B(20, 9.200, 11, .5, .5, 18, 'd'), B(19, 8.500, 9, 2.500, 2, 2, 'd'), B(15, 6.500, 2, 10.500, 6, 7, 'k')],
    marken: [[[8, 8, 27], 'Träger, Nachweis für 5 t'], [[39, 7, 12], 'Stützenfuss']],
  },
  treppenturm: {
    koerper: [...[0, 1, 2].flatMap((e) => [...stufen(e % 2 ? 16 : 4, e * 9.95, e % 2 ? -1 : 1), B(e % 2 ? 0 : 16, .8, (e + 1) * 9.95 - .35, 4, 7.6, .5)]), ...[[-.4, 0], [19.600, 0], [-.4, 8.500], [19.600, 8.500]].map(([x, y]) => B(x, y, 0, .8, .7, 34)), B(.4, 0, 33, 19.200, .7, .8), B(.4, 8.500, 33, 19.200, .7, .8), B(-.4, .7, 33, .8, 7.800, .8), B(19.600, .7, 33, .8, 7.800, .8), B(-2, -1.500, -.8, 24, 12.200, .8, 'd')],
  },
  gestell: {
    koerper: [...[[0, 0], [20, 0], [0, 12], [20, 12]].flatMap(([x, y]) => [B(x, y, 1, 2, 2, 11), Z([x + 1, y + 1, 0], 1.2, 1, 2, 'd')]), B(2, .4, 3, 18, 1.2, 1.4), B(2, 12.400, 3, 18, 1.2, 1.4), B(.4, 2, 3, 1.2, 10, 1.4), B(20.400, 2, 3, 1.2, 10, 1.4), B(-.6, -.6, 12, 23.200, 15.200, 1.6, 'a'), B(3, 2, 13.600, 4, 9, 12), B(7, 4, 21, 7, 5, 4, 'a'), Z([11, 6.500, 17], 1.4, 4, 2, 'd'), B(9, 3, 13.600, 8, 7, 1.4, 'd')],
  },
  wanne: {
    koerper: [B(0, 0, 1.500, 26, 16, .7), B(0, 0, 2.200, 26, .7, 6, 'a'), B(0, 15.300, 2.200, 26, .7, 6, 'a'), B(0, .7, 2.200, .7, 14.600, 6, 'a'), B(25.300, .7, 2.200, .7, 14.600, 6, 'a'), ...[[2, 2], [22, 2], [2, 12], [22, 12]].map(([x, y]) => B(x, y, 0, 2, 2, 1.500, 'd')), B(5, 4, 2.200, 14, 8, 7), Z([8, 8, 9.200], 1.800, 6, 2, 'd'), Z([15, 8, 9.200], 1.200, 3, 2)],
  },
};
