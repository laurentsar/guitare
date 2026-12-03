/* Vérifie la MUSIQUE, pas l'interface : fréquences, doigtés, tablatures.
 *
 * Une app de guitare qui affiche un mauvais doigté est pire qu'inutile — elle
 * fait apprendre une erreur. Ces contrôles tournent avant chaque build.
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');

// Hasard à graine fixe : la synthèse de la corde part d'un bruit aléatoire,
// et un tirage malchanceux faisait échouer un test audio environ une fois
// sur cent (détection à l'octave, extinction nylon/acier) — assez pour
// bloquer un build au hasard. Même suite de tirages à chaque exécution.
const MathTest = Object.create(Math);
let graine = 0x9e3779b9;
MathTest.random = () => {
  graine = (graine + 0x6D2B79F5) | 0;
  let t = Math.imul(graine ^ (graine >>> 15), 1 | graine);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const ctx = { console, Math: MathTest, Date, JSON, parseInt, parseFloat, isFinite, Object, Array, String, Number, Error, setTimeout, clearTimeout };
ctx.window = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);
/* AudioContext de test : on ne peut pas écouter dans un CI, mais on peut
 * MESURER. Le stub capture les buffers produits par la synthèse, qu'on passe
 * ensuite dans le détecteur de hauteur de l'accordeur : si la corde
 * synthétisée ne sonne pas juste, le test le dit. */
const buffersProduits = [];
function noeud() {
  return { connect: (n) => n, frequency: { value: 0 }, Q: { value: 0 }, gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} }, type: '' };
}
ctx.AudioContext = function () {
  this.sampleRate = 44100;
  this.currentTime = 0;
  this.state = 'running';
  this.destination = noeud();
  this.createGain = noeud;
  this.createBiquadFilter = noeud;
  this.createOscillator = () => Object.assign(noeud(), { start() {}, stop() {} });
  this.createBufferSource = () => {
    const n = noeud();
    n.start = () => {}; n.stop = () => {};
    // defineProperty, pas Object.assign : assign COPIE la valeur d'un
    // accesseur au lieu de l'accesseur lui-même, et le buffer n'était donc
    // jamais capturé.
    Object.defineProperty(n, 'buffer', { set(b) { buffersProduits.push(b); }, get() { return null; } });
    return n;
  };
  this.createBuffer = (canaux, n) => {
    const data = new Float32Array(n);
    return { length: n, getChannelData: () => data };
  };
  this.resume = () => {};
};

['theorie.js', 'accords.js', 'tablature.js', 'repertoire.js', 'chansons.js', 'morceaux.js', 'lecons.js', 'oreille.js', 'ecoute.js', 'illustrations.js', 'audio.js', 'manche.js', 'gammes.js', 'programme.js', 'entrainement.js']
  .forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'www', f), 'utf8'), ctx, { filename: f }));

const { Theorie, Accords, Morceaux, Lecons, Tablature, Ecoute, Illustrations, Audio5, Manche, Gammes, Programme, Entrainement } = ctx;

let ok = 0, ko = 0;
function verifie(nom, cond, detail) {
  if (cond) { console.log('  ✓ ' + nom); ok++; }
  else { console.log('  ✗ ' + nom + (detail ? ' — ' + detail : '')); ko++; }
}
const proche = (a, b, tol) => Math.abs(a - b) <= tol;

console.log('\n— Fréquences —');
verifie('La3 = 440 Hz', Theorie.freqDeMidi(69) === 440);
// Valeurs de référence d'un accordeur du commerce, à 0,01 Hz près.
const ATTENDU = { 6: 82.41, 5: 110.00, 4: 146.83, 3: 196.00, 2: 246.94, 1: 329.63 };
Object.keys(ATTENDU).forEach(n => {
  const f = Theorie.freqDeCase(Number(n), 0);
  verifie('corde ' + n + ' à vide = ' + ATTENDU[n] + ' Hz', proche(f, ATTENDU[n], 0.01), f.toFixed(3));
});
verifie('une octave double la fréquence', proche(Theorie.freqDeCase(6, 12), 2 * Theorie.freqDeCase(6, 0), 0.001));
verifie('12 cases = 1200 centièmes', proche(Theorie.cents(Theorie.freqDeCase(5, 12), Theorie.freqDeCase(5, 0)), 1200, 0.001));

console.log('\n— Accordeur : quelle corde vise-t-on —');
verifie('82,41 Hz → corde 6 juste', (() => {
  const r = Theorie.cordeLaPlusProche(82.41);
  return r && r.corde === 6 && Math.abs(r.cents) < 1;
})());
verifie('330 Hz → corde 1', (Theorie.cordeLaPlusProche(330) || {}).corde === 1);
verifie('une note à mi-chemin entre deux cordes est refusée', Theorie.cordeLaPlusProche(95) === null,
        JSON.stringify(Theorie.cordeLaPlusProche(95)));

console.log('\n— Détection de hauteur sur signal connu —');
[82.41, 110, 196, 246.94, 329.63].forEach(f => {
  const sr = 44100, n = 4096, buf = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // Fondamentale + deux harmoniques : une corde réelle n'est jamais une
    // sinusoïde pure, et c'est là que les détecteurs naïfs se trompent d'octave.
    buf[i] = 0.5 * Math.sin(2 * Math.PI * f * i / sr)
           + 0.25 * Math.sin(2 * Math.PI * 2 * f * i / sr)
           + 0.12 * Math.sin(2 * Math.PI * 3 * f * i / sr);
  }
  const r = Ecoute.detecter(buf, sr);
  verifie(f + ' Hz détecté à moins de 2 centièmes',
          r && Math.abs(Theorie.cents(r.freq, f)) < 2, r ? r.freq.toFixed(2) : 'rien');
});
verifie('le silence ne renvoie rien', Ecoute.detecter(new Float32Array(4096), 44100) === null);

console.log('\n— Accords —');
const ATTENDU_NOTES = {
  Em: ['Mi', 'Sol', 'Si'], Am: ['La', 'Do', 'Mi'], C: ['Do', 'Mi', 'Sol'],
  G: ['Sol', 'Si', 'Ré'], D: ['Ré', 'Fa♯', 'La'], E: ['Mi', 'Sol♯', 'Si'],
  A: ['La', 'Do♯', 'Mi'], Dm: ['Ré', 'Fa', 'La'], F: ['Fa', 'La', 'Do']
};
Object.keys(ATTENDU_NOTES).forEach(id => {
  const notes = [...new Set(Accords.notes(Accords.get(id)))].sort();
  const attendu = [...ATTENDU_NOTES[id]].sort();
  verifie(id + ' contient exactement ' + ATTENDU_NOTES[id].join('-'),
          JSON.stringify(notes) === JSON.stringify(attendu), notes.join(','));
});
verifie('tous les accords ont 6 frettes et 6 doigts',
        Accords.tous().every(a => a.frettes.length === 6 && (!a.doigts || a.doigts.length === 6)));
verifie('aucun accord ne demande plus de 4 doigts',
        Accords.tous().every(a => {
          if (a.barre) return true;   // le barré compte pour un seul doigt
          return a.frettes.filter(f => f > 0).length <= 4;
        }), Accords.tous().filter(a => !a.barre && a.frettes.filter(f => f > 0).length > 4).map(a => a.id).join(','));
verifie('l’écart de cases reste jouable (≤ 3 cases)',
        Accords.tous().every(a => {
          const f = a.frettes.filter(x => x > 0);
          return !f.length || (Math.max(...f) - Math.min(...f)) <= 3;
        }));
verifie('un diagramme est produit pour chaque accord',
        Accords.tous().every(a => Accords.svg(a).indexOf('<svg') === 0));

console.log('\n— Morceaux —');
Morceaux.tous().forEach(p => {
  verifie(p.id + ' : chaque note correspond à sa corde/case',
          p.notes.every(n => !n.midi || n.midi === Theorie.midiDeCase(n.corde, n.frette)));
  // Le répertoire Mutopia monte parfois plus haut, et c'est voulu : il est
  // contrôlé à part plus bas. Ici, les morceaux écrits pour l'app.
  // Un exercice qui annonce sa position (Ve position…) reste dans ses quatre
  // cases ; les autres morceaux écrits pour l'app, en première position.
  if (p.position) verifie(p.id + ' : cordes à vide ou cases ' + p.position + ' à ' + (p.position + 3),
          p.notes.every(n => n.frette === 0 || (n.frette >= p.position && n.frette <= p.position + 3)));
  // Chansons : chaque note suit la forme de son accord (vérifié plus bas) ;
  // les power chords du rock montent jusqu'à la case 6.
  else if (p.chanson) verifie(p.id + ' : formes d’accords, rien au-delà de la case 7', p.notes.every(n => n.frette <= 7));
  // TikTok : relevé tel quel de la vidéo, qui peut monter le long du manche.
  else if (p.categorie === 'tiktok') verifie(p.id + ' : relevé de la vidéo, rien au-delà de la case 15', p.notes.every(n => n.frette >= 0 && n.frette <= 15));
  // Accompagnement du riff en La : La 5 à vide, Ré 5 en Ve position (case 7 au plus).
  else if (p.id === 'ent-accomp-riff-2') verifie(p.id + ' : La 5 à vide, Ré 5 en Ve position, rien au-delà de la case 7', p.notes.every(n => n.frette <= 7));
  else if (!p.source) verifie(p.id + ' : rien au-delà de la 5e case (première position)',
          p.notes.every(n => n.frette >= 0 && n.frette <= 5),
          p.notes.filter(n => n.frette > 5).map(n => n.frette).join(','));
  verifie(p.id + ' : durées et temps positifs',
          p.notes.every(n => n.duree > 0 && n.temps >= 0));
});
verifie('Ode à la joie commence bien par mi-mi-fa-sol',
        Morceaux.get('ode-joie').notes.slice(0, 4).map(n => Theorie.nom(n.midi)).join(' ') === 'Mi4 Mi4 Fa4 Sol4');
verifie('l’étude en Mi mineur alterne p-i-m-a',
        Morceaux.get('etude-mim').notes.slice(0, 4).map(n => n.main).join('') === 'pima');

{
  const z = Morceaux.get('zombie');
  verifie('Zombie : grille Em-Cmaj7-G-D, une mesure chacun',
          [0, 4, 8, 12].map((t) => z.notes.find((n) => n.temps === t).accord).join('-') === 'Em-Cmaj7-G-D');
  verifie('Zombie : 16 mesures', Tablature.duree_totale(z) === 64);
  verifie('Zombie : chaque case pressée a son doigt de main gauche',
          z.notes.every((n) => (n.frette === 0) === !n.doigt));
  verifie('Zombie : chaque note a son doigt de main droite', z.notes.every((n) => /^[pima]$/.test(n.main)));
  verifie('Zombie : jamais deux notes sur la même corde au même instant', (() => {
    const par = {};
    z.notes.forEach((n) => { (par[n.temps] = par[n.temps] || []).push(n.corde); });
    return Object.values(par).every((c) => new Set(c).size === c.length);
  })());
  verifie('Zombie : doigtés cohérents (Cmaj7 garde le majeur de Em sur la 4e corde)', (() => {
    const [em, c] = z.mains.gauche;
    return em.frettes[3] === c.frettes[3] && em.doigts[3] === 2 && c.doigts[3] === 2;
  })());
}

{
  const debutants = ['trois-cordes', 'hot-cross-buns', 'mary-agneau', 'saints', 'joyeux-anniversaire', 'jingle-bells'];
  verifie('grand débutant : 6 morceaux présents', debutants.every((id) => Morceaux.get(id)));
  verifie('grand débutant : trois cordes aiguës, rien au-delà de la case 3',
          debutants.every((id) => Morceaux.get(id).notes.every((n) => n.corde <= 3 && n.frette <= 3)));
  verifie('« Trois cordes à vide » : aucune case pressée', Morceaux.get('trois-cordes').notes.every((n) => n.frette === 0));
  verifie('grand débutant : un doigt par case (case = doigt), main droite i-m alternée',
          debutants.every((id) => Morceaux.get(id).notes.every((n, i) =>
            (n.frette === 0 ? !n.doigt : n.doigt === n.frette) && n.main === (i % 2 ? 'm' : 'i'))));
  verifie('grand débutant : chaque morceau finit sur une barre de mesure',
          debutants.every((id) => { const p = Morceaux.get(id); return Tablature.duree_totale(p) % Tablature.noiresParMesure(p) === 0; }));
  verifie('grand débutant : aucune note ne déborde sur la mesure suivante',
          debutants.every((id) => { const p = Morceaux.get(id), m = Tablature.noiresParMesure(p);
            return p.notes.every((n) => Math.floor(n.temps / m) === Math.floor((n.temps + n.duree - 1e-6) / m)); }));
  verifie('Saints : la phrase commence après un temps de silence', Morceaux.get('saints').notes[0].temps === 1);
  verifie('Joyeux anniversaire : levée au 3e temps, Sol Sol La Sol Do Si',
          Morceaux.get('joyeux-anniversaire').notes[0].temps === 2 &&
          Morceaux.get('joyeux-anniversaire').notes.slice(0, 6).map((n) => Theorie.nom(n.midi)).join(' ') === 'Sol3 Sol3 La3 Sol3 Do4 Si3');
  verifie('mélodies : le doigt de main gauche est noté (Au clair : Ré = annulaire)',
          Morceaux.get('au-clair').notes[3].doigt === 3);
}

console.log('\n— Consignes des mains —');
{
  const re = Tablature.consigne([{ corde: 2, frette: 3, doigt: 3, main: 'm', midi: 62 }]);
  verifie('Ré : annulaire, 2e corde, case 3', /Pose l’annulaire \(doigt 3\) sur la 2e corde \(Si\), case 3/.test(re.gauche[0].texte), re.gauche[0].texte);
  verifie('Ré : le majeur pince la 2e corde', /^Le majeur \(m\) pince la 2e corde/.test(re.droite[0].texte), re.droite[0].texte);
  verifie('corde à vide : aucun doigt', /^Aucun doigt sur la 1re corde \(Mi aigu, la plus fine\)/.test(Tablature.consigne([{ corde: 1, frette: 0, midi: 64 }]).gauche[0].texte));
  verifie('sans doigt noté : un doigt par case, pouce sur les graves', (() => {
    const c = Tablature.consigne([{ corde: 5, frette: 2 }]);
    return c.gauche[0].doigt === 2 && c.droite[0].main === 'p';
  })());
  verifie('au-delà de la case 4 sans doigt noté : laissé au choix', Tablature.consigne([{ corde: 1, frette: 7 }]).gauche[0].doigt === 0);
  const acc = Tablature.consigne(Morceaux.get('zombie').notes.filter((n) => n.temps === 4 * 8 + 1));
  verifie('accord plaqué : trois cordes, pincées ensemble', acc.gauche.length === 3 && /en même temps/.test(acc.droite[acc.droite.length - 1].texte));
  verifie('chaque note de chaque morceau a une consigne',
          Morceaux.tous().every((p) => p.notes.every((n) => { const c = Tablature.consigne([n]); return c.gauche[0].texte && c.droite[0].texte; })));
}

console.log('\n— Dessin des deux mains —');
{
  const re = Illustrations.deuxMains(Tablature.consigne([{ corde: 2, frette: 3, doigt: 3, main: 'm', midi: 62 }]));
  verifie('Ré : un doigt gauche (3) et un doigt droit (m) dessinés',
          (re.match(/sch-bout-cerne sch-doigt-3/g) || []).length === 1 && (re.match(/sch-bout-cerne sch-droite/g) || []).length === 1);
  verifie('Ré : la 2e corde est surlignée, et elle seule', (re.match(/class="sch-corde-jouee"/g) || []).length === 1);
  verifie('Ré : étiquette « annulaire (3) · 2e corde · case 3 »', re.indexOf('annulaire (3) · 2e corde · case 3') !== -1);
  const vide = Illustrations.deuxMains(Tablature.consigne([{ corde: 1, frette: 0, main: 'i', midi: 64 }]));
  verifie('corde à vide : aucun doigt gauche, anneau au sillet', !/sch-doigt-[1-4]"/.test(vide) && /sch-vide-jouee/.test(vide));
  const c = Tablature.consigne([{ corde: 3, frette: 0, main: 'i' }, { corde: 2, frette: 0, main: 'm' }, { corde: 1, frette: 0, main: 'a' }]);
  c.accord = 'Em'; c.tenus = [{ corde: 5, frette: 2, doigt: 1 }, { corde: 4, frette: 2, doigt: 2 }];
  const em = Illustrations.deuxMains(c);
  verifie('accord tenu : les deux doigts de Em dessinés, trois doigts droits',
          /sch-bout-cerne sch-doigt-1/.test(em) && /sch-bout-cerne sch-doigt-2/.test(em) && (em.match(/sch-bout-cerne sch-droite/g) || []).length === 3);
}

console.log('\n— Apprendre pas à pas —');
{
  const nb = (p) => Math.ceil(Tablature.duree_totale(p) / Tablature.noiresParMesure(p));
  const mary = Morceaux.get('mary-agneau'), em = Morceaux.etapes(mary, nb(mary));
  verifie('Mary : cordes de référence, écoute, note par note, 2 × 4 mesures, tout lent, vitesse, seul',
          em.map((e) => e.action.type).join(',') === 'reference,section,guide,section,section,section,section,section', em.map((e) => e.titre).join(' | '));
  verifie('Mary : les phrases couvrent les mesures 1-4 et 5-8', em[3].action.de === 1 && em[3].action.a === 4 && em[4].action.de === 5 && em[4].action.a === 8);
  verifie('étapes de travail : 60 % en boucle', em[3].action.pct === 60 && em[3].action.boucle);
  verifie('dernière étape : guitare muette, clic, 100 %', em[em.length - 1].action.muet && em[em.length - 1].action.clic && em[em.length - 1].action.pct === 100);
  const z = Morceaux.get('zombie'), ez = Morceaux.etapes(z, nb(z));
  verifie('Zombie : accords, passages, couplet, refrain', /4 accords/.test(ez[2].titre) && /Em → Cmaj7 → G → D → Em/.test(ez[3].texte) &&
          ez.some((e) => /Couplet/.test(e.titre) && e.action.de === 1 && e.action.a === 4) && ez.some((e) => /Refrain/.test(e.titre) && e.action.de === 9));
  const malDecoupes = Morceaux.tous().filter((p) => {
    const n = nb(p), d = Morceaux.decouper(p, n), e = Morceaux.etapes(p, n);
    const vues = [];
    d.forEach((x) => { for (let m = x.de; m <= x.a; m++) vues.push(m); });
    const couvert = vues.length === n && vues.every((m, k) => m === k + 1);
    const tailles = d.every((x) => x.a - x.de + 1 <= 8);
    const etapesOk = e.length >= 6 && e.every((x) => x.titre && x.texte && x.bouton) &&
      d.filter((x) => !x.identique).every((x) => e.some((y) => y.partie && y.de === x.de && y.a === x.a)) &&
      !d.filter((x) => x.identique).some((x) => e.some((y) => y.partie && y.de === x.de));
    return !(couvert && tailles && etapesOk);
  });
  verifie('chaque morceau : découpé en parties de 8 mesures au plus, chaque mesure une fois, une étape par partie nouvelle', malDecoupes.length === 0,
          malDecoupes.slice(0, 5).map((p) => p.id).join(','));
  const dz = Morceaux.decouper(z, nb(z));
  verifie('Zombie : la grille qui revient est reconnue (mesures 5-8 = couplet, 13-16 = refrain), pas réapprise',
          dz.length === 4 && dz[1].identique === 1 && dz[3].identique === 3 && !Morceaux.etapes(z, nb(z)).some((e) => e.partie && e.de === 5), JSON.stringify(dz));
  const dj = Morceaux.decouper(Morceaux.get('ch-je-l-aime-a-mourir'), 20);
  verifie('partie écrite trop longue (couplet de 16 mesures) : redécoupée en phrases de 4, les reprises reconnues',
          dj.filter((x) => /^Couplet \(\d\/4\)/.test(x.titre)).length === 4 && dj[2].identique === 1 && dj[3].identique === 2, dj.map((x) => x.titre + (x.identique ? '=' + x.identique : '')).join(' | '));
  const car = Morceaux.get('carulli-andantino'), ec = Morceaux.etapes(car, nb(car));
  const ordre = ec.filter((e) => e.partie || e.chaine).map((e) => (e.chaine ? 'enchaîne ' : 'partie ') + e.de + '-' + e.a).join(', ');
  verifie('apprendre par chaînage : partie 1, partie 2, enchaîne 1-2, partie 3, enchaîne 1-3 (jusqu’au bout de sa reprise)…',
          ordre === 'partie 1-4, partie 5-8, enchaîne 1-8, partie 9-10, enchaîne 1-12, partie 13-16', ordre);
  const ap = Morceaux.get('ch-en-apesanteur'), dap = Morceaux.decouper(ap, nb(ap));
  verifie('En apesanteur : couplet Am C D7 F appris une fois puis repris, refrain idem (moitiés identiques coupées)',
          dap.map((x) => x.de + '-' + x.a + (x.identique ? '=' + x.identique : '')).join(' ') === '1-4 5-8=1 9-12 13-16=3', JSON.stringify(dap));
  const cy = Morceaux.decouper(Morceaux.get('ch-come-as-you-are'), 20);
  verifie('Come As You Are : le couplet se réduit à un bloc de 2 mesures (Mi m – Ré) joué 4 fois', cy[0].de === 1 && cy[0].a === 2 && cy.slice(1, 4).every((x) => x.identique === 1), JSON.stringify(cy.slice(0, 4)));
  verifie('reprise sans nom : elle porte le nom de la partie qu’elle répète', Morceaux.decouper(z, nb(z))[1].titre === 'Couplet : l’arpège (reprise)');
  verifie('répétitions : 3 tours visés par étape de partie et d’enchaînement (60 %, puis 70 %)',
          ec.filter((e) => e.partie).every((e) => e.action.objectif === 3 && e.action.pct === 60) && ec.filter((e) => e.chaine).every((e) => e.action.objectif === 3 && e.action.pct === 70));
  const me = Morceaux.get('menuet-sol'), cm = Morceaux.etapes(me, nb(me)).filter((e) => e.chaine);
  verifie('morceau long : la chaîne repart de la partie d’avant au-delà de 16 mesures', cm.every((e) => e.a - e.de + 1 <= 16) && cm.some((e) => e.de > 1), cm.map((e) => e.de + '-' + e.a).join(' '));
}

console.log('\n— Doigtés de tous les morceaux —');
{
  const tous = Morceaux.tous();
  verifie('chaque note de chaque morceau : doigt gauche (si case pressée) et doigt droit',
          tous.every((p) => p.notes.every((n) => (n.frette === 0 || (n.doigt >= 1 && n.doigt <= 4)) && /^[pima]$/.test(n.main))),
          tous.filter((p) => p.notes.some((n) => (n.frette > 0 && !(n.doigt >= 1 && n.doigt <= 4)) || !/^[pima]$/.test(n.main))).map((p) => p.id).join(','));
  // Doigtés CALCULÉS seulement : un accord de la bibliothèque peut croiser les
  // doigts d'une corde éloignée à l'autre (Gmaj7 : majeur case 3 sur la 6e,
  // annulaire case 2 sur la 1re), et c'est voulu.
  verifie('doigtés calculés : dans un accord, une case plus haute ne prend jamais un doigt plus bas', tous.every((p) => {
    const par = {};
    p.notes.forEach((n) => { if (n.frette > 0 && !n.accord) (par[n.temps] = par[n.temps] || []).push(n); });
    return Object.values(par).every((g) => g.every((a) => g.every((b) => !(b.frette > a.frette && b.doigt < a.doigt))));
  }));
  verifie('main droite : la basse d’un accord (corde 4 à 6) est au pouce', tous.filter((p) => p.source).every((p) => {
    const par = {};
    p.notes.forEach((n) => (par[n.temps] = par[n.temps] || []).push(n));
    return Object.values(par).every((g) => { const b = g.reduce((x, y) => (y.corde > x.corde ? y : x)); return g.length < 2 || b.corde < 4 || b.main === 'p'; });
  }));
  const valse = Morceaux.get('carulli-valse-11').notes;
  verifie('répertoire : un doigt par case en première position (Carulli, case 2 = majeur)', valse.filter((n) => n.frette === 2).every((n) => n.doigt === 2));
  verifie('études d’arpèges : accords nommés et position des mains', ['etude-mim', 'etude-lam'].every((id) => {
    const p = Morceaux.get(id);
    return p.mains && p.mains.gauche.length === 3 && p.notes.every((n) => n.accord) && /index|majeur|annulaire/.test(p.mains.gauche[0].consigne);
  }));
  const faciles = ['basses-pouce', 'premieres-notes', 'old-macdonald', 'london-bridge', 'yankee-doodle', 'row-your-boat', 'michael-row'];
  verifie('7 nouvelles mélodies faciles, niveaux 1-2, case 3 au plus', faciles.every((id) => { const p = Morceaux.get(id); return p && p.niveau <= 2 && p.notes.every((n) => n.frette <= 3); }));
  verifie('« Les basses au pouce » : cordes 4 à 6 à vide, au pouce', Morceaux.get('basses-pouce').notes.every((n) => n.corde >= 4 && n.frette === 0 && n.main === 'p'));
  verifie('nouvelles mélodies : mesures complètes, aucune note à cheval', faciles.every((id) => {
    const p = Morceaux.get(id), m = Tablature.noiresParMesure(p);
    return Tablature.duree_totale(p) % m === 0 && p.notes.every((n) => Math.floor(n.temps / m + 1e-9) === Math.floor((n.temps + n.duree) / m - 1e-9));
  }));
  verifie('niveaux 1 à 3 : au moins 35 morceaux', tous.filter((p) => p.niveau <= 3).length >= 35, tous.filter((p) => p.niveau <= 3).length);
}

console.log('\n— Travailler les accords —');
{
  const ex = Morceaux.tous().filter((p) => p.categorie === 'accords');
  verifie('14 exercices d’accords', ex.length === 14, ex.map((p) => p.id).join(','));
  verifie('chaque note d’un exercice appartient à l’accord en cours (même case que la bibliothèque)',
          ex.every((p) => p.notes.every((n) => Accords.get(n.accord).frettes[n.corde - 1] === n.frette)));
  verifie('jamais une corde étouffée jouée', ex.every((p) => p.notes.every((n) => Accords.get(n.accord).frettes[n.corde - 1] >= 0)));
  verifie('doigts de la main gauche = ceux du diagramme de l’accord',
          ex.every((p) => p.notes.every((n) => n.frette === 0 || n.doigt === Accords.get(n.accord).doigts[n.corde - 1])));
  // Une mesure porte un accord, ou deux (« F|G », 2 temps chacun).
  verifie('un accord par demi-mesure : les notes de chaque moitié de mesure viennent du même accord', ex.every((p) => {
    const par = {};
    p.notes.forEach((n) => { const m = Math.floor(n.temps / 2); (par[m] = par[m] || new Set()).add(n.accord); });
    return Object.values(par).every((x) => x.size === 1);
  }));
  verifie('balayé : toutes les cordes jouables de l’accord, au pouce', (() => {
    const p = Morceaux.get('acc-em-am'), t0 = p.notes.filter((n) => n.temps === 0);
    return t0.length === 6 && t0.every((n) => n.main === 'p');
  })());
  verifie('balayé sur Ré : seulement les 4 cordes jouables', Morceaux.get('acc-d-a').notes.filter((n) => n.temps === 0).length === 4);
  verifie('paliers = sections qui couvrent un tour de grille chacun', ex.every((p) => p.sections.length >= 1 && p.sections.every((s) => s.a >= s.de)));
  verifie('blues en La : 12 mesures par grille', Morceaux.get('acc-blues-la').sections[0].a === 12);
  verifie('revue : les 23 accords, dans l’ordre d’apprentissage', Morceaux.get('acc-revue').mains.gauche.length === 23);
  verifie('consigne de chaque accord rédigée (doigts, cases, cordes à vide ou muettes)',
          ex.every((p) => p.mains.gauche.every((a) => /case \d sur la/.test(a.consigne) || /vide/.test(a.consigne))));
  verifie('barré : la consigne le dit', /Barré : l’index couche/.test(Morceaux.get('acc-barre').mains.gauche.find((a) => a.id === 'F').consigne));
  verifie('pas à pas : une étape par palier', (() => {
    const p = Morceaux.get('acc-g-c-d'), e = Morceaux.etapes(p, 20);
    return e.filter((x) => /^Palier/.test(x.titre)).length === 3 && /G → C → D → G/.test(e[3].texte);
  })());
}

console.log('\n— Entraînement (tablatures du cours) —');
{
  const v3 = Morceaux.get('ent-v-0303').notes, v1 = Morceaux.get('ent-v-0101').notes;
  verifie('0 3 0 3 : à vide puis case VII au 3e doigt, pouce buté', v3.slice(0, 4).map((n) => n.frette).join() === '0,7,0,7' &&
          v3.filter((n) => n.frette).every((n) => n.frette === 7 && n.doigt === 3) && v3.every((n) => n.main === 'p'));
  verifie('0 1 0 1 : case V au 1er doigt', v1.filter((n) => n.frette).every((n) => n.frette === 5 && n.doigt === 1));
  const chemin = (notes) => notes.map((n) => n.corde).filter((c, i, a) => i === 0 || c !== a[i - 1]).join('');
  verifie('chemin de la 6e à la 2e corde et retour à la 6e', chemin(v3) === '654323456' && chemin(Morceaux.get('ent-pouce-bute-4').notes) === '654323456');
  verifie('pouce buté 4 fois : quatre attaques par corde', Morceaux.get('ent-pouce-bute-4').notes.length === 36);
  verifie('nom des cordes : 6 → 1 puis 1 → 6, à vide', chemin(Morceaux.get('ent-noms-cordes').notes) === '654321123456'.replace('11', '1') &&
          Morceaux.get('ent-noms-cordes').notes.every((n) => n.frette === 0));
  const r2 = Morceaux.get('ent-riff-la-2'), r1 = Morceaux.get('ent-riff-la-1');
  const nom = (n) => ['do', 'do#', 're', 're#', 'mi', 'fa', 'fa#', 'sol', 'sol#', 'la', 'la#', 'si'][n.midi % 12];
  verifie('riff n° 2 : La La Do Ré ×4, Ré Ré Fa Sol ×2, La La Do Ré ×2, La grave (audio du cours)', r2 &&
          r2.notes.map(nom).join(' ') === [].concat(Array(4).fill('la la do re'), Array(2).fill('re re fa sol'), Array(2).fill('la la do re'), ['la']).join(' ') &&
          r2.notes[0].midi === 45 && r2.notes[r2.notes.length - 1].midi === 45);
  verifie('riffs en La : Ve position, 1er doigt case V, 3e (n° 1) ou 4e (n° 2) doigt, pouce', [r1, r2].every((r, k) =>
          r.notes.every((n) => n.main === 'p' && (n.frette === 5 ? n.doigt === 1 : n.frette === 7 + k && n.doigt === 3 + k))) && Tablature.duree_totale(r1) === 36);
  verifie('1 3 1 3, 0 4 0 4, 1 4 1 4 : même chemin que 0 3 0 3', ['ent-v-1313', 'ent-v-0404', 'ent-v-1414'].every((id) => chemin(Morceaux.get(id).notes) === '654323456') &&
          Morceaux.get('ent-v-1414').notes.slice(0, 4).map((n) => n.frette).join() === '5,8,5,8');
  verifie('chaque exercice du travail récurrent qui renvoie à une tablature la trouve', Entrainement.tous().concat(Entrainement.idees(), Entrainement.facultatifs()).every((e) => !e.morceau || Morceaux.get(e.morceau)));
  verifie('idées de l’app : à part, marquées, hors du travail du jour', Entrainement.idees().length === 3 && Entrainement.idees().every((e) => e.etat === 'idee' && Entrainement.tous().indexOf(e) === -1) &&
          Entrainement.tous().every((e) => e.etat !== 'idee'));
  const rf3 = Entrainement.tous().find((e) => e.id === 'riff-la-3'), rf2 = Entrainement.tous().find((e) => e.id === 'riff-la-2');
  verifie('riff n° 3 à continuer (consignes de Françoise, tablature en attente de l’audio), riff n° 2 à continuer', rf3 && rf3.etat === 'continuer' && /inverse les 3 notes du riff n° 1/.test(rf3.consignes.join(' ')) && !rf3.morceau && rf2.etat === 'continuer' &&
          !/n° 3/.test(Morceaux.get('ent-riff-la-3').titre));
  const v02 = Morceaux.get('ent-v-0202');
  verifie('0 2 0 2 (à continuer), 2e doigt case VI, même chemin que 0 3 0 3', Entrainement.tous().some((e) => e.id === 'v-0202' && e.etat === 'continuer') &&
          v02 && v02.notes.slice(0, 4).map((n) => n.frette).join() === '0,6,0,6' && v02.notes.filter((n) => n.frette).every((n) => n.doigt === 2));
  const nv = Morceaux.get('ent-notes-v'), ex = Entrainement.tous().find((e) => e.id === 'notes-v');
  verifie('dernier mail : les notes en Ve position (nouveau), Do Ré Mi Fa Sol Fa Mi Ré Do, 4, 3, 2 puis 1 fois', ex && ex.etat === 'nouveau' && ex.variantes.length === 4 && ex.quiz.length === 5 &&
          nv.notes.slice(0, 9).map(nom).join(' ') === 'do do do do re re re re mi' && nv.notes.length === 90 &&
          nv.notes.slice(-9).map(nom).join(' ') === 'do re mi fa sol fa mi re do' && Tablature.duree_totale(nv) === 96 &&
          nv.notes.every((n) => n.frette >= 5 && n.frette <= 8 && n.doigt === n.frette - 4) && [36, 64, 84].every((t) => nv.notes.some((n) => n.temps === t && nom(n) === 'do')));
  verifie('travail du jour = le dernier mail ; les semaines précédentes en révision facultative', Entrainement.tous().length === 17 &&
          Entrainement.facultatifs().map((e) => e.id).join() === 'sd-pouce-bute-1,sd-main-droite,noms-cordes' &&
          Entrainement.facultatifs().every((e) => e.etat === 'semaine') && Entrainement.tous().some((e) => e.id === 'riff-la-2') &&
          Entrainement.facultatifs()[0].variantes.join() === '♩ = 40,♩ = 45,♩ = 50,♩ = 55,♩ = 60');
  verifie('volume du métronome et de la boîte à rythmes : réglable, borné', Audio5.volumeMetronome() === 2.5 && Audio5.volumeMetronome(9) === 4 && Audio5.volumeMetronome(0) === 0.3 && Audio5.volumeMetronome(2.5) === 2.5);
  const R = Audio5.ROCK, coups = (f) => [0, 1, 2, 3].map((t) => [0, 1].map((x) => f(t, x, 4) ? 'x' : '.').join('')).join('|');
  verifie('boîte à rythmes rock : grosse caisse 1, 3 et « 3 et », caisse claire 2 et 4', coups(R.grosse) === 'x.|..|xx|..' && coups(R.claire) === '..|x.|..|x.');
  verifie('travail : les tempos du cours (pouce buté jusqu’à 60, riff n° 1 en rock groove à 55)', Entrainement.tous().find((e) => e.id === 'pouce-bute-4').tempos.join() === '40,45,50,55,60' &&
          Entrainement.tous().find((e) => e.id === 'riff-la-1').rythme.style === 'rock' && Entrainement.tous().find((e) => e.id === 'riff-la-1').rythme.tempos.join() === '55');
  const r3 = Morceaux.get('ent-riff-la-3');
  verifie('riff n° 3 imaginé : La Si Do Ré, puis Ré Mi Fa Sol (1, 3, 4 puis 1)', r3.notes.slice(0, 4).map(nom).join(' ') === 'la si do re' &&
          r3.notes.slice(16, 20).map(nom).join(' ') === 're mi fa sol' && r3.notes.slice(0, 4).map((n) => n.doigt).join('') === '1341');
  const acc2 = Morceaux.get('ent-accomp-riff-2');
  verifie('accompagnement : la basse des accords toujours sur la 5e corde (La à vide, Ré case 5)', acc2.mains.gauche.every((a) => a.basse === 5) &&
          acc2.mains.gauche.map((a) => a.frettes[4]).join() === '0,5');
  verifie('accompagnement du riff n° 2 : 9 mesures La 5 / Ré 5 qui suivent le riff, un aller par temps', acc2 && Tablature.duree_totale(acc2) === 36 &&
          [0, 4, 8, 12, 16, 20, 24, 28, 32].map((t) => acc2.notes.find((n) => n.temps === t).accord).join(' ') === 'A5 A5 A5 A5 D5 D5 A5 A5 A5' &&
          [0, 16, 24].every((t) => (acc2.notes.find((n) => n.temps === t).accord === 'A5') === (r2.notes.find((n) => n.temps === t).corde === 6)));
  const zb = Morceaux.get('ent-zombie-balaye');
  verifie('balayages Zombie : mêmes doigtés que le morceau Zombie (Em à l’index et au majeur)',
          zb.mains.gauche[0].id === 'Em' && zb.mains.gauche[0].doigts.join() === Morceaux.get('zombie').mains.gauche[0].doigts.join());
  verifie('exercices du cours hors de la liste des morceaux (catégorie entraînement)',
          ['ent-noms-cordes', 'ent-pouce-bute-1', 'ent-pouce-bute-4', 'ent-v-0303', 'ent-v-0101', 'ent-zombie-balaye'].every((id) => Morceaux.get(id).categorie === 'entrainement'));
}

console.log('\n— Tablature : main droite lisible —');
{
  const z = Morceaux.get('zombie'), svg = Tablature.svg(z, Tablature.miseEnPage(z));
  const etiquettes = (svg.match(/class="tab-main"[^>]*>[^<]*/g) || []).map((x) => x.replace(/.*>/, ''));
  verifie('une étiquette par attaque (plus de lettres superposées)', etiquettes.length === new Set(z.notes.map((n) => n.temps)).size, etiquettes.length);
  verifie('accord plaqué i-m-a : une seule étiquette « ima »', etiquettes.includes('ima'));
  const b = Morceaux.get('acc-em-am'), sb = Tablature.svg(b, Tablature.miseEnPage(b));
  verifie('accord balayé au pouce : un seul « p »', !(sb.match(/class="tab-main"[^>]*>pp/)) && /class="tab-main"[^>]*>p</.test(sb));
}

console.log('\n— Nouvelles tablatures (v1.21) —');
{
  const nom = (p) => p.notes.map((n) => Theorie.nom(n.midi));
  const elise = Morceaux.get('lettre-elise');
  verifie('Lettre à Élise : Mi Ré♯ Mi Ré♯ Mi Si Ré Do La', nom(elise).slice(0, 9).join(' ') === 'Mi4 Ré♯4 Mi4 Ré♯4 Mi4 Si3 Ré4 Do4 La3', nom(elise).slice(0, 9).join(' '));
  verifie('Lettre à Élise : levée au 3e temps, 9 mesures de 3/8 complètes',
          elise.notes[0].temps === 1 && Tablature.duree_totale(elise) === 13.5);
  verifie('Lettre à Élise : Ré♯ à l’auriculaire, 2e corde case 4', elise.notes.filter((n) => n.midi === 63).every((n) => n.corde === 2 && n.frette === 4 && n.doigt === 4));
  verifie('mélodies : les basses (cordes 4 à 6) au pouce', ['lettre-elise', 'petite-musique-nuit'].every((id) => Morceaux.get(id).notes.every((n) => n.corde < 4 || n.main === 'p')));
  const nuit = Morceaux.get('petite-musique-nuit');
  verifie('Petite musique de nuit : Sol Ré Sol Ré Sol Ré Sol Si Ré', nom(nuit).slice(0, 9).join(' ') === 'Sol3 Ré3 Sol3 Ré3 Sol3 Ré3 Sol3 Si3 Ré4', nom(nuit).slice(0, 9).join(' '));
  verifie('nouvelles mélodies : première position, mesures complètes', ['lettre-elise', 'petite-musique-nuit'].every((id) => {
    const p = Morceaux.get(id), m = Tablature.noiresParMesure(p);
    return p.notes.every((n) => n.frette <= 5) && Math.abs(Tablature.duree_totale(p) / m - Math.round(Tablature.duree_totale(p) / m)) < 1e-9;
  }));
  const inter = Morceaux.tous().filter((p) => p.chanson && p.niveau === 8);
  verifie('12 chansons internationales (niveau 8, grilles d’accords seules)', inter.length === 12 && inter.every((p) => /grille d’accords/.test(p.sous_titre)), inter.length);
  verifie('chansons internationales : chaque note appartient à son accord, doigts des deux mains',
          inter.every((p) => p.notes.every((n) => n.accord && /^[pima]$/.test(n.main) && (n.frette === 0 || n.doigt >= 1))));
  verifie('Canon de Pachelbel : D A Bm F♯m G D G A', Morceaux.get('acc-canon-pachelbel').mains.gauche.map((a) => a.id).join(' ') === 'D A Bm F#m G');
  verifie('La Bamba : deux accords dans la mesure (Fa maj7 | Sol)', (() => {
    const n = Morceaux.get('acc-la-bamba').notes.filter((x) => x.temps >= 4 && x.temps < 8);
    return n.some((x) => x.accord === 'Fmaj7' && x.temps < 6) && n.some((x) => x.accord === 'G' && x.temps >= 6);
  })());
}

console.log('\n— Rock et reggae —');
{
  const rk = Morceaux.tous().filter((p) => p.chanson && p.niveau === 9 && !p.versionDe);
  const par = (a) => rk.filter((p) => new RegExp(a).test(p.sous_titre)).length;
  verifie('24 chansons rock et reggae : Offspring 5, Nirvana 5, Cranberries 4, Police 4, Marley 6',
          rk.length === 24 && par('Offspring') === 5 && par('Nirvana') === 5 && par('Cranberries') === 4 && par('Police') === 4 && par('Marley') === 6, rk.length);
  verifie('capo : When You’re Gone 3, Ode to My Family 2, Buffalo Soldier 2, One Love 3, Get a Job 1',
          Morceaux.get('ch-when-youre-gone').capo === 3 && Morceaux.get('ch-ode-to-my-family').capo === 2 &&
          Morceaux.get('ch-buffalo-soldier').capo === 2 && Morceaux.get('ch-one-love').capo === 3 && Morceaux.get('ch-get-a-job').capo === 1);
  verifie('Lithium et Heart-Shaped Box : tout en power chords',
          ['ch-lithium', 'ch-heart-shaped-box'].every((id) => Morceaux.get(id).mains.gauche.every((a) => /5$/.test(a.id))));
  verifie('Ode to My Family : Fa maj7, pas de barré', !Morceaux.get('ch-ode-to-my-family').mains.gauche.some((a) => a.barre));
  const ts = Morceaux.get('ch-teen-spirit');
  verifie('Teen Spirit : F5 Bb5 Ab5 Db5, deux par mesure, power chords sur 3 cordes',
          ts.notes.filter((n) => n.temps === 0).length === 3 && ['F5', 'Bb5', 'Ab5', 'Db5'].every((id) => ts.mains.gauche.some((a) => a.id === id)) &&
          ts.notes.some((n) => n.accord === 'Bb5' && n.temps === 2));
  verifie('motif rock : le pouce balaie en croches, toujours vers le bas', Morceaux.get('ch-self-esteem').notes.every((n) => n.main === 'p') &&
          new Set(Morceaux.get('ch-self-esteem').notes.map((n) => n.temps)).size === Tablature.duree_totale(Morceaux.get('ch-self-esteem')) * 2);
  verifie('power chord : la basse est la fondamentale, une case plus haut que l’index… (F5 : index case 1, 6e corde)',
          (() => { const f = ts.mains.gauche.find((a) => a.id === 'F5'); return f.basse === 6 && f.frettes[5] === 1 && f.doigts[5] === 1; })());
  verifie('capo : Kids Aren’t Alright case 1, Every Breath case 1, Is This Love case 2',
          Morceaux.get('ch-kids-arent-alright').capo === 1 && Morceaux.get('ch-every-breath').capo === 1 && Morceaux.get('ch-is-this-love').capo === 2);
}

console.log('\n— Tablature —');
const p = Morceaux.get('au-clair');
verifie('durée totale = somme des durées', Tablature.duree_totale(p) === p.notes.reduce((t, n) => Math.max(t, n.temps + n.duree), 0));
verifie('découpage en systèmes de 2 mesures', Tablature.systemes(p, 2).length === Math.ceil(Tablature.duree_totale(p) / 8),
        String(Tablature.systemes(p, 2).length));
verifie('aucune note perdue au découpage',
        Tablature.systemes(p, 2).reduce((n, l) => n + l.notes.length, 0) === p.notes.length);

console.log('\n— Parcours —');
const ids = Lecons.tous().map(l => l.id);
verifie('identifiants de leçon uniques', new Set(ids).size === ids.length);
verifie('chaque exercice pointe sur une ressource existante',
        Lecons.tous().every(l => {
          const e = l.exercice;
          if (e.type === 'morceau') return !!Morceaux.get(e.ref);
          if (e.type === 'accord') return !!Accords.get(e.ref);
          if (e.type === 'changements') return e.ref.every(r => !!Accords.get(r));
          return true;
        }));
verifie('chaque leçon a un texte et une validation',
        Lecons.tous().every(l => l.texte && l.texte.length > 80 && l.validation));
verifie('la première leçon non faite est la première de la liste',
        Lecons.suivante([]).id === Lecons.tous()[0].id);

console.log('\n— Écoute au micro : notes synthétisées, écoutées comme au micro —');
{
  // Un « enregistrement » : chaque note synthétisée par l'app, posée à son
  // instant ; la note précédente s'arrête quand la suivante commence (main
  // gauche qui change, ou pouce qui revient sur la corde).
  function enregistrement(suite, sec) {
    const sr = 44100, total = Math.ceil((suite.length * sec + 1) * sr), out = new Float32Array(total);
    suite.forEach(([corde, frette], k) => {
      buffersProduits.length = 0;
      Audio5.jouerCase(corde, frette, { duree: sec + 0.5, timbre: 'nylon' });
      const b = buffersProduits[0].getChannelData(0), debut = Math.round(k * sec * sr), fin = Math.round((k + 1) * sec * sr);
      for (let i = 0; i < b.length && debut + i < total; i++) {
        const g = debut + i < fin ? 1 : Math.max(0, 1 - (debut + i - fin) / 400);   // étouffée en 10 ms
        out[debut + i] += b[i] * g * 0.5;
      }
    });
    return out;
  }
  function ecouter(signal) {
    const seg = new Ecoute.Segmenteur(), notes = [], pas = Math.round(0.06 * 44100);
    for (let i = 0; i + 2048 <= signal.length; i += pas) {
      const n = seg.mesure(Ecoute.analyser(signal.subarray(i, i + 2048), 44100));
      if (n != null) notes.push(n);
    }
    return notes;
  }
  const riff = [[6, 5], [6, 5], [6, 8], [5, 5], [6, 5], [6, 5], [6, 8], [5, 5]];
  const entendu = ecouter(enregistrement(riff, 0.75));
  verifie('écoute : riff n° 2 joué juste → La La Do Ré, deux fois, notes répétées comprises',
          entendu.join(' ') === riff.map(([c, f]) => Theorie.midiDeCase(c, f)).join(' '), entendu.map((m) => Theorie.nom(m)).join(' '));
  const pouce = ecouter(enregistrement([[6, 0], [6, 0], [6, 0], [6, 0], [5, 0], [5, 0], [5, 0], [5, 0]], 0.6));
  verifie('écoute : pouce buté, 4 fois la même corde à vide → 4 notes, puis 4', pouce.join(' ') === '40 40 40 40 45 45 45 45', pouce.join(' '));
  const vite = [[6, 5], [6, 5], [6, 8], [5, 5], [5, 5], [5, 5], [5, 8], [4, 5]];
  const eVite = ecouter(enregistrement(vite, 0.32));
  verifie('écoute : même riff, plus vite (croches à ♩ ≈ 94)', eVite.join(' ') === vite.map(([c, f]) => Theorie.midiDeCase(c, f)).join(' '), eVite.map((m) => Theorie.nom(m)).join(' '));
  const aigu = [[2, 0], [2, 7], [2, 0], [2, 7], [1, 0], [1, 7], [1, 0], [1, 7]];
  const eAigu = ecouter(enregistrement(aigu, 0.5));
  verifie('écoute : 0 3 0 3 en Ve position sur les cordes aiguës', eAigu.join(' ') === aigu.map(([c, f]) => Theorie.midiDeCase(c, f)).join(' '), eAigu.map((m) => Theorie.nom(m)).join(' '));
  // De bout en bout : une fausse note jouée (case 7 au lieu de 8) est repérée.
  const joue = ecouter(enregistrement([[6, 5], [6, 5], [6, 7], [6, 8], [5, 5]], 0.6));
  const s2 = new Ecoute.Suivi(Morceaux.get('ent-riff-la-2').notes.slice(0, 4));
  const verdicts = joue.map((m) => s2.entendu(m).resultat);
  verifie('écoute + suivi : Si (case 7) au lieu de Do (case 8) → signalé, puis le Do et le Ré justes', verdicts.join(' ') === 'juste juste faux juste juste' && s2.fini() && s2.bilan().justes === 3, verdicts.join(' '));
  const tenues = [[6, 0], [5, 2], [3, 0], [1, 5]].map((n) => ecouter(enregistrement([n], 2.5)).length);
  verifie('écoute : une note tenue 2,5 s (grave ou aiguë) ne compte qu’une fois', tenues.every((x) => x === 1), tenues.join(','));
  // Conditions plus proches d'une vraie guitare dans une pièce : attaque douce
  // au pouce (aigus atténués), bruit de fond, et l'app qui sait quelle note
  // elle attend. On mesure le délai entre l'attaque et la note validée.
  function ambiance(signal, graine) {
    let y = 0, g = graine || 7;
    const out = new Float32Array(signal.length);
    for (let i = 0; i < signal.length; i++) {
      y += 0.35 * (signal[i] - y);                               // passe-bas doux : moins d'aigus
      g = (g * 1103515245 + 12345) & 0x7fffffff;
      out[i] = y + (g / 0x7fffffff - 0.5) * 0.006;               // bruit de fond (~ -50 dB)
    }
    return out;
  }
  function suivreAuMicro(signal, notes, sec) {
    const su = new Ecoute.Suivi(notes), seg = new Ecoute.Segmenteur(), pas = Math.round(0.04 * 44100), delais = [];
    for (let i = 0; i + 2048 <= signal.length && !su.fini(); i += pas) {
      const k = su.i, att = su.attendue().map((n) => n.midi);
      const m = Ecoute.analyser(signal.subarray(i, i + 2048), 44100);
      const n = seg.mesure(m, att);
      if (n != null && su.entendu(n, i).resultat === 'juste') delais.push((i + 2048) / 44100 - k * sec);
    }
    return { su, delais };
  }
  {
    const riffN = Morceaux.get('ent-riff-la-2').notes, sec = 0.5;
    const sig = ambiance(enregistrement(riffN.map((n) => [n.corde, n.frette]), sec));
    const { su, delais } = suivreAuMicro(sig, riffN, sec);
    const moyen = delais.reduce((a, d) => a + d, 0) / delais.length, pire = Math.max(...delais);
    verifie('micro, attaque douce + bruit : riff n° 2 entier suivi, 33 / 33 justes', su.fini() && su.bilan().justes === 33, su.i + ' / 33, ' + su.bilan().justes + ' justes');
    if (process.env.DELAIS) console.log('délais', moyen.toFixed(3), pire.toFixed(3));
    verifie('micro : la note juste fait passer à la suivante vite (moyenne < 0,15 s, pire < 0,25 s)', moyen < 0.15 && pire < 0.25,
            'moyenne ' + moyen.toFixed(3) + ' s, pire ' + pire.toFixed(3) + ' s');
    const pouceN = Morceaux.get('ent-pouce-bute-4').notes;
    const r = suivreAuMicro(ambiance(enregistrement(pouceN.map((n) => [n.corde, n.frette]), 0.5)), pouceN, 0.5);
    verifie('micro, attaque douce : pouce buté 4 fois sur chaque corde, chaque attaque comptée', r.su.fini() && r.su.bilan().justes === pouceN.length, r.su.i + ' / ' + pouceN.length);
    const fauxN = riffN.slice(0, 8), joueFaux = [[6, 5], [6, 5], [6, 7], [6, 8], [5, 5], [6, 5], [6, 5], [6, 8], [5, 5]];
    const rf = suivreAuMicro(ambiance(enregistrement(joueFaux, 0.5)), fauxN, 0.5);
    verifie('micro, attaque douce + bruit : la vraie fausse note (Si au lieu de Do) est signalée, et elle seule', rf.su.fini() && rf.su.bilan().justes === 7 &&
            rf.su.bilan().erreurs.length === 1 && rf.su.bilan().erreurs[0].entendu === 47, JSON.stringify(rf.su.bilan().erreurs));
    const tenue = suivreAuMicro(ambiance(enregistrement([[5, 0]], 3)), [{ temps: 0, midi: 45 }, { temps: 1, midi: 45 }], 3);
    verifie('micro : une note tenue 3 s ne valide pas la même note suivante toute seule', tenue.su.i === 1, 'étapes validées : ' + tenue.su.i);
  }
  const silence = ecouter(new Float32Array(44100 * 2));
  verifie('écoute : le silence ne donne aucune note', silence.length === 0);

  // Suivi : la note attendue, une fausse note signalée, on attend la bonne.
  const r2 = Morceaux.get('ent-riff-la-2');
  const suivi = new Ecoute.Suivi(r2.notes.slice(0, 4));
  const r = [45, 47, 45, 48, 50].map((m) => suivi.entendu(m).resultat);
  verifie('suivi : juste, faux (Si au lieu de La), puis juste — la fausse note ne fait pas avancer', r.join(' ') === 'juste faux juste juste juste' && suivi.fini());
  const bilan = suivi.bilan();
  verifie('suivi : bilan 3 / 4 du premier coup, la faute notée (La attendu, Si entendu)', bilan.justes === 3 && bilan.total === 4 &&
          bilan.erreurs.length === 1 && bilan.erreurs[0].attendu === 45 && bilan.erreurs[0].entendu === 47);
  // Recommandations après un tour : genre des fautes, mesures à retravailler, hésitations.
  {
    const r2n = Morceaux.get('ent-riff-la-2').notes, su = new Ecoute.Suivi(r2n);
    let t = 0;
    su.etapes.forEach((e, k) => {
      if (k === 2) su.entendu(47, t);            // Si au lieu de Do : une case trop bas
      if (k === 3) su.entendu(45, t);            // Ré (5e corde, case 5) → La (6e corde, case 5) : corde voisine
      if (k === 6) su.entendu(60, t);            // Do une octave trop haut
      t += k === 12 ? 6000 : 1000;               // hésitation avant la 13e note
      su.entendu(e[0].midi, t);
    });
    const cs = Ecoute.conseils(su, 4, 70), txt = cs.map((c) => c.texte).join('\n');
    verifie('recommandations : progrès depuis le tour précédent (70 % → ' + su.bilan().pct + ' %)', /Tu progresses : 70 %/.test(txt), txt.split('\n')[0]);
    verifie('recommandations : une case près, la corde voisine, l’octave', /à une case près/.test(txt) && /corde voisine \(ex\. mesure 1 : 6e corde au lieu de la 5e\)/.test(txt) && /une octave à côté/.test(txt), txt);
    const boucle = cs.find((c) => c.action && c.action.boucle);
    verifie('recommandations : les mesures 1 et 2 en boucle à 60 %', boucle && boucle.action.de === 1 && boucle.action.a === 2 && boucle.action.pct === 60, boucle && boucle.texte);
    verifie('recommandations : l’hésitation repérée (mesure 4, 6 s)', /Tu hésites mesure 4/.test(txt) && /6,0 s/.test(txt), txt);
    const parfait = new Ecoute.Suivi(r2n.slice(0, 8));
    parfait.etapes.forEach((e, k) => parfait.entendu(e[0].midi, k * 1000));
    const cp = Ecoute.conseils(parfait, 4, null);
    verifie('tour parfait : passer au tempo, guitare muette', cp.length === 1 && cp[0].action && cp[0].action.muet && cp[0].action.pct === 100, cp.map((c) => c.texte).join(' | '));
  }
  const accord = new Ecoute.Suivi([{ temps: 0, midi: 40 }, { temps: 0, midi: 47 }, { temps: 0, midi: 52 }, { temps: 1, midi: 45 }]);
  verifie('suivi : notes pincées ensemble = une étape, n’importe laquelle compte', accord.etapes.length === 2 && accord.entendu(52).resultat === 'juste');
}

console.log('\n— Micro, mode accords : accords grattés synthétisés, reconnus —');
{
  // Un accord gratté : chaque corde de l'accord, de la plus grave à la plus
  // aiguë, à 12 ms d'écart (un coup de pouce) ; `coups` coups par accord.
  function gratter(suite, sec, coups, capo) {
    const sr = 44100, total = Math.ceil((suite.length * coups * sec + 1) * sr), out = new Float32Array(total);
    let k = 0;
    suite.forEach((frettes) => {
      for (let c = 0; c < coups; c++, k++) {
        const t0 = Math.round(k * sec * sr), fin = Math.round((k + 1) * sec * sr);
        [6, 5, 4, 3, 2, 1].forEach((corde, j) => {
          const f = frettes[corde - 1];
          if (f < 0) return;
          buffersProduits.length = 0;
          Audio5.jouerCase(corde, f + (capo || 0), { duree: sec + 0.4, timbre: 'nylon' });
          const b = buffersProduits[0].getChannelData(0), d = t0 + Math.round(j * 0.012 * sr);
          for (let i = 0; i < b.length && d + i < total; i++) out[d + i] += b[i] * (d + i < fin ? 1 : Math.max(0, 1 - (d + i - fin) / 400)) * 0.3;
        });
      }
    });
    return out;
  }
  function reconnaitre(signal, modeles, suivi) {
    const seg = new Ecoute.SegmenteurAccords(), pas = Math.round(0.04 * 44100), entendus = [];
    for (let i = 0; i + 4096 <= signal.length; i += pas) {
      const w = signal.subarray(i, i + 4096), m = Ecoute.analyser(w.subarray(2048), 44100);
      const c = seg.mesure(m, () => Ecoute.chroma(w, 44100));
      if (c) {
        const att = suivi && suivi.attendue();
        const a = Ecoute.reconnaitreAccord(c, modeles, att && att[0].accord).accord;
        entendus.push(a);
        if (suivi) suivi.entendu(a, i);
      }
    }
    return entendus;
  }
  const modelesDe = (p) => { const o = {}; p.mains.gauche.forEach((a) => { o[a.id] = Ecoute.modeleAccord(a.frettes, p.capo || 0); }); return o; };
  const doigte = (p, id) => p.mains.gauche.find((a) => a.id === id).frettes;

  const z = Morceaux.get('zombie'), mz = modelesDe(z);
  const suiteZ = ['Em', 'Cmaj7', 'G', 'D', 'Em', 'Cmaj7', 'G', 'D'];
  // Sans aide, Mi m et Do maj7 ne se départagent pas (toutes les notes de
  // Mi m sont dans Do maj7) : en vrai, l'app sait quel accord est attendu.
  const eZ = reconnaitre(gratter(suiteZ.map((id) => doigte(z, id)), 0.6, 2), mz);
  verifie('mode accords : Zombie, deux coups par accord = 16 coups, Sol et Ré reconnus sans aide',
          eZ.length === 16 &&
          [4, 5, 6, 7, 12, 13, 14, 15].every((k) => eZ[k] === suiteZ[k >> 1]), eZ.join(' '));
  const sz = new Ecoute.SuiviAccords(z.notes);
  reconnaitre(gratter(suiteZ.map((id) => doigte(z, id)), 0.6, 2), mz, sz);
  verifie('mode accords : la grille suivie, regratter le même accord n’est pas une faute', sz.i === 8 && sz.bilan().erreurs.length === 0 && sz.justes === 8, sz.i + ' étapes, ' + JSON.stringify(sz.bilan().erreurs));

  const g = Morceaux.get('tiktok-grille-c-g-am-f'), mg = modelesDe(g);
  const suiteG = ['C', 'G', 'Am', 'F', 'C', 'Am', 'G', 'F'];
  const eG = reconnaitre(gratter(suiteG.map((id) => doigte(g, id)), 0.6, 1), mg);
  verifie('mode accords : Do, Sol, La m, Fa (Do et La m se ressemblent) reconnus sans aide', eG.join(' ') === suiteG.join(' '), eG.join(' '));

  const sd = Morceaux.get('ch-sweet-dreams'), msd = modelesDe(sd);
  const suiteS = ['Am', 'F', 'E', 'Am'];
  const eS = reconnaitre(gratter(suiteS.map((id) => doigte(sd, id)), 0.6, 1, 3), msd);
  verifie('mode accords : capo 3 (Sweet Dreams) pris en compte', eS.join(' ') === suiteS.join(' '), eS.join(' '));

  // Une faute jouée : Do au lieu de Sol dans la grille de Zombie.
  const sf = new Ecoute.SuiviAccords(z.notes), cmaj = doigte(z, 'Cmaj7');
  const fauxSig = gratter([doigte(z, 'Em'), doigte(z, 'Cmaj7'), cmaj, doigte(z, 'G'), doigte(z, 'D')], 0.6, 1);
  const eF = reconnaitre(fauxSig, mz, sf);
  verifie('mode accords : un accord resté en place (Do maj7 au lieu de Sol) = regratté, pas une faute ; puis Sol et Ré justes', sf.i === 4 && sf.bilan().erreurs.length === 0, eF.join(' ') + ' / ' + sf.i);
  const sf2 = new Ecoute.SuiviAccords(z.notes);
  reconnaitre(gratter([doigte(z, 'Em'), doigte(z, 'D'), doigte(z, 'D'), doigte(z, 'Cmaj7'), doigte(z, 'G')], 0.6, 1), mz, sf2);
  verifie('mode accords : Ré au lieu de Do maj7, deux coups → faute signalée (Ré entendu), puis on attend Do maj7', sf2.bilan().erreurs.length === 1 && sf2.bilan().erreurs[0].entendu === 'D' &&
          sf2.bilan().erreurs[0].attendu === 'Cmaj7' && sf2.i === 3, JSON.stringify(sf2.bilan().erreurs) + ' / ' + sf2.i);
  const sf3 = new Ecoute.SuiviAccords(z.notes);
  const r3 = ['Em', 'D', 'Cmaj7'].map((a) => sf3.entendu(a, 0).resultat);
  verifie('mode accords : un seul coup mal reconnu n’est pas une faute (doute), le bon accord ensuite compte juste du premier coup',
          r3.join(' ') === 'juste doute juste' && sf3.bilan().erreurs.length === 0 && sf3.justes === 2, r3.join(' '));
  const tenu = reconnaitre(gratter([doigte(z, 'G')], 3, 1), mz);
  verifie('mode accords : un accord qui sonne 3 s ne compte qu’une fois', tenu.length === 1, tenu.join(' '));
}

console.log('\n— Synthèse des cordes —');
[[6, 0], [5, 0], [3, 0], [1, 0], [1, 5]].forEach(([corde, frette]) => {
  buffersProduits.length = 0;
  Audio5.jouerCase(corde, frette, { duree: 1.2, timbre: 'nylon' });
  const buf = buffersProduits[0] && buffersProduits[0].getChannelData(0);
  const attendue = Theorie.freqDeCase(corde, frette);
  if (!buf) { verifie('corde ' + corde + ' case ' + frette + ' : buffer produit', false); return; }
  // On analyse une fenêtre prise après l'attaque, là où la corde est établie.
  const fenetre = buf.slice(4096, 4096 + 4096);
  const mesure = Ecoute.detecter(fenetre, 44100);
  verifie('corde ' + corde + ' case ' + frette + ' sonne à la bonne hauteur',
          mesure && Math.abs(Theorie.cents(mesure.freq, attendue)) < 15,
          mesure ? mesure.freq.toFixed(1) + ' Hz au lieu de ' + attendue.toFixed(1) : 'aucune hauteur détectée');
  const crete = buf.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  verifie('corde ' + corde + ' case ' + frette + ' : niveau exploitable, sans saturation',
          crete > 0.05 && crete <= 1.0, 'crête ' + crete.toFixed(3));
  const fini = buf.every((v) => isFinite(v));
  verifie('corde ' + corde + ' case ' + frette + ' : aucun échantillon aberrant', fini);
});
{
  // Le nylon doit s'éteindre plus vite que l'acier : c'est le repère qui
  // distingue les deux timbres à l'oreille, et il se mesure.
  // Rapport fin / début de la note : c'est l'extinction qu'on compare, pas le
  // volume. Les deux sons partent d'un bruit tiré au hasard ; comparer leurs
  // énergies absolues faisait échouer le test au hasard (1 fois sur 30).
  function energieFin(timbre) {
    buffersProduits.length = 0;
    Audio5.jouerCase(3, 0, { duree: 2.0, timbre: timbre });
    const b = buffersProduits[0].getChannelData(0);
    const rms = (x) => Math.sqrt(x.reduce((t, v) => t + v * v, 0) / x.length);
    // Fenêtres « établies » : après l'attaque (plus brillante à l'acier) et
    // avant le fondu de fin, sinon l'un ou l'autre fausse le rapport.
    const a = Math.round(0.5 * 44100), z = Math.round(1.5 * 44100);
    return rms(b.slice(z, z + 4096)) / rms(b.slice(a, a + 4096));
  }
  const nylon = energieFin('nylon'), acier = energieFin('acier');
  verifie('le nylon s’éteint plus vite que l’acier', nylon < acier,
          'nylon ' + nylon.toFixed(4) + ' vs acier ' + acier.toFixed(4));
}

console.log('\n— Schémas —');
verifie('chaque schéma rend du SVG avec un titre accessible',
        Illustrations.liste().every((id) => {
          const s = Illustrations.rendre(id);
          return s.startsWith('<svg') && s.indexOf('aria-label') !== -1 && s.indexOf('<title>') !== -1;
        }));
verifie('les schémas cités par les leçons existent tous',
        Lecons.tous().every((l) => (l.images || []).every((i) => Illustrations.liste().indexOf(i) !== -1)),
        Lecons.tous().flatMap((l) => (l.images || []).filter((i) => Illustrations.liste().indexOf(i) === -1)).join(','));
verifie('aucun schéma orphelin (tous servent quelque part)',
        (() => {
          const cites = new Set(Lecons.tous().flatMap((l) => l.images || []));
          // 'tete' et 'tablature' sont aussi posés par app.js (accordeur, morceau)
          ['tete', 'tablature'].forEach((i) => cites.add(i));
          return Illustrations.liste().every((i) => cites.has(i));
        })(),
        Illustrations.liste().join(','));
// La tête d'une guitare est le seul schéma où une erreur fait AGIR à tort :
// on tourne la mauvaise mécanique. D'où ce contrôle sur la place des numéros.
{
  const tete = Illustrations.rendre('tete');
  const etiquettes = [...tete.matchAll(/<text x="(-?[\d.]+)" y="(-?[\d.]+)"[^>]*>(\d) ([^<]+)</g)]
    .map((m) => ({ x: +m[1], y: +m[2], num: +m[3], note: m[4] }));
  const gauche = etiquettes.filter((e) => e.x < 175).sort((a, b) => a.y - b.y);
  const droite = etiquettes.filter((e) => e.x > 175).sort((a, b) => a.y - b.y);
  verifie('tête : les graves (6-5-4) à gauche, de haut en bas',
          gauche.map((e) => e.num).join('') === '654', gauche.map((e) => e.num + e.note).join(' '));
  verifie('tête : les aiguës (1-2-3) à droite, de haut en bas',
          droite.map((e) => e.num).join('') === '123', droite.map((e) => e.num + e.note).join(' '));
  verifie('tête : chaque numéro porte le bon nom de note',
          etiquettes.every((e) => e.note === ['', 'Mi', 'Si', 'Sol', 'Ré', 'La', 'Mi'][e.num]),
          etiquettes.map((e) => e.num + e.note).join(' '));
}

// Un texte qui déborde du viewBox est simplement COUPÉ à l'affichage, sans
// erreur : « cuisse gauche » s'est affiché « e gauche » sur la télé. On estime
// donc la largeur de chaque étiquette et on vérifie qu'elle tient dans le cadre.
{
  const TAILLES = { 'sch-txt': 13, 'sch-petit': 12, 'sch-doigt-nom': 17, 'sch-chiffre': 14,
                    'sch-croix': 20, 'sch-ok': 20, 'sch-exception-txt': 12 };
  const debords = [];
  Illustrations.liste().forEach((id) => {
    const svg = Illustrations.rendre(id);
    const largeur = +/viewBox="0 0 ([\d.]+) /.exec(svg)[1];
    for (const m of svg.matchAll(/<text x="(-?[\d.]+)" y="[-\d.]+" class="([^"]+)"(?: text-anchor="(\w+)")?[^>]*>([^<]*)</g)) {
      const x = +m[1], police = TAILLES[m[2].split(' ')[0]] || 13, ancre = m[3] || 'start';
      // 0,55 em par caractère : approximation large pour une police système.
      const l = m[4].length * police * 0.55;
      const gauche = ancre === 'end' ? x - l : (ancre === 'middle' ? x - l / 2 : x);
      if (gauche < -1 || gauche + l > largeur + 1) {
        debords.push(id + ' « ' + m[4] + ' »');
      }
    }
  });
  verifie('aucune étiquette ne déborde de son cadre', debords.length === 0, debords.join(' · '));
}

// Vues paramétrées (une par accord) : elles ne sont pas dans la liste des
// schémas fixes, mais elles doivent tenir pour LES 23 accords, barrés compris.
verifie('la vue « main » existe pour chaque accord et place tous les doigts',
        Accords.tous().every((a) => {
          const svg = Illustrations.mainAccord(a);
          if (svg.indexOf('<svg') !== 0) return false;
          const attendus = a.barre
            ? a.frettes.filter((f, i) => f > 0 && a.doigts[i] > 1).length + 1
            : a.frettes.filter((f) => f > 0).length;
          const dessines = (svg.match(/sch-doigt-bout/g) || []).length + (a.barre ? 1 : 0);
          return dessines === attendus;
        }),
        Accords.tous().filter((a) => {
          const svg = Illustrations.mainAccord(a);
          const attendus = a.barre
            ? a.frettes.filter((f, i) => f > 0 && a.doigts[i] > 1).length + 1
            : a.frettes.filter((f) => f > 0).length;
          return (svg.match(/sch-doigt-bout/g) || []).length + (a.barre ? 1 : 0) !== attendus;
        }).map((a) => a.id).join(','));
verifie('la vue « sur la guitare » situe la zone et marque chaque corde',
        Accords.tous().every((a) => {
          const svg = Illustrations.positionSurGuitare(a);
          const marques = (svg.match(/sch-doigt-bout|sch-vide|sch-mute/g) || []).length;
          return svg.indexOf('<svg') === 0 && marques >= 6;   // une marque par corde au moins
        }));

verifie('les schémas n’utilisent que des classes du thème',
        Illustrations.liste().every((id) => !/fill="#|stroke="#/.test(Illustrations.rendre(id))),
        Illustrations.liste().filter((id) => /fill="#|stroke="#/.test(Illustrations.rendre(id))).join(','));

console.log('\n— Gammes —');
{
  const nomsDe = (t, g) => Gammes.noms(t, g).join(' ');
  verifie('Do majeur = sans altération', nomsDe(0, 'majeure') === 'Do Ré Mi Fa Sol La Si', nomsDe(0, 'majeure'));
  verifie('Sol majeur = un Fa♯', nomsDe(7, 'majeure') === 'Sol La Si Do Ré Mi Fa♯', nomsDe(7, 'majeure'));
  verifie('La mineur naturelle = relative de Do (mêmes notes)',
          Gammes.classes(9, 'mineure').slice().sort((a, b) => a - b).join() === Gammes.classes(0, 'majeure').slice().sort((a, b) => a - b).join());
  verifie('La pentatonique mineure = La Do Ré Mi Sol', nomsDe(9, 'penta-min') === 'La Do Ré Mi Sol', nomsDe(9, 'penta-min'));
  verifie('La mineure harmonique a son Sol♯', nomsDe(9, 'harmonique').split(' ')[6] === 'Sol♯');
  verifie('Mi blues = Mi Sol La La♯ Si Ré', nomsDe(4, 'blues') === 'Mi Sol La La♯ Si Ré', nomsDe(4, 'blues'));
  const pos = Gammes.positions(4, 'penta-min', 12);
  verifie('Mi penta sur le manche : les 6 cordes à vide en font partie (Mi, La, Ré, Sol, Si, Mi)',
          [1, 2, 3, 4, 5, 6].every((c) => pos.some((p) => p.corde === c && p.frette === 0)));
  verifie('chaque position est bien une note de la gamme',
          pos.every((p) => Gammes.classes(4, 'penta-min').indexOf(Theorie.midiDeCase(p.corde, p.frette) % 12) !== -1));
  verifie('toniques marquées = Mi uniquement', pos.filter((p) => p.tonique).every((p) => p.nom === 'Mi'));
  const seq = Gammes.aJouer(9, 'majeure', 2);
  verifie('gamme jouée : part de la tonique la plus grave (La2 = 45)', seq[0] === 45, seq[0]);
  verifie('gamme jouée : monte deux octaves puis redescend', Math.max(...seq) === 69 && seq[seq.length - 1] === 45 && seq.length === 29, seq.length);
  verifie('manche : une pastille par point demandé',
          (Manche.svg({ points: pos }).match(/manche-point/g) || []).length === pos.length);
}

console.log('\n— Tablature texte —');
{
  const ode = Morceaux.get('ode-joie');
  const txt = Tablature.versTexte(ode, 4);
  const lignes = txt.split('\n');
  verifie('export : six lignes e B G D A E', lignes.slice(0, 6).map((l) => l[0]).join('') === 'eBGDAE', lignes.slice(0, 6).map((l) => l[0]).join(''));
  verifie('export : lignes de même longueur', new Set(lignes.slice(0, 6).map((l) => l.length)).size === 1);
  const relu = Tablature.depuisTexte(txt);
  verifie('aller-retour : mêmes notes, même ordre',
          relu.length === ode.notes.length && relu.every((n, i) => n.corde === ode.notes[i].corde && n.frette === ode.notes[i].frette),
          relu.length + ' vs ' + ode.notes.length);
  verifie('aller-retour : mêmes hauteurs', relu.every((n, i) => n.midi === ode.notes[i].midi));
  const web = Tablature.depuisTexte('Intro :\ne|-----0-----|\nB|---1---1---|\nG|-2-------2-|\nD|-----------|\nA|-----------|\nE|-12--------|\nparoles ici');
  verifie('import : case à deux chiffres lue comme 12, pas 1 puis 2', web.some((n) => n.corde === 6 && n.frette === 12) && !web.some((n) => n.corde === 6 && n.frette === 2));
  verifie('import : notes simultanées au même temps', web.filter((n) => n.temps === 0).length === 2);
  verifie('import : texte autour ignoré', web.length === 6, web.length);
  verifie('import : rien reconnu = liste vide', Tablature.depuisTexte('bonjour').length === 0);
}

console.log('\n— Lecteur —');
{
  const joue = [];
  const avant = Audio5.jouerNote, clic = Audio5.jouerClic;
  Audio5.jouerNote = (midi, o) => { joue.push({ midi, retard: o.retard }); };
  let clics = [];
  Audio5.jouerClic = (r, acc) => clics.push({ r, acc });
  const p = Morceaux.get('au-clair');            // 4/4, 4 mesures
  Tablature.jouer(p, { tempo: 60, de: 4, a: 8, decompte: 4, capo: 2, metronome: true });
  Tablature.arreter();
  const attendues = p.notes.filter((n) => n.temps >= 4 && n.temps < 8);
  verifie('section : seules les notes de la mesure 2 sont jouées', joue.length === attendues.length, joue.length);
  verifie('capodastre 2 : tout sonne un ton plus haut', joue.every((j, i) => j.midi === attendues[i].midi + 2));
  verifie('décompte : la première note tombe après 4 temps', Math.abs(joue[0].retard - 4) < 1e-9, joue[0].retard);
  verifie('décompte + clic : 4 + 4 clics, premier temps accentué', clics.length === 8 && clics[0].acc && clics[4].acc && !clics[1].acc, clics.length);
  joue.length = 0; clics = [];
  Tablature.jouer(p, { tempo: 60, muet: true });
  Tablature.arreter();
  verifie('guitare muette : aucune note jouée', joue.length === 0);
  Audio5.jouerNote = avant; Audio5.jouerClic = clic;
}

console.log('\n— Répertoire Mutopia —');
{
  const rep = Morceaux.tous().filter((p) => p.source && !p.simplifieDe);
  verifie('46 pièces importées', rep.length === 46, rep.length);
  verifie('identifiants uniques', new Set(Morceaux.tous().map((p) => p.id)).size === Morceaux.tous().length);
  verifie('licences : domaine public ou CC-BY seulement (pas de ShareAlike)',
          rep.every((p) => /^(Public Domain|Creative Commons Attribution \d\.\d)$/.test(p.source.licence)),
          rep.filter((p) => !/^(Public Domain|Creative Commons Attribution \d\.\d)$/.test(p.source.licence)).map((p) => p.id).join(','));
  verifie('CC-BY : l’éditeur de la partition est crédité', rep.every((p) => p.source.licence === 'Public Domain' || p.source.copiste));
  verifie('chaque pièce renvoie à sa fiche Mutopia', rep.every((p) => /^https:\/\/www\.mutopiaproject\.org\/cgibin\/piece-info\.cgi\?id=\d+$/.test(p.source.url)));
  const mauvaises = [];
  rep.forEach((p) => p.notes.forEach((n) => { if (Theorie.midiDeCase(n.corde, n.frette) !== n.midi) mauvaises.push(p.id + '@' + n.temps); }));
  verifie('chaque case jouée donne la hauteur de la partition', mauvaises.length === 0, mauvaises.slice(0, 5).join(','));
  verifie('toutes les cases entre 0 et 12, cordes 1 à 6',
          rep.every((p) => p.notes.every((n) => n.frette >= 0 && n.frette <= 12 && n.corde >= 1 && n.corde <= 6)));
  verifie('deux notes attaquées ensemble ne sont jamais sur la même corde',
          rep.every((p) => {
            const par = {};
            p.notes.forEach((n) => { (par[n.temps] = par[n.temps] || []).push(n.corde); });
            return Object.values(par).every((c) => new Set(c).size === c.length);
          }));
  verifie('une corde ne joue jamais deux notes à la fois (les basses tenues sont lâchées à temps)',
          rep.every((p) => [...new Set(p.notes.map((n) => n.temps))].every((t) => {
            const c = p.notes.filter((n) => n.temps <= t && t < n.temps + n.duree - 1e-6).map((n) => n.corde);
            return new Set(c).size === c.length;
          })));
  verifie('accords jouables : écart de main de 4 cases au plus à chaque attaque',
          rep.every((p) => {
            const par = {};
            p.notes.forEach((n) => { if (n.frette > 0) (par[n.temps] = par[n.temps] || []).push(n.frette); });
            return Object.values(par).every((f) => Math.max(...f) - Math.min(...f) <= 4);
          }));
  verifie('pièces faciles (niveau 3) en première position (case ≤ 5), sauf le Menuet et Bergère',
          rep.filter((p) => p.niveau === 3 && !/menuet|bergere/.test(p.id)).every((p) => p.notes.filter((n) => n.frette > 5).length <= 2));
  verifie('rien sous le Mi grave (accordage standard)', rep.every((p) => p.notes.every((n) => n.midi >= 40)));
  verifie('durées positives', rep.every((p) => p.notes.every((n) => n.duree > 0)));
  verifie('mesure en noires : 3/8 → 1,5 · 6/8 → 3 · 2/2 → 4',
          Tablature.noiresParMesure({ signature: [3, 8] }) === 1.5 && Tablature.noiresParMesure({ signature: [6, 8] }) === 3 &&
          Tablature.noiresParMesure({ signature: [2, 2] }) === 4);
  verifie('mise en page : plus de place par temps pour les pièces en doubles croches',
          Tablature.miseEnPage(Morceaux.get('mertz-etude')).pxParTemps > 46 && Tablature.miseEnPage(Morceaux.get('au-clair')).pxParTemps === 46);
  verifie('mise en page : quelques petites notes d’ornement n’étirent pas la partition',
          Tablature.miseEnPage(Morceaux.get('horetzky-bergere')).pxParTemps < 100, Tablature.miseEnPage(Morceaux.get('horetzky-bergere')).pxParTemps);
  verifie('Menuet : premières notes = Ré5 sur Sol2 (partition)', (() => {
    const deb = Morceaux.get('menuet-sol').notes.filter((n) => n.temps === Morceaux.get('menuet-sol').notes[0].temps).map((n) => n.midi).sort();
    return deb.join() === '43,62';
  })());
  verifie('la tablature de chaque pièce se dessine', rep.every((p) => (Tablature.svg(p, Tablature.miseEnPage(p)).match(/tab-note/g) || []).length === p.notes.length));
}

console.log('\n— Chansons : grilles d’accords (v1.18) —');
{
  const ch = Morceaux.tous().filter((p) => p.chanson);
  verifie('au moins 20 chansons (classiques + hits récents)', ch.length >= 20, ch.length);
  verifie('deux groupes : classiques (6) et hits récents (7)', ch.some((p) => p.niveau === 6) && ch.some((p) => p.niveau === 7));
  // Chaque accord joué doit sonner EXACTEMENT les notes de son nom.
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const INTERVALLES = { '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], m7b5: [0, 3, 6, 10], '5': [0, 7] };
  function attendu(id) {
    const m = /^([A-G])(#|b)?(m7b5|maj7|m7|m|7|5)?$/.exec(id);
    if (!m) return null;
    const r = (PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
    return { racine: r, notes: new Set(INTERVALLES[m[3] || ''].map((i) => (r + i) % 12)) };
  }
  const fautes = [];
  ch.forEach((p) => p.mains.gauche.forEach((a) => {
    const e = attendu(a.id);
    if (!e) { fautes.push(p.id + ' : nom ' + a.id); return; }
    const joue = new Set(a.frettes.map((f, i) => f < 0 ? null : Theorie.midiDeCase(i + 1, f) % 12).filter((x) => x !== null));
    const ok = [...joue].every((x) => e.notes.has(x)) && joue.has(e.racine) && joue.size >= Math.min(3, e.notes.size);
    // La basse jouée par le pouce doit être la fondamentale.
    const basse = Theorie.midiDeCase(a.basse, a.frettes[a.basse - 1]) % 12;
    if (!ok || basse !== e.racine) fautes.push(p.id + ' : ' + a.id);
  }));
  verifie('chaque accord des chansons sonne ses notes, basse = fondamentale', !fautes.length, [...new Set(fautes)].join(', '));
  verifie('chaque note d’une chanson appartient à son accord', ch.every((p) => p.notes.every((n) => {
    const a = p.mains.gauche.find((x) => x.id === n.accord);
    return a && a.frettes[n.corde - 1] === n.frette;
  })));
  const nbMesures = (p) => Math.ceil(Tablature.duree_totale(p) / Tablature.noiresParMesure(p));
  verifie('sections contiguës qui couvrent tout le morceau', ch.every((p) => p.sections[0].de === 1 &&
    p.sections.every((s, i) => i === 0 || s.de === p.sections[i - 1].a + 1) && p.sections[p.sections.length - 1].a === nbMesures(p)));
  const lb = Morceaux.get('ch-je-l-aime-a-mourir');
  verifie('demi-mesure « F|G7 » : Fa sur les temps 1-2, Sol 7 (basse) au 3e temps',
    lb.notes.some((n) => n.accord === 'F' && n.temps === 16) && lb.notes.some((n) => n.accord === 'G7' && n.temps === 18 && n.main === 'p'));
  verifie('capo noté sur le morceau (Mistral gagnant : case 3)', Morceaux.get('ch-mistral-gagnant').capo === 3 && /capo case 3/.test(Morceaux.get('ch-mistral-gagnant').sous_titre));
  verifie('ni paroles ni mélodie : la description le dit', ch.every((p) => /ni mélodie ni paroles/.test(p.description)));
  verifie('chaque chanson se dessine en tablature', ch.every((p) => (Tablature.svg(p, Tablature.miseEnPage(p)).match(/tab-note/g) || []).length === p.notes.length));
}

console.log('\n— Pouce seul —');
{
  const pouce = Morceaux.tous().filter((p) => p.categorie === 'pouce');
  const pouceMain = Morceaux.tous().filter((p) => p.categorie === 'pouce-main');
  verifie('pouce seul : 14 morceaux, tous sur cordes à vide et au pouce', pouce.length === 14 &&
          pouce.every((p) => p.notes.every((n) => n.frette === 0 && n.main === 'p' && !n.doigt)),
          pouce.filter((p) => p.notes.some((n) => n.frette !== 0 || n.main !== 'p')).map((p) => p.id).join(',') || pouce.length);
  verifie('pouce seul : des mesures entières, finies sur une ronde', pouce.every((p) => Tablature.duree_totale(p) % 4 === 0));
  verifie('pouce seul : commence par le rythme, finit par un petit morceau', pouce[0].id === 'pouce-rythme' && pouce[pouce.length - 1].id === 'pouce-vide-morceau');
  verifie('pom-tcha à vide : basse puis les trois aiguës ensemble', (() => { const n = Morceaux.get('pouce-vide-pomtcha').notes;
    return n[0].corde === 6 && n[0].temps === 0 && n.filter((x) => x.temps === 1).map((x) => x.corde).join() === '3,2,1'; })());
  verifie('contretemps : rien sur le 2e temps, balayé sur les « et »', (() => { const n = Morceaux.get('pouce-vide-reggae').notes;
    return !n.some((x) => x.temps === 1) && n.some((x) => x.temps === 1.5 && x.corde === 1); })());
  verifie('pouce + main gauche : 18 morceaux, à part, toujours au pouce', pouceMain.length === 18 && pouceMain.every((p) => p.notes.every((n) => n.main === 'p')));
  const r = Morceaux.get('pouce-rythme');
  verifie('rythme : ronde, blanches, noires, croches sur la 6e corde', r.notes.slice(0, 15).map((n) => n.duree).join() === '4,2,2,1,1,1,1,0.5,0.5,0.5,0.5,0.5,0.5,0.5,0.5' && r.notes.slice(0, 15).every((n) => n.corde === 6));
  const g = Morceaux.get('pouce-gamme-sol');
  verifie('gamme de Sol : Sol2 → Sol3, Fa♯ à l’auriculaire case 4', g.notes[0].midi === 43 && g.notes[7].midi === 55 && g.notes[6].frette === 4 && g.notes[6].doigt === 4);
  const ac = Morceaux.get('pouce-au-clair'), src = Morceaux.get('au-clair');
  verifie('mélodie au pouce : même rythme, une octave plus bas', ac.notes.length === src.notes.length &&
          ac.notes.every((n, i) => n.midi === src.notes[i].midi - 12 && n.temps === src.notes[i].temps && n.duree === src.notes[i].duree));
  verifie('mélodie au pouce : bien jouée à cette hauteur', ac.notes.every((n) => Theorie.midiDeCase(n.corde, n.frette) === n.midi));
  const em = Morceaux.get('pouce-em-am');
  verifie('basses alternées : Em 6e puis 4e corde, Am 5e puis 4e', em.notes.slice(0, 4).map((n) => n.corde).join() === '6,4,6,4' &&
          em.notes.filter((n) => n.accord === 'Am').slice(0, 2).map((n) => n.corde).join() === '5,4');
  verifie('pom-tcha : basse puis balayé de l’accord au 2e temps', em.notes.some((n) => n.temps % 4 === 1 && n.accord === 'Em' && n.corde === 1));
  const ch = Morceaux.get('pouce-ch-santiano');
  verifie('chanson au pouce : même grille que l’originale, ni mélodie ni paroles', ch.chanson && /ni mélodie ni paroles/.test(ch.description) &&
          ch.mains.gauche.map((a) => a.id).join() === Morceaux.get('ch-santiano').mains.gauche.map((a) => a.id).join());
}

console.log('\n— TikTok —');
{
  const t = Morceaux.get('tiktok-la-re');
  verifie('TikTok La–Ré : 17 notes, cordes 5 et 4 à vide, au pouce', t && t.categorie === 'tiktok' && t.notes.length === 17 &&
          t.notes.every((n) => n.frette === 0 && n.main === 'p' && (n.corde === 5 || n.corde === 4)));
  verifie('TikTok La–Ré : 5 4 5 4 | 5 4 5 4 | 4 4 4 4 | 5 5 4 5 | 5', t.notes.map((n) => n.corde).join('') === '54545454444455455');
  verifie('TikTok La–Ré : quatre mesures de noires et une ronde (♩ = 130)', t.tempo === 130 && Tablature.duree_totale(t) === 20 && t.notes[16].duree === 4);
}

{
  const u = Morceaux.get('tiktok-une-corde-re'), f = Morceaux.get('tiktok-une-corde-re-facile');
  verifie('Une corde en Ré mineur : 1re corde, cases de la vidéo (premier groupe deux fois)', u && u.notes.every((n) => n.corde === 1) &&
          u.notes.map((n) => n.frette).join(' ') === '13 13 13 13 13 13 13 13 13 13 12 10 12 12 12 12 12 12 12 10 8 10 10 10 10 10 12 10 9 5 7 9 9 10 12 13');
  verifie('Une corde en Ré mineur : 8 mesures, doigts de 1 à 4', Tablature.duree_totale(u) === 32 && u.notes.every((n) => n.doigt >= 1 && n.doigt <= 4));
  verifie('Une corde en Ré mineur facile : même rythme, une octave plus bas, première position', f.notes.length === u.notes.length &&
          f.notes.every((n, i) => n.midi === u.notes[i].midi - 12 && n.temps === u.notes[i].temps && n.frette <= 4));
}

{
  const si = Morceaux.get('tiktok-arpege-si-m');
  verifie('Arpège en Si m : basses Si, La, Sol, Mi, annulaire fixe case 4 sur la 4e, 2e corde à vide', si &&
          si.notes.filter((n) => n.main === 'p').map((n) => n.midi).slice(0, 8).join(' ') === '47 47 45 45 43 43 40 40' &&
          si.notes.filter((n) => n.corde === 4).every((n) => n.frette === 4 && n.doigt === 3) && si.notes.filter((n) => n.corde === 2).every((n) => n.frette === 0) &&
          Tablature.duree_totale(si) === 36);
  const th = Morceaux.get('tiktok-thibault'), ry = Morceaux.get('tiktok-deux-cordes-mi');
  verifie('@thibaultguitar : mélodie sur la 1re corde relevée (Do Do Si Do · La La Sol Sol · Mi Mi Ré Ré · Si Do Si Sol), deux tours', th &&
          th.notes.filter((n) => n.corde === 1).map((n) => n.frette).join(' ') === Array(2).fill('8 8 7 8 5 5 3 3 12 12 10 10 7 8 7 3').join(' ') &&
          Tablature.duree_totale(th) === 32 && th.notes.every((n) => n.corde <= 3 && n.doigt >= 1 && n.doigt <= 4 || n.frette === 0));
  verifie('@ryo_easy_guitar1976 : cordes 1 et 2 seulement, cases de la vidéo, 5 mesures', ry && ry.notes.every((n) => n.corde <= 2) &&
          ry.notes.map((n) => n.frette).join(' ') === '0 3 0 0 5 0 3 0 7 0 0 8 7 8 0 7 12 0 3 3 0 2 0 3 5 3 5' && Tablature.duree_totale(ry) === 20);
  const elvis = Morceaux.get('ch-cant-help-falling');
  verifie('Can’t Help Falling in Love : grille seule à trois temps, capo 2, pas de mélodie relevée', elvis && elvis.categorie === 'tiktok' &&
          elvis.signature[0] === 3 && elvis.notes.every((n) => n.accord) && !Morceaux.get('tiktok-une-corde-mi'));
  const b = Morceaux.get('tiktok-bella-ciao'), f = Morceaux.get('tiktok-bella-ciao-facile');
  verifie('Bella Ciao : tout sur la 1re corde, cases de la vidéo', b.notes.every((n) => n.corde === 1) &&
          b.notes.map((n) => n.frette).join(' ') === '0 5 7 8 5 0 5 7 8 5 0 5 7 8 7 5 8 7 5 8 12 12 12 12 10 12 13 13 13 12 10 13 12 12 10 8 7 12 8 7 5 0 5');
  verifie('Bella Ciao : 9 mesures à ♩ = 120, la dernière note tenue', b.tempo === 120 && Tablature.duree_totale(b) === 36);
  verifie('Bella Ciao : Ve puis Xe position, un doigt par case', b.notes.every((n) => !n.frette || n.doigt === ({ 5: 1, 7: 3, 8: n.glisse ? 3 : 4, 10: 1, 12: 3, 13: 4 })[n.frette]));
  verifie('Bella Ciao : glissé de la case 8 à la 12', b.notes.some((n) => n.frette === 8 && n.glisse === 12));
  verifie('Bella Ciao facile : même rythme, une octave plus bas, première position', f.notes.length === b.notes.length &&
          f.notes.every((n, i) => n.midi === b.notes[i].midi - 12 && n.temps === b.notes[i].temps && n.frette <= 3));
}

{
  const tt = Morceaux.tous().filter((p) => p.chanson && p.categorie === 'tiktok' && !p.versionDe);
  verifie('TikTok, titre non indiqué : grilles Em C Am D et C G Am F, sans mélodie', ['tiktok-grille-em-c-am-d', 'tiktok-grille-c-g-am-f'].every((id) => {
    const g = Morceaux.get(id); return g && g.categorie === 'tiktok' && /ni mélodie ni paroles/.test(g.description) && g.notes.every((n) => n.accord); }) &&
    Morceaux.get('tiktok-grille-c-g-am-f').mains.gauche.map((a) => a.id).join(' ') === 'C G Am F');
  verifie('vu sur TikTok : 14 grilles d’accords, ni mélodie ni paroles', tt.length === 14 && tt.every((p) => /ni mélodie ni paroles/.test(p.description)),
          tt.map((p) => p.id).join(','));
  verifie('capos : Feel Good 6, Do I Wanna Know 3, Dance Monkey 2, Where Is My Mind 4, Hit the Road Jack 4',
          Morceaux.get('ch-feel-good-inc').capo === 6 && Morceaux.get('ch-do-i-wanna-know').capo === 3 && Morceaux.get('ch-dance-monkey').capo === 2 &&
          Morceaux.get('ch-where-is-my-mind').capo === 4 && Morceaux.get('ch-hit-the-road-jack').capo === 4);
  const longues = Morceaux.tous().filter((p) => p.versionDe);
  verifie('versions longues : chansons TikTok, Top 20 et Bella Ciao (×2)', longues.length === 36 && longues.every((l) => Morceaux.get(l.versionDe).longue === l.id), longues.length);
  verifie('version longue plus longue que la courte, mêmes accords', longues.every((l) => {
    const c = Morceaux.get(l.versionDe);
    return Tablature.duree_totale(l) > Tablature.duree_totale(c) &&
      (!c.mains || l.mains.gauche.map((a) => a.id).sort().join() === c.mains.gauche.map((a) => a.id).sort().join());
  }));
  verifie('Final Countdown longue : intro, couplets, refrains, solo', Morceaux.get('ch-final-countdown-longue').sections.map((s) => s.titre).join(' · ') ===
          'Intro · Couplet 1 · Refrain 1 · Couplet 2 · Refrain 2 · Solo · Refrain final');
  verifie('Bella Ciao longue : trois strophes', Morceaux.get('tiktok-bella-ciao-longue').sections.length === 3 &&
          Tablature.duree_totale(Morceaux.get('tiktok-bella-ciao-longue')) === 3 * Tablature.duree_totale(Morceaux.get('tiktok-bella-ciao')));
  verifie('The Final Countdown : capo 2, Em C Am D', Morceaux.get('ch-final-countdown').capo === 2 && Morceaux.get('ch-final-countdown').mains.gauche.map((a) => a.id).join(' ') === 'Em C Am D');
  verifie('Hit the Road Jack : Em D C B7 qui descendent', Morceaux.get('ch-hit-the-road-jack').mains.gauche.map((a) => a.id).join(' ') === 'Em D C B7');
}

{
  const la = Morceaux.get('tiktok-arpege-la'), am = Morceaux.get('tiktok-arpege-am-f');
  verifie('arpège La : La, Do♯m, Fa♯m, Ré, deux mesures chacun, 16 mesures', Tablature.duree_totale(la) === 64 &&
          ['A', 'C#m', 'F#m', 'D'].every((a, k) => la.notes.find((n) => n.temps === k * 8).accord === a));
  verifie('arpège La : formes de la vidéo (La x x x 2 2 0, Do♯m x x x 1 2 0)', la.notes.filter((n) => n.accord === 'C#m' && n.corde === 3).every((n) => n.frette === 1) &&
          la.notes.filter((n) => n.accord === 'A' && n.corde === 2).every((n) => n.frette === 2) && la.notes.filter((n) => n.corde === 1 && n.accord === 'A').every((n) => n.frette === 0));
  verifie('arpège La m7 – Fa : 0 2 0 1 puis 1 3 0 2', am.notes.slice(0, 8).map((n) => n.frette).join('') === '02011302' &&
          am.notes.slice(0, 8).map((n) => n.corde).join('') === '54326543');
  verifie('arpège La m7 – Fa : 8 mesures, la 4e note tenue', Tablature.duree_totale(am) === 32 && am.notes[3].duree === 2.5);
}

{
  // Audit : jamais le même doigt sur deux cases différentes au même instant.
  const conflits = Morceaux.tous().filter((p) => {
    const parT = {};
    p.notes.forEach((n) => { (parT[n.temps] = parT[n.temps] || []).push(n); });
    return Object.keys(parT).some((t) => {
      const m = {};
      return parT[t].some((n) => { if (!(n.frette > 0 && n.doigt)) return false; const x = m[n.doigt] !== undefined && m[n.doigt] !== n.frette; m[n.doigt] = n.frette; return x; });
    });
  }).map((p) => p.id);
  verifie('aucun doigt sur deux cases à la fois, dans aucun morceau', conflits.length === 0, conflits.join(','));
  verifie('aucune corde ne joue deux cases au même instant', Morceaux.tous().every((p) => {
    const k = {};
    return p.notes.every((n) => { const c = n.temps + '/' + n.corde; const ok = k[c] === undefined || k[c] === n.frette; k[c] = n.frette; return ok; });
  }));
}

{
  const top = Morceaux.tous().filter((p) => p.categorie === 'top20' && !p.versionDe);
  verifie('Top 20 : 18 grilles, niveaux 1 à 4, chacune avec sa version longue', top.length === 18 && [1, 2, 3, 4].every((n) => top.some((p) => p.top === n)) &&
          top.every((p) => p.longue && Morceaux.get(p.longue)), top.length);
  verifie('Top 20 : capos (Wonderwall 2, I’m Yours 4, Hotel California 7, Hey Jude 3)', Morceaux.get('ch-wonderwall').capo === 2 && Morceaux.get('ch-im-yours').capo === 4 &&
          Morceaux.get('ch-hotel-california').capo === 7 && Morceaux.get('ch-hey-jude').capo === 3);
  const bb = Morceaux.get('ch-blackbird');
  verifie('Blackbird : chanson à 3 temps, mesures de 3 noires', bb.signature.join('/') === '3/4' && Tablature.noiresParMesure(bb) === 3 &&
          Tablature.duree_totale(bb) === 3 * (6 * 2 + 4 * 2));
  verifie('Blackbird : changement d’accord tous les 3 temps (Sol, La m7, Si m…)', ['G', 'Am7', 'Bm'].every((a, k) => bb.notes.filter((n) => n.temps === k * 3)[0].accord === a));
  verifie('valse : basse au 1er temps, accord sur le 2e et le 3e', (() => { const p = bb.notes.filter((n) => n.temps >= 36 && n.temps < 39);
    return p.filter((n) => n.temps === 36).length === 1 && p.filter((n) => n.temps === 37).length === 3 && p.filter((n) => n.temps === 38).length === 3; })());
  verifie('Top 20 niveau 1 : pas de barré', top.filter((p) => p.top === 1).every((p) => !p.mains.gauche.some((a) => a.barre)));
}

console.log('\n— Difficulté d’exécution —');
{
  const niv = (id) => Programme.difficulte(Morceaux.get(id)).niveau;
  verifie('cordes à vide au pouce : niveau 1', niv('pouce-vide-morceau') === 1 && niv('basses-pouce') === 1);
  verifie('mélodies en première position : niveau 2 (la case 5 à l’auriculaire n’est pas un déplacement)', niv('frere-jacques') === 2 && niv('dirai-je') === 2);
  verifie('Knockin’ et Wonderwall : premiers accords (3)', niv('ch-knockin') === 3 && niv('ch-wonderwall') === 3);
  verifie('barrés et deux voix : avancé ou expert', niv('acc-barre') >= 5 && niv('menuet-sol') >= 5 && niv('brahms-valse-3') === 6);
  // La vitesse ne compte pas : le même morceau à un autre tempo garde son niveau.
  const p = Morceaux.get('ch-hey-jude'), copie = Object.assign({}, p, { tempo: p.tempo * 2, _difficulte: null });
  verifie('la difficulté ne dépend pas du tempo', Programme.difficulte(copie).score === Programme.difficulte(p).score);
  const tous = Morceaux.tous().filter((m) => !m.versionDe && m.categorie !== 'entrainement');
  const parNiv = [1, 2, 3, 4, 5, 6].map((n) => tous.filter((m) => Programme.difficulte(m).niveau === n).length);
  verifie('six niveaux, aucun vide', parNiv.every((n) => n > 0), parNiv.join(','));
  verifie('chaque morceau a une raison lisible', tous.every((m) => Programme.difficulte(m).raisons.length > 0));
}

console.log('\n— Versions simplifiées —');
{
  const simples = Morceaux.tous().filter((p) => p.simplifieDe);
  verifie('au moins 25 pièces du répertoire ont leur version simplifiée, reliée à l’original', simples.length >= 25 &&
          simples.every((p) => Morceaux.get(p.simplifieDe).simple === p.id && p.categorie === 'simplifiee'), simples.length);
  verifie('première position : rien au-delà de la case 4', simples.every((p) => p.notes.every((n) => n.frette >= 0 && n.frette <= 4)));
  verifie('chaque note sonne la hauteur de sa case', simples.every((p) => p.notes.every((n) => n.midi === Theorie.midiDeCase(n.corde, n.frette))));
  verifie('une corde ne sonne jamais deux notes à la fois', simples.every((p) => [...new Set(p.notes.map((n) => n.temps))].every((t) => {
    const c = p.notes.filter((n) => n.temps <= t && t < n.temps + n.duree - 1e-6).map((n) => n.corde);
    return new Set(c).size === c.length; })));
  // L'harmonie : chaque note est une note (au même nom) de ce que l'original
  // fait sonner à cet endroit, et chaque basse de premier temps est la basse de l'original.
  const fautes = [];
  simples.forEach((p) => {
    const o = Morceaux.get(p.simplifieDe), m = Tablature.noiresParMesure(o), u = m % 1 ? 0.5 : 1;
    p.notes.forEach((n) => {
      const b = Math.floor(n.temps / u + 1e-9) * u;
      const ici = o.notes.filter((x) => (x.temps >= b - 1e-9 && x.temps < b + u - 1e-9) || (x.temps <= n.temps && n.temps < x.temps + x.duree - 1e-9));
      if (!ici.some((x) => x.midi % 12 === n.midi % 12)) fautes.push(p.id + ' @' + n.temps);
    });
    for (let t = 0; t < Tablature.duree_totale(o); t += m) {
      const g = o.notes.filter((x) => x.temps >= t - 1e-9 && x.temps < t + 0.5 - 1e-9);
      const bs = p.notes.filter((x) => Math.abs(x.temps - t) < 1e-9);
      if (!g.length || !bs.length) continue;
      const basO = Math.min(...g.map((x) => x.midi)), basS = Math.min(...bs.map((x) => x.midi));
      if (basO % 12 !== basS % 12) fautes.push(p.id + ' basse @' + t);
    }
  });
  verifie('harmonie conservée : mêmes notes que l’original, même basse au premier temps', !fautes.length, fautes.slice(0, 6).join(', '));
  verifie('plus facile (ou aussi facile) que l’original', simples.every((p) => Programme.difficulte(p).score <= Programme.difficulte(Morceaux.get(p.simplifieDe)).score + 0.1),
          simples.filter((p) => Programme.difficulte(p).score > Programme.difficulte(Morceaux.get(p.simplifieDe)).score + 0.1).map((p) => p.id).join(','));
  verifie('moins de mouvements de main gauche que l’original, et la main ne se déplace plus', simples.every((p) => {
    const a = Morceaux.mouvements(Morceaux.get(p.simplifieDe)), b = Morceaux.mouvements(p); return b.total < a.total && b.deplacements === 0; }));
  {
    // Le placement économe fait mieux que « la première case jouable ».
    const naif = (p) => Morceaux.mouvements({ notes: p.notes.map((n) => { for (let c = 1; c <= 6; c++) { const f = n.midi - [0, 64, 59, 55, 50, 45, 40][c];
      if (f >= 0 && f <= 4) return Object.assign({}, n, { corde: c, frette: f }); } return n; }) }).poses;
    const brahms = Morceaux.get('brahms-valse-3-simple');
    verifie('placement économe : moins de doigts posés qu’en prenant la première case venue (Brahms, Valse n° 3)', Morceaux.mouvements(brahms).poses <= naif(brahms),
            Morceaux.mouvements(brahms).poses + ' / ' + naif(brahms));
  }
  verifie('moins de notes que l’original', simples.every((p) => p.notes.length < Morceaux.get(p.simplifieDe).notes.length));
  verifie('le crédit de la partition source suit la version simplifiée', simples.every((p) => p.source === Morceaux.get(p.simplifieDe).source));
}

console.log('\n— Programme progressif —');
{
  const tous = Morceaux.tous();
  const pals = Programme.paliers(tous);
  const ranges = pals.reduce((t, p) => t.concat(p.ids), []);
  verifie('chaque morceau est dans exactement un palier', ranges.length === tous.filter((p) => !p.versionDe && !p.simplifieDe).length && new Set(ranges).size === ranges.length);
  verifie('versions simplifiées hors du programme (seulement dans leur rubrique)', !ranges.some((id) => Morceaux.get(id).simplifieDe));
  verifie('6 paliers = les 6 niveaux de difficulté, aucun vide', pals.length === 6 && pals[0].nom === 'Premiers sons' && pals[5].nom === 'Expert' && pals.every((p) => p.ids.length > 0));
  verifie('palier 1 : pas de chanson ni de barré', pals[0].ids.every((id) => !Morceaux.get(id).chanson));
  const barre = (id) => (Morceaux.get(id).mains || { gauche: [] }).gauche.some((a) => a.barre);
  verifie('les chansons avec barré : palier 4 ou plus', tous.filter((p) => p.chanson && barre(p.id)).every((p) => Programme.palierDe(p) >= 3));
  verifie('palier = niveau de difficulté (Santiano au pouce : 2, Valse n° 3 de Brahms : 6)', Programme.palierDe(Morceaux.get('pouce-ch-santiano')) === 1 && Programme.palierDe(Morceaux.get('brahms-valse-3')) === 5 &&
          tous.every((p) => Programme.palierDe(p) === Programme.difficulte(p).niveau - 1));
  verifie('les études (niveau 5) : palier 4 ou plus', tous.filter((p) => p.niveau === 5 && !p.categorie).every((p) => Programme.palierDe(p) >= 3));
  verifie('dans un palier, la technique avant la musique', Morceaux.get(pals[0].ids[0]).categorie === 'entrainement');

  const T = Date.UTC(2026, 9, 1, 12);
  const J = 86400000;
  let e = Programme.noter(null, 'moyen', T);
  verifie('« ça va » sur un nouveau : boîte 1, revu le lendemain', e.b === 1 && !Programme.aRevoir(e, T + 0.5 * J) && Programme.aRevoir(e, T + J));
  e = Programme.noter(e, 'facile', T);
  verifie('« facile » : +2 boîtes, revu dans 4 jours', e.b === 3 && Programme.acquis(e) && Programme.joursAvant(e, T) === 4);
  e = Programme.noter(Programme.noter(e, 'facile', T), 'facile', T);
  verifie('boîte plafonnée à 5 (16 jours)', e.b === 5 && Programme.joursAvant(e, T) === 16);
  verifie('« dur » : retour en boîte 1', Programme.noter(e, 'dur', T).b === 1);
  verifie('passages : du lent au tempo normal', Programme.passages(null).join() === '60,80,100' && Programme.passages({ b: 4 }).join() === '100');

  const vierge = Programme.seance(tous, {}, [], T);
  verifie('séance vierge : palier 1, échauffement + 2 nouveautés', vierge.palier.num === 1 && vierge.items.length === 3 &&
          vierge.items[0].raison === 'echauffement' && vierge.items.slice(1).every((x) => x.raison === 'nouveau'));
  verifie('séance vierge : rien hors du palier 1', vierge.items.every((x) => pals[0].ids.includes(x.id)));

  // 4 morceaux acquis au palier 1 → le palier 2 s'ouvre.
  const suivi = {};
  pals[0].ids.slice(0, 4).forEach((id) => { suivi[id] = { b: 3, t: T, n: 2 }; });
  const s2 = Programme.seance(tous, suivi, [], T + J);
  verifie('4 acquis au palier 1 → palier 2 ouvert', s2.palier.num === 2 && s2.paliers[1].ouvert && !s2.paliers[2].ouvert);

  // Un favori passe devant les autres nouveautés.
  const fav = pals[1].ids.filter((id) => Morceaux.get(id).chanson).slice(-1)[0];
  const s3 = Programme.seance(tous, suivi, [fav], T + J);
  verifie('♥ : le favori est la première nouveauté', s3.items.some((x) => x.id === fav && x.raison === 'favori'));

  // Révisions dues : favori d'abord.
  const dus = {};
  pals[0].ids.slice(4, 8).forEach((id, k) => { dus[id] = { b: 1, t: T - (k + 2) * J, n: 1 }; });
  const aimeDu = pals[0].ids[6];
  const s4 = Programme.seance(tous, dus, [aimeDu], T);
  const revs = s4.items.filter((x) => x.raison === 'revision' || x.raison === 'echauffement');
  verifie('révisions dues proposées, au plus 5 morceaux', revs.length >= 3 && s4.items.length <= 5);
  verifie('révisions : le favori avant les autres', s4.items.filter((x) => x.raison === 'revision')[0].id === aimeDu ||
          s4.items[0].id === aimeDu);
  verifie('beaucoup en cours → une seule nouveauté au plus', s4.items.filter((x) => x.raison === 'nouveau' || x.raison === 'favori').length <= 1);

  // Ressenti : consolider (descendre), rester, remonter.
  const p2 = pals[1].ids.filter((id) => !Morceaux.get(id).categorie || Morceaux.get(id).chanson);
  const p1 = pals[0].ids;
  const h = (ids, note) => ids.map((id) => ({ id, note, t: T }));
  verifie('ressenti : deux « dur » de suite au palier 2 → on consolide au palier 1',
          Programme.palierTravail(tous, h(p2.slice(0, 2), 'dur'), 1).niveau === 0 && Programme.seance(tous, suivi, [], T + J, h(p2.slice(0, 2), 'dur')).palier.num === 1);
  verifie('ressenti mitigé (dur, ça va, dur) : on reste au palier', Programme.palierTravail(tous, [...h([p2[0]], 'dur'), ...h([p2[1]], 'moyen'), ...h([p2[2]], 'dur')], 1).niveau === 1);
  verifie('consolidation : trois « ça va / facile » au palier 1 → on remonte au 2',
          Programme.palierTravail(tous, [...h(p2.slice(0, 2), 'dur'), ...h(p1.slice(0, 3), 'facile')], 1).niveau === 1);
  verifie('un morceau plus facile ne fait pas descendre', Programme.palierTravail(tous, h(p1.slice(0, 4), 'dur'), 1).niveau === 1);
  verifie('jamais au-dessus du plus haut palier ouvert', Programme.palierTravail(tous, h(p2.slice(0, 6), 'facile'), 1).niveau === 1);
  const sc = Programme.seance(tous, suivi, [], T + J, h(p2.slice(0, 2), 'dur'));
  verifie('séance en consolidation : nouveautés du palier 1 seulement, pas de défi', sc.travail.descendu &&
          sc.items.every((x) => pals[0].ids.includes(x.id) || x.raison === 'revision') && !sc.items.some((x) => x.raison === 'defi'));

  // Déjà joués : avant les nouveautés, même pas « dus », même pas notés.
  const pasDu = pals[0].ids.filter((id) => Morceaux.get(id).chanson || !Morceaux.get(id).categorie)[0];
  const lance = pals[2].ids.filter((id) => Morceaux.get(id).chanson)[0];
  const suiviC = { [pasDu]: { b: 2, t: T, n: 3 } };
  const sj = Programme.seance(tous, suiviC, [], T + 0.5 * J, [], { [lance]: { n: 2, t: T } });
  const pos = (id) => sj.items.findIndex((x) => x.id === id);
  verifie('déjà joués : commencés proposés « à continuer », même pas dus ou hors palier', sj.items.some((x) => x.id === pasDu && x.raison === 'continuer') &&
          sj.items.some((x) => x.id === lance && x.raison === 'continuer'));
  verifie('déjà joués : avant toute nouveauté', sj.items.filter((x) => x.raison === 'nouveau').every((x) => pos(x.id) > pos(pasDu) && pos(x.id) > pos(lance)));
  verifie('un morceau lancé n’est jamais proposé comme « nouveau »', !Programme.seance(tous, {}, [], T, [], { [pals[0].ids[3]]: { n: 1, t: T } }).items
          .some((x) => x.id === pals[0].ids[3] && x.raison === 'nouveau'));
  const plein = {};
  pals[0].ids.slice(0, 8).forEach((id, k) => { plein[id] = { n: 1, t: T - k * 1000 }; });
  const sp = Programme.seance(tous, {}, [], T, [], plein);
  verifie('beaucoup de morceaux commencés : pas de nouveauté, 5 au plus', sp.items.length <= 5 && !sp.items.some((x) => x.raison === 'nouveau'));
  verifie('acquis et pas dû : pas reproposé', !Programme.seance(tous, { [pasDu]: { b: 3, t: T, n: 4 } }, [], T + J, [], { [pasDu]: { n: 4, t: T } }).items.some((x) => x.id === pasDu));

  // Un favori du palier suivant : proposé en défi, lentement.
  const defi = Programme.seance(tous, {}, ['pouce-ch-santiano'], T).items.find((x) => x.raison === 'defi');
  verifie('favori du palier suivant : défi à 50 → 70 %', defi && defi.id === 'pouce-ch-santiano' && defi.passages.join() === '50,60,70');
}

console.log(`\n=== ${ok} réussis, ${ko} échoués ===`);
process.exit(ko ? 1 : 0);
