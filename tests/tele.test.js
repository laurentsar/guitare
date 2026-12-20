/* Télévision : détection de l'appareil et déplacements à la télécommande.
   jsdom n'a pas de mise en page : data-r="gauche,haut,droite,bas". */
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const lire = f => fs.readFileSync(path.join(__dirname, '..', 'www', f), 'utf8');
let ok = 0, ko = 0;
function verifie(nom, obtenu, attendu) {
  if (obtenu === attendu) { console.log('  ✓ ' + nom); ok++; }
  else { console.log('  ✗ ' + nom + ' — obtenu ' + obtenu + ', attendu ' + attendu); ko++; }
}
console.log('\n— Détection —');
function tele(ua, points, natif) {
  const w = new JSDOM('', { runScripts: 'outside-only', url: 'http://localhost/', userAgent: ua }).window;
  Object.defineProperty(w.navigator, 'userAgent', { value: ua });
  Object.defineProperty(w.navigator, 'maxTouchPoints', { value: points });
  if (natif) w.Capacitor = { isNativePlatform: () => true };
  w.Store = { reglages: () => ({ modeTv: null }) };
  w.eval(lire('tv.js'));
  return w.Tv.actif();
}
verifie('Freebox Player POP', tele('Mozilla/5.0 (Linux; Android 10; Freebox Player POP Build/QTT8)', 0, true), true);
verifie('TV TCL (Percee TV)', tele('Mozilla/5.0 (Linux; Android 8.0.0; Percee TV Build/OTT1)', 0, true), true);
verifie('boîtier inconnu sans tactile', tele('Mozilla/5.0 (Linux; Android 11; XYZ Box)', 0, true), true);
verifie('téléphone', tele('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 5, true), false);
verifie('casque Quest', tele('Mozilla/5.0 (Linux; Android 12; Quest 3) OculusBrowser', 0, true), false);

console.log('\n— Télécommande —');
const b = (id, cls, r, tag = 'button') => `<${tag} id="${id}" class="${cls}" data-r="${r}">${tag === 'select' ? '<option>1</option><option>2</option>' : id}</${tag}>`;
const w = new JSDOM('<!DOCTYPE html><html class="tv"><body><main><section class="ecran actif">' +
  b('ret', 'retour', '100,10,200,40') + b('a', '', '100,60,300,100') + b('b', '', '320,60,500,100') + b('s', '', '100,120,300,160', 'select') + b('c', '', '100,180,300,220') +
  '</section></main><nav id="onglets">' + b('m1', 'actif', '6,60,62,108') + b('m2', '', '6,110,62,158') + '</nav></body></html>',
  { runScripts: 'outside-only', pretendToBeVisual: true }).window;
Object.defineProperty(w.HTMLElement.prototype, 'offsetParent', { get() { return this.parentNode; } });
w.HTMLElement.prototype.scrollIntoView = function () {};
w.HTMLElement.prototype.getBoundingClientRect = function () {
  const [l, t, r, bb] = (this.dataset.r || '0,0,0,0').split(',').map(Number);
  return { left: l, top: t, right: r, bottom: bb, width: r - l, height: bb - t };
};
w.eval(lire('dpad-nav.js'));
const d = w.document;
function va(id, touches) {
  if (id) d.getElementById(id).focus(); else d.activeElement.blur();
  touches.split('').forEach(c => d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',
    { key: { B: 'ArrowDown', H: 'ArrowUp', G: 'ArrowLeft', D: 'ArrowRight', O: 'Enter' }[c], bubbles: true, cancelable: true })));
  return d.activeElement.id;
}
verifie('premier élément utile : pas le bouton retour', w.DpadNav.premierContenu().id, 'a');
verifie('sans focus, une flèche en pose un', va(null, 'B') !== '', true);
verifie('gauche depuis le contenu -> menu', va('a', 'G'), 'm1');
verifie('haut/bas restent dans le menu', va('m1', 'BBB'), 'm2');
verifie('droite depuis le menu -> là où on était', (va('b', ''), va('m2', 'D')), 'b');
verifie('une liste déroulante ne retient plus les flèches', va('s', 'B'), 'c');
va('s', 'O');
verifie('OK ouvre la liste de choix', !!d.getElementById('dpadListe'), true);
console.log(`\n=== ${ok} réussis, ${ko} échoués ===`);
process.exit(ko ? 1 : 0);
