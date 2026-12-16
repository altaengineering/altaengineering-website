import { fuerDruck } from './speicher.js?v=4';
import { offerte } from './dokument.js?v=4';

const blatt = document.getElementById('blatt');
function zeige() {
  try {
    const { a, v, e } = fuerDruck(Number(location.hash.slice(1)));
    blatt.innerHTML = offerte(a, v, e);
    document.title = `Offerte ${a.nr} v${v.nr} (Demo)`;
  } catch (x) { blatt.textContent = x.message; }
}
document.getElementById('drucken').onclick = () => window.print();
window.addEventListener('hashchange', zeige);
zeige();
