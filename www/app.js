/* Ma Guitare — assemblage de l'interface.
 *
 * Les modules font le travail (théorie, son, accords, tablature, leçons,
 * oreille) ; ce fichier ne fait que les afficher et enchaîner les
 * écrans. Quand quelque chose de musical est faux, c'est dans un module —
 * et c'est testé là-bas.
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  function el(tag, classe, texte) {
    var n = document.createElement(tag);
    if (classe) n.className = classe;
    if (texte != null) n.textContent = texte;
    return n;
  }
  function vide(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }

  var ecranCourant = 'accueil';

  // ------------------------------------------------------------ navigation
  /* Pile des écrans visités, pour le bouton retour (Android, télécommande,
   * geste retour du navigateur). `aller(nom, { retour: true })` revient sans
   * empiler. */
  var pile = [];
  /* Télé : chaque écran reçoit le focus à l'ouverture (sans lui, les flèches
   * ne font rien), et le retrouve au même endroit quand on y revient. */
  var rangFocus = {};
  function focusables(nom) { return Array.prototype.slice.call($('ecran-' + nom).querySelectorAll('button, summary, select, input, a[href], [tabindex]')); }
  function focusTele(nom, revenir) {
    if (!Tv.actif() || !window.DpadNav) return;
    setTimeout(function () {
      var ae = document.activeElement;
      if (nom !== ecranCourant || document.querySelector('.plein-ecran')) return;
      // L'écran a déjà placé son propre focus : on n'y touche pas.
      if (ae && ae !== document.body && $('ecran-' + nom).contains(ae)) return;
      var c = revenir && rangFocus[nom] >= 0 ? focusables(nom)[rangFocus[nom]] : null;
      if (!c || !DpadNav.estNavigable(c)) c = DpadNav.premierContenu();
      if (!c) return;
      DpadNav.focusSansClavier(c);
      if (revenir && c.scrollIntoView) c.scrollIntoView({ block: 'nearest' });
    }, 0);
  }
  function aller(nom, opts) {
    if ($('ecran-' + ecranCourant)) rangFocus[ecranCourant] = focusables(ecranCourant).indexOf(document.activeElement);
    if (!(opts && opts.retour) && nom !== ecranCourant) {
      // Revenir à l'écran d'où l'on vient (« ‹ Quitter » du pupitre…) est un
      // retour : on dépile, sinon le bouton retour y ramènerait en boucle.
      if (pile[pile.length - 1] === nom) pile.pop();
      else pile.push(ecranCourant);
      if (pile.length > 40) pile.shift();
      // Une entrée d'historique par écran : le geste « retour » du navigateur
      // (PWA) et la WebView de l'APK reviennent alors ici plutôt que de
      // quitter l'app.
      try { history.pushState({ ecran: nom }, ''); } catch (e) { /* file:// */ }
    }
    // Quitter un écran coupe ce qu'il faisait : rien de pire qu'un métronome
    // qui continue pendant qu'on lit une leçon.
    // Morceau ↔ pupitre : même lecture, deux vues — on ne coupe pas.
    var lecteur = ['morceau', 'pupitre'];
    if (ecranCourant === 'editeur' && nom !== 'editeur') Tablature.arreter();
    if (lecteur.indexOf(ecranCourant) !== -1 && lecteur.indexOf(nom) === -1) Tablature.arreter();
    // Quitter le lecteur termine l'enchaînement en cours.
    if (lecteur.indexOf(nom) === -1 && typeof arreterSession === 'function') arreterSession();
    // Le micro ne reste jamais ouvert hors de la page du morceau.
    if (nom !== 'morceau' && window.Ecoute) Ecoute.arreter();
    document.documentElement.classList.toggle('en-pupitre', nom === 'pupitre');

    ecranCourant = nom;
    Array.prototype.forEach.call(document.querySelectorAll('.ecran'), function (s) {
      s.classList.toggle('actif', s.id === 'ecran-' + nom);
    });
    Array.prototype.forEach.call(document.querySelectorAll('#onglets button'), function (b) {
      b.classList.toggle('actif', b.dataset.aller === nom);
    });
    window.scrollTo(0, 0);
    if (nom === 'accueil') rendreAccueil();
    if (nom === 'parcours') rendreParcours();
    if (nom === 'accords') rendreAccords();
    if (nom === 'morceaux') rendreMorceaux();
    if (nom === 'entrainement') rendreEntrainement();
    if (nom === 'programme') rendreProgramme();
    if (nom === 'oreille') rendreOreilleAccueil();
    if (nom === 'reglages') rendreReglages();
    if (nom === 'gammes') rendreGammes();
    majStats();
    focusTele(nom, !!(opts && opts.retour));
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-aller]');
    if (!b) return;
    // Les boutons « ‹ Morceaux », « ‹ Accords »… sont des retours : ils
    // dépilent au lieu d'empiler, sinon le bouton retour y ramènerait.
    if (b.classList.contains('retour')) {
      var k = pile.lastIndexOf(b.dataset.aller);
      if (k !== -1) pile.length = k;
      aller(b.dataset.aller, { retour: true });
    } else aller(b.dataset.aller);
  });

  /* Bouton retour. Dans l'ordre : fermer le plein écran, revenir à l'écran
   * précédent, sinon à l'accueil. Renvoie false à l'accueil, où il n'y a
   * plus rien à défaire (l'appelant décide alors de quitter). */
  function retour() {
    // Liste de choix ouverte à la télécommande (dpad-nav.js) : la fermer d'abord.
    var choix = $('dpadListe');
    if (choix) { choix.click(); return true; }
    var pe = document.querySelector('.partition.plein-ecran [aria-label="Quitter le plein écran"]');
    if (pe) { pe.click(); return true; }
    if (document.fullscreenElement && document.exitFullscreen) { try { document.exitFullscreen(); } catch (e) {} return true; }
    if (pile.length) { aller(pile.pop(), { retour: true }); return true; }
    if (ecranCourant !== 'accueil') { aller('accueil', { retour: true }); return true; }
    return false;
  }

  // Sur l'accueil : un premier appui prévient, le second quitte — on ne
  // ferme pas l'app par mégarde au milieu d'une séance.
  var quitterArme = 0;
  function messageBref(txt) {
    var t = document.createElement('div');
    t.className = 'toast-retour'; t.textContent = txt;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2000);
  }
  function retourOuQuitter(quitter) {
    if (retour()) { quitterArme = 0; return; }
    if (Date.now() - quitterArme < 2000) { quitter(); return; }
    quitterArme = Date.now();
    messageBref('Appuie encore sur retour pour quitter');
  }

  // APK (Capacitor) : bouton retour d'Android et de la télécommande TV. Le
  // plugin App remplace le comportement par défaut (quitter l'app).
  (function () {
    var cap = window.Capacitor;
    var App = cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins && cap.Plugins.App;
    if (!App || !App.addListener) return;
    try {
      var r = App.addListener('backButton', function () {
        retourOuQuitter(function () { (App.exitApp || App.minimizeApp).call(App); });
      });
      if (r && r.catch) r.catch(function () {});
    } catch (e) { /* plugin absent : la WebView revient dans l'historique */ }
  })();
  // Navigateur (PWA) et WebView sans plugin : le geste retour remonte
  // l'historique ; on suit avec la même logique. Si l'entrée retrouvée est
  // celle de l'écran courant, on ne faisait que quitter un calque (le plein
  // écran pose sa propre entrée, et la retire en se fermant) : rien à faire.
  window.addEventListener('popstate', function (e) {
    if (e.state && e.state.ecran === ecranCourant) return;
    retour();
  });
  // Clavier / télécommande dans un navigateur : Échap = retour.
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' && e.key !== 'GoBack' && e.key !== 'BrowserBack') return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return;
    if (retour()) e.preventDefault();
  });

  // ------------------------------------------- compteur de temps de pratique
  // Ne tourne que sur les écrans où l'on joue réellement, et s'arrête quand
  // l'app passe en arrière-plan : un compteur qui gonfle tout seul ne veut
  // plus rien dire.
  var ECRANS_PRATIQUE = ['entrainement', 'lecon', 'metronome', 'morceau', 'accords', 'accord', 'oreille', 'gammes', 'editeur', 'pupitre'];
  setInterval(function () {
    if (document.hidden) return;
    if (ECRANS_PRATIQUE.indexOf(ecranCourant) === -1) return;
    Store.ajouterSecondes(5);
    majStats();
  }, 5000);

  function majStats() {
    $('statSerie').textContent = Store.serie();
    $('statMinutes').textContent = Store.minutesDuJour();
  }

  // --------------------------------------------------------------- accueil
  var CONSEILS = [
    'Quinze minutes tous les jours valent mieux que deux heures le dimanche : ce sont les répétitions rapprochées qui installent un geste.',
    'Si un passage résiste, ralentis jusqu’à le réussir trois fois de suite. La vitesse est une conséquence, jamais un objectif.',
    'Coupe tes ongles de la main gauche. C’est la cause n°1 des notes qui frisent chez les débutants.',
    'Travaille les changements d’accords SANS jouer : les doigts seuls, en boucle, devant la télé.',
    'Accorde avant chaque séance. Une guitare fausse apprend de fausses habitudes à ton oreille.',
    'Le pouce de la main gauche reste derrière le manche, jamais par-dessus : sinon, les barrés seront impossibles.',
    'Joue debout de temps en temps : ça oblige la main gauche à tenir toute seule.'
  ];

  function rendreAccueil() {
    var p = Store.progression();
    var suivante = Lecons.suivante(p.lecons);
    var carte = vide($('carteReprendre'));
    // Le travail de Françoise d'abord : il se révise chaque jour.
    if (window.Entrainement) {
      var bt = bilanTravail();
      var finiT = bt.faites >= bt.total;
      carte.appendChild(el('h2', null, finiT ? '✓ Travail de Françoise fait aujourd’hui' : 'D’abord : le travail de Françoise'));
      carte.appendChild(el('p', 'aide', bt.faites + ' / ' + bt.total + ' coché' + (bt.faites > 1 ? 's' : '') + ' aujourd’hui' +
        (bt.serie ? ' · 🔥 ' + bt.serie + ' jour' + (bt.serie > 1 ? 's' : '') + ' d’affilée' : '') + '. À réviser chaque jour.'));
      var bE = el('button', 'btn large' + (finiT ? '' : ' primaire'), '💪 Travail du jour : ' + bt.faites + ' / ' + bt.total);
      bE.onclick = function () { aller('entrainement'); };
      carte.appendChild(bE);
    }
    if (suivante) {
      var hL = el('h2', 'apres-travail', window.Entrainement ? 'Ensuite : la leçon suivante' : 'À faire maintenant');
      carte.appendChild(hL);
      carte.appendChild(el('b', null, suivante.titre));
      carte.appendChild(el('p', 'aide', suivante.chapitre + ' · environ ' + suivante.minutes + ' min'));
      var travailFait = !window.Entrainement || bilanTravail().faites >= bilanTravail().total;
      var b = el('button', 'btn large' + (travailFait ? ' primaire' : ''), 'Commencer');
      b.onclick = function () { ouvrirLecon(suivante.id); };
      carte.appendChild(b);
    } else {
      carte.appendChild(el('h2', null, 'Parcours terminé'));
      carte.appendChild(el('p', 'aide', 'Toutes les leçons sont validées. Reprends les morceaux au métronome, et monte le tempo de cinq en cinq.'));
    }

    if (window.Programme) {
      var sp = programmeDuJour();
      var bP = el('button', 'btn large', '🪜 Programme du jour : ' + sp.items.filter(faitAujourdhui).length + ' / ' + sp.items.length +
        ' · palier ' + sp.palier.num);
      bP.onclick = function () { aller('programme'); };
      carte.appendChild(bP);
    }

    var obj = Store.reglages().objectifMinutes;
    var faites = Store.minutesDuJour();
    var prog = vide($('carteProgression'));
    prog.appendChild(el('h2', null, 'Aujourd’hui'));
    var barre = el('div', 'barre-objectif');
    var i = el('i');
    i.style.width = Math.min(100, Math.round(faites / obj * 100)) + '%';
    barre.appendChild(i);
    prog.appendChild(barre);
    prog.appendChild(el('p', 'aide', faites + ' min sur ' + obj + ' · ' +
      p.lecons.length + ' leçon' + (p.lecons.length > 1 ? 's' : '') + ' sur ' + Lecons.tous().length +
      ' · série de ' + Store.serie() + ' jour' + (Store.serie() > 1 ? 's' : '')));

    var conseil = vide($('carteConseil'));
    conseil.appendChild(el('h2', null, 'Le conseil du jour'));
    // Indexé sur la date : le même conseil toute la journée, un autre demain.
    var jour = Math.floor(Date.now() / 86400000);
    conseil.appendChild(el('p', null, CONSEILS[jour % CONSEILS.length]));
  }

  // ------------------------------------------------------------- programme
  /* Paliers, répétition espacée et favoris : la logique est dans
   * programme.js, ici seulement l'écran et les boutons de ressenti. */
  var RESSENTIS = [['dur', '😣 Dur'], ['moyen', '🙂 Ça va'], ['facile', '😎 Facile']];
  var RAISONS = { echauffement: '🔥 Échauffement', revision: '🔁 À revoir', continuer: '📈 Déjà commencé, à continuer', nouveau: '✨ Nouveau',
                  favori: '♥ Nouveau favori', defi: '🎯 Défi ♥ (palier suivant)' };

  function debutJour() { var d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function faitAujourdhui(it) { var e = Store.suivi()[it.id]; return !!e && e.t >= debutJour(); }

  function etatSuivi(id) {
    var e = Store.suivi()[id];
    if (!e) return 'pas commencé';
    if (e.b >= Programme.MAITRISE) return '★ maîtrisé';
    var j = Programme.joursAvant(e, Date.now());
    var txt = e.b >= Programme.ACQUIS ? '● acquis' : '◔ en cours';
    return txt + ' · ' + (j ? 'à revoir dans ' + j + ' j' : 'à revoir');
  }

  // Figée pour la journée : la liste ne doit pas changer à chaque note. Un
  // nouveau ♥ la refait (c'est voulu : il passe devant), en gardant ce qui
  // est déjà joué aujourd'hui.
  function programmeDuJour(refaire) {
    var tous = Morceaux.tous();
    var aimes = Store.aimes();
    var calc = Programme.seance(tous, Store.suivi(), aimes, Date.now(), Store.ressentis(), Store.joues());
    var r = Store.seanceProgramme();
    // v2 : les morceaux commencés passent avant les nouveautés.
    var valide = r && r.v === 2 && r.jour === Store.jourCourant() && r.items.every(function (it) { return Morceaux.get(it.id); });
    // Un nouveau ♥ ou un changement de palier (ressenti) refait la séance.
    if (!refaire && valide && r.aimes === aimes.join(',') && r.palier === calc.palier.num) {
      calc.items = r.items;
      return calc;
    }
    if (!refaire && valide) {
      var faits = r.items.filter(function (it) {
        return faitAujourdhui(it) && !calc.items.some(function (x) { return x.id === it.id; });
      });
      calc.items = faits.concat(calc.items);
    }
    Store.sauverSeanceProgramme({ v: 2, jour: Store.jourCourant(), items: calc.items, aimes: aimes.join(','), palier: calc.palier.num });
    return calc;
  }

  function palierDeTravail() {
    return Programme.seance(Morceaux.tous(), Store.suivi(), Store.aimes(), Date.now(), Store.ressentis(), Store.joues()).palier.num;
  }
  function noterRessenti(id, note) {
    var avant = Morceaux.get(id) ? palierDeTravail() : null;
    Store.noterSuivi(id, Programme.noter(Store.suivi()[id], note, Date.now()));
    Store.ajouterRessenti({ id: id, note: note, t: Date.now() });
    if (avant == null) return;
    var apres = palierDeTravail();
    if (apres < avant) messageBref('⬇ C’était difficile : le programme consolide au palier ' + apres + ' avant de remonter.');
    else if (apres > avant) messageBref('⬆ Bien joué : le programme remonte au palier ' + apres + '.');
  }

  function boutonsRessenti(id, apres) {
    return RESSENTIS.map(function (r) {
      var b = el('button', 'btn', r[1]);
      b.onclick = function () { noterRessenti(id, r[0]); if (apres) apres(r[0]); };
      return b;
    });
  }

  /* Sous le titre d'un morceau : ♥ et « comment c'était ? ». */
  function blocRessenti(id) {
    var d = el('div', 'ressenti');
    function rendre() {
      vide(d);
      var oui = Store.aime(id);
      var bAime = el('button', 'btn aime' + (oui ? ' actif' : ''), oui ? '♥ J’aime' : '♡ J’aime');
      bAime.setAttribute('aria-pressed', oui ? 'true' : 'false');
      bAime.onclick = function () { Store.aimer(id, !Store.aime(id)); rendre(); };
      d.appendChild(bAime);
      if (!Morceaux.get(id)) return;
      d.appendChild(el('span', 'ressenti-etat', 'Après l’avoir joué : '));
      boutonsRessenti(id, function () { rendre(); }).forEach(function (b) { d.appendChild(b); });
      d.appendChild(el('small', 'ressenti-etat', etatSuivi(id)));
    }
    rendre();
    return d;
  }

  /* Pour un morceau commencé : la prochaine étape non cochée de « Apprendre
   * pas à pas » (null si rien n'est coché encore ou si tout l'est). */
  function etapeSuivante(p) {
    var faites = Store.etapesFaites(p.id);
    if (!faites.length) return null;
    var nb = Math.max(1, Math.ceil(Tablature.duree_totale(p) / Tablature.noiresParMesure(p)));
    var etapes = Morceaux.etapes(p, nb);
    for (var k = 0; k < etapes.length; k++) {
      if (faites.indexOf(k) === -1) return { num: k + 1, total: etapes.length, titre: etapes[k].titre };
    }
    return null;
  }

  function lancerProgramme(items) {
    var ids = [], pcts = [], etiquettes = [];
    items.forEach(function (it) {
      it.passages.forEach(function (pct, k) {
        ids.push(it.id); pcts.push(pct);
        etiquettes.push('passage ' + (k + 1) + '/' + it.passages.length + ' à ' + pct + ' %');
      });
    });
    if (ids.length) lancerListe({ nom: 'Programme du jour', morceaux: ids, pcts: pcts, etiquettes: etiquettes, programme: true });
  }

  function rendreProgramme(refaire) {
    var h = vide($('pageProgramme'));
    var sp = programmeDuJour(refaire);
    var aimes = Store.aimes();
    var suivi = Store.suivi();

    var tete = el('div', 'carte accent');
    tete.appendChild(el('h2', null, '🪜 Séance du jour'));
    tete.appendChild(el('p', 'aide', 'Palier ' + sp.palier.num + ' — ' + sp.palier.nom + ' : ' + sp.palier.but));
    if (window.Entrainement) {
      var bt = bilanTravail();
      var rappel = el('div', 'liste-ligne' + (bt.faites >= bt.total ? ' fait' : ''));
      var tr = el('span');
      tr.appendChild(el('b', null, (bt.faites >= bt.total ? '✓ ' : '') + '💪 D’abord : le travail de Françoise'));
      tr.appendChild(el('small', null, bt.faites + ' / ' + bt.total + ' aujourd’hui · à réviser chaque jour, avant la séance'));
      rappel.appendChild(tr);
      var bR = el('button', 'btn', '▶');
      bR.setAttribute('aria-label', 'Ouvrir le travail de Françoise');
      bR.onclick = function () { aller('entrainement'); };
      rappel.appendChild(bR);
      tete.appendChild(rappel);
    }
    // Adapté au ressenti : on consolide un palier en dessous, ou on y reste.
    if (sp.travail.descendu) {
      tete.appendChild(el('p', 'consolide', '⬇ Tes derniers morceaux étaient difficiles : la séance consolide au palier ' + sp.palier.num +
        ' (le palier ' + sp.palierHaut.num + ' reste ouvert). Encore ' + sp.travail.pourRemonter + ' morceau' + (sp.travail.pourRemonter > 1 ? 'x' : '') +
        ' réussi' + (sp.travail.pourRemonter > 1 ? 's' : '') + ' (« ça va » ou « facile ») et on remonte.'));
    } else if (sp.travail.dur > 0 && sp.palier.num > 1) {
      tete.appendChild(el('p', 'aide', 'Un morceau difficile à ce palier : encore un « dur » et la séance redescendra d’un palier pour consolider.'));
    }
    var restants = sp.items.filter(function (it) { return !faitAujourdhui(it); });
    sp.items.forEach(function (it) {
      var p = Morceaux.get(it.id);
      var li = el('div', 'liste-ligne' + (faitAujourdhui(it) ? ' fait' : ''));
      var t = el('span');
      t.appendChild(el('b', null, (faitAujourdhui(it) ? '✓ ' : '') + p.titre));
      t.appendChild(el('small', null, RAISONS[it.raison] + ' · ' + it.passages.length + ' passage' + (it.passages.length > 1 ? 's' : '') +
        ' : ' + it.passages.join(' → ') + ' %'));
      var suite = etapeSuivante(p);
      if (suite) t.appendChild(el('small', null, '🎯 Pas à pas : étape ' + suite.num + '/' + suite.total + ' — ' + suite.titre));
      li.appendChild(t);
      var b = el('button', 'btn', '▶');
      b.setAttribute('aria-label', 'Ouvrir ' + p.titre);
      b.onclick = function () { lancerProgramme([it]); };
      li.appendChild(b);
      tete.appendChild(li);
    });
    if (!sp.items.length) tete.appendChild(el('p', 'aide', 'Rien à revoir aujourd’hui : tout est consolidé. Reviens demain, ou ouvre un morceau du palier ci-dessous.'));
    var act = el('div', 'actions');
    if (restants.length) {
      var bGo = el('button', 'btn primaire', '▶ Lancer la séance (' + restants.length + ' morceau' + (restants.length > 1 ? 'x' : '') + ')');
      bGo.onclick = function () { lancerProgramme(restants); };
      act.appendChild(bGo);
    } else if (sp.items.length) {
      act.appendChild(el('b', null, '🎉 Séance terminée !'));
    }
    var bRe = el('button', 'btn', '🔄 Nouvelle séance');
    bRe.onclick = function () { rendreProgramme(true); };
    act.appendChild(bRe);
    tete.appendChild(act);
    tete.appendChild(el('p', 'aide', 'Les morceaux que tu as déjà joués passent en premier, jusqu’à ce qu’ils soient acquis ; les nouveautés prennent les places qui restent. Chaque morceau se joue plusieurs fois, du plus lent au tempo normal. À la fin, dis comment c’était : « dur » le ramène demain, « facile » l’espace de plus en plus (1, 2, 4, 8, 16 jours). Tes ♥ passent en premier.'))
    h.appendChild(tete);

    var palierDe = {};
    sp.paliers.forEach(function (pal) { pal.ids.forEach(function (id) { palierDe[id] = pal; }); });

    var fav = el('div', 'carte');
    fav.appendChild(el('h2', null, '♥ Mes favoris'));
    var favs = aimes.filter(function (id) { return Morceaux.get(id); });
    if (!favs.length) fav.appendChild(el('p', 'aide', 'Touche « ♡ J’aime » sous le titre d’un morceau : il passera en priorité dans tes séances, et tu verras ici le chemin pour y arriver.'));
    favs.forEach(function (id) {
      var pal = palierDe[id];
      var b = el('button', 'ligne-morceau');
      var t = el('span');
      t.appendChild(el('b', null, '♥ ' + Morceaux.get(id).titre));
      var precedent = sp.paliers[pal.num - 2];
      t.appendChild(el('small', null, 'Palier ' + pal.num + ' · ' + (pal.ouvert ? etatSuivi(id)
        : '🔒 encore ' + chemin(sp.paliers, pal.num) + ' morceau(x) à acquérir avant d’y être' + (precedent && !precedent.ouvert ? '' : ' — tu peux déjà l’essayer lentement'))));
      b.appendChild(t);
      b.onclick = function () { ouvrirMorceau(id); };
      fav.appendChild(b);
    });
    h.appendChild(fav);

    sp.paliers.forEach(function (pal) {
      var d = el('details', 'carte palier' + (pal.ouvert ? '' : ' ferme'));
      d.open = pal.num === sp.palier.num;
      d.appendChild(el('summary', null, (pal.ouvert ? '' : '🔒 ') + 'Palier ' + pal.num + ' · ' + pal.nom +
        ' — ' + pal.acquis + ' / ' + pal.ids.length + ' acquis'));
      d.appendChild(el('p', 'aide', pal.but + (pal.ouvert ? ' Palier suivant : ' + pal.seuil + ' morceaux acquis.' : '')));
      pal.ids.forEach(function (id) {
        var p = Morceaux.get(id), e = suivi[id];
        var b = el('button', 'ligne-morceau');
        var t = el('span');
        var marque = !e ? '○ ' : e.b >= Programme.MAITRISE ? '★ ' : e.b >= Programme.ACQUIS ? '● ' : '◔ ';
        t.appendChild(el('b', null, marque + (aimes.indexOf(id) !== -1 ? '♥ ' : '') + p.titre));
        t.appendChild(el('small', null, p.sous_titre || ''));
        b.appendChild(t);
        b.appendChild(el('span', 'niveau', e ? etatSuivi(id).split(' · ')[0] : 'à découvrir'));
        b.onclick = function () { ouvrirMorceau(id); };
        d.appendChild(b);
      });
      h.appendChild(d);
    });
    h.appendChild(el('p', 'aide', '○ pas commencé · ◔ en cours · ● acquis · ★ maîtrisé. Les paliers fermés restent ouverts à la curiosité : c’est seulement le programme qui attend.'));
  }

  // Morceaux encore à acquérir dans les paliers qui précèdent `num`.
  function chemin(pals, num) {
    var n = 0;
    for (var k = 0; k < num - 1; k++) n += Math.max(0, pals[k].seuil - pals[k].acquis);
    return n;
  }

  // ---------------------------------------------------------- entraînement
  /* Les devoirs du cours, à refaire chaque jour. Chaque exercice se coche
   * (une case par variante : en regardant, yeux fermés…) ; les cases
   * repartent à zéro chaque matin, l'historique reste pour la série. */
  /* Travail de Françoise : où en est-on aujourd'hui, depuis combien de jours
   * d'affilée, et quelles tablatures enchaîner pour tout réviser. */
  function bilanTravail() {
    var jour = Store.entrainementJour(), tous = Entrainement.tous();
    var total = tous.reduce(function (t, e) { return t + Entrainement.cases(e); }, 0);
    var faites = tous.reduce(function (t, e) { return t + Math.min(Entrainement.cases(e), (jour[e.id] || []).length); }, 0);
    // Série : jours consécutifs avec du travail coché, jusqu'à aujourd'hui
    // (ou hier, si rien n'est encore coché aujourd'hui).
    var jours = Store.joursEntrainement(), serie = 0;
    var d = new Date(); d.setHours(12, 0, 0, 0);
    var cle = function (x) { return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2); };
    if (jours.indexOf(cle(d)) === -1) d.setDate(d.getDate() - 1);
    while (jours.indexOf(cle(d)) !== -1) { serie++; d.setDate(d.getDate() - 1); }
    return { total: total, faites: faites, serie: serie, jours: jours.length };
  }
  // Les tablatures du travail, dans l'ordre de l'écran (priorité d'abord) ;
  // `restants` : seulement celles des exercices pas encore cochés aujourd'hui.
  function tablaturesTravail(restants) {
    var jour = Store.entrainementJour(), ids = [];
    Entrainement.tous().forEach(function (e) {
      if (!e.morceau || !Morceaux.get(e.morceau) || ids.indexOf(e.morceau) !== -1) return;
      if (restants && (jour[e.id] || []).length >= Entrainement.cases(e)) return;
      ids.push(e.morceau);
    });
    return ids;
  }
  function boutonReviserTravail(classe) {
    var restants = tablaturesTravail(true), ids = restants.length ? restants : tablaturesTravail(false);
    var b = el('button', classe || 'btn primaire', '▶ Réviser ' + (restants.length ? 'ce qui reste' : 'tout le travail') + ' (' + ids.length + ' tablature' + (ids.length > 1 ? 's' : '') + ' à la suite)');
    b.onclick = function () { lancerListe({ nom: 'Travail de Françoise', morceaux: ids, pct: null, boucle: false }); };
    return b;
  }

  var ETATS_ENTRAINEMENT = { nouveau: 'NOUVEAU', continuer: 'à continuer', pasvu: 'pas encore vu en cours', idee: '💡 idée de l’app', semaine: '📅 semaines précédentes' };

  function texteSerie(bilan) {
    return bilan.serie ? '🔥 ' + bilan.serie + ' jour' + (bilan.serie > 1 ? 's' : '') + ' d’affilée : continue demain !'
      : 'Le travail de Françoise se révise chaque jour : coche au moins un exercice pour lancer ta série.';
  }
  // Après une case cochée : seulement les compteurs du haut, sans toucher au reste.
  function majCompteursTravail() {
    var h = $('pageEntrainement'), b = bilanTravail();
    var jours = Store.joursEntrainement().length;
    var barre = h.querySelector('.travail-barre'), compte = h.querySelector('.travail-compte'), serie = h.querySelector('.serie-travail');
    if (barre) barre.style.width = Math.round(b.faites / b.total * 100) + '%';
    if (compte) compte.textContent = 'Aujourd’hui : ' + b.faites + ' / ' + b.total + ' · ' + jours + ' jour' + (jours > 1 ? 's' : '') + ' d’entraînement en tout';
    if (serie) serie.textContent = texteSerie(b);
    // Le bouton « Réviser » change de texte et de liste, sans être remplacé :
    // remplacer un élément en haut de page la ferait bouger.
    var ancien = h.querySelector('.travail-reviser');
    if (ancien) { var nb = boutonReviserTravail(); ancien.textContent = nb.textContent; ancien.onclick = nb.onclick; }
  }
  // Reconstruire la page en gardant la position et la sélection.
  function rafraichirTravail() {
    var y = window.scrollY || window.pageYOffset || 0;
    var f = document.activeElement, cle = f && f.getAttribute && f.getAttribute('aria-label');
    rendreEntrainement();
    if (window.scrollTo) { try { window.scrollTo(0, y); } catch (e) {} }
    if (cle) {
      var cible = [].filter.call($('pageEntrainement').querySelectorAll('[aria-label]'), function (x) { return x.getAttribute('aria-label').replace(/^(Arrêter|Lancer) /, '') === cle.replace(/^(Arrêter|Lancer) /, ''); })[0];
      if (cible && cible.focus) cible.focus();
    }
  }

  function rendreEntrainement() {
    var h = vide($('pageEntrainement'));
    var jour = Store.entrainementJour();
    var tous = Entrainement.tous();
    var total = tous.reduce(function (t, e) { return t + Entrainement.cases(e); }, 0);
    var faites = tous.reduce(function (t, e) { return t + (jour[e.id] || []).length; }, 0);
    var jours = Store.joursEntrainement();
    var tete = el('div', 'carte');
    tete.appendChild(el('h2', null, '💪 Travail récurrent'));
    tete.appendChild(el('p', 'aide', 'Le travail donné en cours, à refaire chaque jour, en commençant par ce qui est à travailler en priorité. Coche-le au fur et à mesure : les cases repartent à zéro demain.'));
    var barre = el('div', 'barre-objectif');
    var i = el('i', 'travail-barre'); i.style.width = Math.round(faites / total * 100) + '%';
    barre.appendChild(i);
    tete.appendChild(barre);
    tete.appendChild(el('p', 'aide travail-compte', 'Aujourd’hui : ' + faites + ' / ' + total + ' · ' + jours.length + ' jour' + (jours.length > 1 ? 's' : '') + ' d’entraînement en tout'));
    var bilan = bilanTravail();
    tete.appendChild(el('p', 'serie-travail', texteSerie(bilan)));
    var actT = el('div', 'actions');
    var bRev = boutonReviserTravail();
    bRev.classList.add('travail-reviser');
    actT.appendChild(bRev);
    var bM = el('button', 'btn', '🥁 Métronome et boîte à rythmes');
    bM.onclick = function () { aller('metronome'); };
    actT.appendChild(bM);
    tete.appendChild(actT);
    h.appendChild(tete);

    Entrainement.groupes().forEach(function (g) {
      h.appendChild(el('h3', 'titre-groupe', g.titre));
      if (g.intro) h.appendChild(el('p', 'aide', g.intro));
      g.exercices.forEach(function (e) {
        var c = el('div', 'carte exercice' + ((jour[e.id] || []).length === Entrainement.cases(e) ? ' fait' : ''));
        var t = el('div', 'exercice-titre');
        t.appendChild(el('b', null, e.titre));
        if (e.etat) t.appendChild(el('span', 'etat-' + e.etat, ETATS_ENTRAINEMENT[e.etat]));
        c.appendChild(t);
        var ul = el('ul');
        e.consignes.forEach(function (x) { ul.appendChild(el('li', null, x)); });
        c.appendChild(ul);
        if (e.quiz) c.appendChild(quizEntrainement(e.quiz));
        if (e.tempos || e.rythme) c.appendChild(blocTempos(e));
        var coches = el('div', 'exercice-coches');
        (e.variantes || ['Fait aujourd’hui']).forEach(function (v, k) {
          var l = el('label', 'ligne-coche');
          var cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = (jour[e.id] || []).indexOf(k) !== -1;
          // Mise à jour sur place (la carte et les compteurs) : reconstruire
          // la page la faisait remonter en haut, et perdait la sélection à la
          // télécommande.
          cb.onchange = function () {
            Store.cocherEntrainement(e.id, k, cb.checked);
            c.classList.toggle('fait', (Store.entrainementJour()[e.id] || []).length >= Entrainement.cases(e));
            majCompteursTravail();
          };
          l.appendChild(cb);
          l.appendChild(document.createTextNode(e.variantes ? (k + 1) + '. ' + v : v));
          coches.appendChild(l);
        });
        c.appendChild(coches);
        if (e.morceau && Morceaux.get(e.morceau)) {
          var b = el('button', 'btn', '🎼 Tablature : ' + Morceaux.get(e.morceau).titre);
          b.onclick = function () { ouvrirMorceau(e.morceau); };
          c.appendChild(b);
        }
        h.appendChild(c);
      });
    });

    // Notes de cours : ce que le professeur donne la semaine suivante.
    var notes = el('div', 'carte');
    notes.appendChild(el('h3', null, '📝 Mes notes de cours'));
    var ta = document.createElement('textarea');
    ta.className = 'notes-cours'; ta.rows = 6;
    ta.placeholder = 'Recopie ici les consignes du prochain cours…';
    ta.value = Store.notesCours();
    ta.oninput = function () { Store.notesCours(ta.value); };
    notes.appendChild(ta);
    h.appendChild(notes);
  }

  /* Les tempos du cours, à lancer sans quitter l'exercice : métronome (clic)
   * et boîte à rythmes. Le bouton du tempo qui joue devient « ■ » (stop). */
  function blocTempos(e) {
    var d = el('div', 'tempos-exercice');
    function ligne(libelle, style, tempos) {
      var l = el('div', 'tempos-ligne');
      l.appendChild(el('span', 'tempos-libelle', libelle));
      tempos.forEach(function (t) {
        var cours = tempoEnCours();
        var actif = cours && cours.tempo === t && cours.style === style;
        var b = el('button', 'btn' + (actif ? ' primaire' : ''), actif ? '■ ' + t : '♩ ' + t);
        b.setAttribute('aria-label', (actif ? 'Arrêter ' : 'Lancer ') + libelle + ' à ' + t);
        b.onclick = function () {
          if (actif) arreterMetro(); else lancerTempo(t, style);
          rafraichirTravail();
        };
        l.appendChild(b);
      });
      d.appendChild(l);
    }
    if (e.tempos) ligne('🥁 Métronome', 'clic', e.tempos);
    if (e.rythme) ligne('🥁 Boîte à rythmes (rock groove)', e.rythme.style, e.rythme.tempos);
    return d;
  }

  // Révision « par cœur » : on montre la question, la réponse se dévoile.
  function quizEntrainement(paires) {
    var d = el('div', 'quiz');
    var q = el('b', 'quiz-question'), r = el('span', 'quiz-reponse');
    var bRep = el('button', 'btn', 'Réponse'), bSuiv = el('button', 'btn', 'Interroge-moi');
    var k = -1;
    function suivante() {
      var n; do { n = Math.floor(Math.random() * paires.length); } while (paires.length > 1 && n === k);
      k = n; q.textContent = paires[k][0] + ' = ?'; r.textContent = ''; bRep.disabled = false;
    }
    bSuiv.onclick = suivante;
    bRep.onclick = function () { if (k >= 0) { r.textContent = paires[k][1]; bRep.disabled = true; } };
    bRep.disabled = true;
    q.textContent = 'Révise par cœur :';
    d.appendChild(q); d.appendChild(r);
    var a = el('div', 'actions'); a.appendChild(bSuiv); a.appendChild(bRep);
    d.appendChild(a);
    return d;
  }

  // -------------------------------------------------------------- parcours
  function rendreParcours() {
    var faites = Store.progression().lecons;
    var hote = vide($('listeParcours'));
    Lecons.chapitres().forEach(function (ch) {
      var bloc = el('div', 'chapitre');
      bloc.appendChild(el('h3', null, ch.nom));
      ch.lecons.forEach(function (l) {
        var b = el('button', 'ligne-lecon' + (faites.indexOf(l.id) !== -1 ? ' faite' : ''));
        var puce = el('span', 'puce', faites.indexOf(l.id) !== -1 ? '✓' : '');
        b.appendChild(puce);
        var txt = el('span');
        txt.appendChild(el('b', null, l.titre));
        txt.appendChild(el('small', null, l.minutes + ' min · ' + libelleExercice(l.exercice)));
        b.appendChild(txt);
        b.onclick = function () { ouvrirLecon(l.id); };
        bloc.appendChild(b);
      });
      hote.appendChild(bloc);
    });
  }

  function libelleExercice(ex) {
    // Un objet-dictionnaire évaluerait TOUTES ses valeurs, y compris
    // `ex.ref.join(...)` quand `ref` est une simple chaîne : c'est la panne
    // qu'avait attrapée le test d'interface.
    switch (ex.type) {
      case 'reference': return 'cordes de référence';
      case 'metronome': return 'métronome';
      case 'accord': return 'accord ' + ex.ref;
      case 'changements': return 'changements ' + ex.ref.join(' ↔ ');
      case 'morceau': return 'morceau';
      case 'oreille': return 'oreille';
      default: return ex.type;
    }
  }

  // ---------------------------------------------------------------- leçon
  function ouvrirLecon(id) {
    var l = Lecons.get(id);
    if (!l) return;
    var hote = vide($('detailLecon'));
    hote.appendChild(el('h2', null, l.titre));
    hote.appendChild(el('p', 'aide', l.chapitre + ' · ' + l.minutes + ' min'));
    // Le schéma d'abord : sur une position de main, un dessin fait en une
    // seconde ce que le paragraphe met trois phrases à dire.
    (l.images || []).forEach(function (id) {
      var boite = el('div');
      boite.innerHTML = Illustrations.rendre(id);
      hote.appendChild(boite);
    });
    hote.appendChild(el('div', 'lecon-texte', l.texte));

    var carteEx = el('div', 'carte');
    carteEx.appendChild(el('h3', null, 'Exercice'));
    carteEx.appendChild(el('p', null, l.exercice.consigne));
    carteEx.appendChild(widgetExercice(l.exercice));
    hote.appendChild(carteEx);

    var faites = Store.progression().lecons;
    var fait = faites.indexOf(l.id) !== -1;
    var valider = el('button', 'btn ' + (fait ? '' : 'primaire') + ' large',
      fait ? '✓ ' + l.validation : l.validation);
    valider.onclick = function () {
      Store.marquerLecon(l.id, !fait);
      ouvrirLecon(l.id);
      majStats();
    };
    hote.appendChild(valider);
    aller('lecon');
  }

  function widgetExercice(ex) {
    var boite = el('div');
    if (ex.type === 'accord') {
      var a = Accords.get(ex.ref);
      var d = el('div', 'grand-diagramme');
      d.innerHTML = Accords.svg(a, { largeur: 200 });
      boite.appendChild(d);
      var m = el('div');
      m.innerHTML = Illustrations.mainAccord(a, { largeur: 300 }) +
                    Illustrations.positionSurGuitare(a, { largeur: 620 });
      boite.appendChild(m);
      boite.appendChild(boutonJouerAccord(a));
    } else if (ex.type === 'morceau') {
      var b = el('button', 'btn primaire large', 'Ouvrir « ' + Morceaux.get(ex.ref).titre + ' »');
      b.onclick = function () { ouvrirMorceau(ex.ref); };
      boite.appendChild(b);
    } else if (ex.type === 'changements') {
      boite.appendChild(widgetChangements(ex));
    } else if (ex.type === 'reference') {
      boite.appendChild(cordesReference());
    } else if (ex.type === 'metronome') {
      var bm = el('button', 'btn primaire large', 'Ouvrir le métronome');
      bm.onclick = function () { if (ex.tempo) reglerTempo(ex.tempo); aller('metronome'); };
      boite.appendChild(bm);
    } else if (ex.type === 'oreille') {
      var bo = el('button', 'btn primaire large', 'Lancer le jeu d’écoute');
      bo.onclick = function () { aller('oreille'); demarrerOreille(ex.ref); };
      boite.appendChild(bo);
    }
    return boite;
  }

  function boutonJouerAccord(a) {
    var b = el('button', 'btn large', '▶ Écouter l’accord');
    b.onclick = function () { Audio5.jouerAccord(a.frettes, { timbre: Store.reglages().timbre }); envoyerCast(); };
    return b;
  }

  /* Exercice « changements » : une minute, on compte les allers-retours entre
   * deux accords. C'est la seule mesure objective du progrès d'un débutant,
   * et elle motive bien plus qu'un « c'est mieux ». */
  function widgetChangements(ex) {
    var boite = el('div');
    var paire = ex.ref.join('-');
    var diag = el('div', 'actions');
    ex.ref.forEach(function (id) {
      var d = el('div');
      d.style.width = '46%';
      d.innerHTML = Illustrations.mainAccord(Accords.get(id), { largeur: 260 }) +
        '<div style="text-align:center;font-weight:700">' + id + '</div>';
      diag.appendChild(d);
    });
    boite.appendChild(diag);

    var compteur = el('div', 'metro-tempo', '0');
    var etat = el('div', 'aide', 'Record : ' + Store.record(paire) + ' · objectif ' + (ex.objectif || 20));
    boite.appendChild(compteur);
    boite.appendChild(etat);

    var n = 0, chrono = null, restant = 60;
    var plus = el('button', 'btn primaire large', 'Compter un changement (+1)');
    var demarrer = el('button', 'btn large', '⏱ Démarrer une minute');
    plus.disabled = true;
    plus.onclick = function () { n++; compteur.textContent = n; };
    demarrer.onclick = function () {
      if (chrono) return;
      n = 0; restant = 60; compteur.textContent = '0';
      plus.disabled = false;
      chrono = setInterval(function () {
        restant--;
        etat.textContent = restant + ' s restantes · record ' + Store.record(paire);
        if (restant <= 0) {
          clearInterval(chrono); chrono = null; plus.disabled = true;
          var record = Store.record(paire, n);
          etat.textContent = n + ' changements. Record : ' + record + '.';
        }
      }, 1000);
    };
    boite.appendChild(plus);
    boite.appendChild(demarrer);
    return boite;
  }

  // -------------------------------------------------------------- accords
  var filtreAccords = 'tous';
  function rendreAccords() {
    var familles = ['tous'];
    Accords.tous().forEach(function (a) { if (familles.indexOf(a.famille) === -1) familles.push(a.famille); });
    var f = vide($('filtresAccords'));
    familles.forEach(function (nom) {
      var b = el('button', filtreAccords === nom ? 'actif' : '', nom === 'tous' ? 'Tous' : nom);
      b.onclick = function () { filtreAccords = nom; rendreAccords(); };
      f.appendChild(b);
    });

    var g = vide($('grilleAccords'));
    Accords.tous()
      .filter(function (a) { return filtreAccords === 'tous' || a.famille === filtreAccords; })
      .sort(function (a, b) { return a.rang - b.rang; })
      .forEach(function (a) {
        var v = el('button', 'accord-vignette');
        v.innerHTML = Accords.svg(a, { largeur: 110 });
        v.appendChild(el('b', null, a.id));
        v.appendChild(el('small', null, a.fr));
        v.onclick = function () { ouvrirAccord(a.id); };
        g.appendChild(v);
      });
  }

  function ouvrirAccord(id) {
    var a = Accords.get(id);
    var h = vide($('detailAccord'));
    h.appendChild(el('h2', null, a.id + ' — ' + a.fr));
    var d = el('div', 'grand-diagramme');
    d.innerHTML = Accords.svg(a, { largeur: 260 });
    h.appendChild(d);
    // Le diagramme dit quelle case ; le dessin de main dit comment s'y poser.
    // Les deux côte à côte, parce que c'est le passage de l'un à l'autre qui
    // pose problème au début.
    var main = el('div');
    main.innerHTML = Illustrations.mainAccord(a, { largeur: 320 });
    h.appendChild(main);
    h.appendChild(el('p', 'schema-legende', 'Position de la main gauche. Le pouce reste derrière le manche (en pointillé) : on ne le voit pas de face.'));
    // Et où tout cela tombe sur l'instrument : « case 2 » ne veut rien dire
    // tant qu'on n'a pas vu que c'est juste après la tête.
    var surGuitare = el('div');
    surGuitare.innerHTML = Illustrations.positionSurGuitare(a, { largeur: 640 });
    h.appendChild(surGuitare);
    h.appendChild(el('p', 'schema-legende', 'La même position, replacée sur la guitare entière.'));
    h.appendChild(el('p', 'aide', 'Notes : ' + Accords.notes(a).join(' · ')));
    if (a.barre) h.appendChild(el('p', 'aide', 'Barré : index à plat sur la case ' + a.barre.frette + ', cordes ' + a.barre.de + ' à ' + a.barre.a + '.'));
    var muettes = a.frettes.map(function (f, i) { return f === -1 ? (i + 1) : null; }).filter(Boolean);
    if (muettes.length) h.appendChild(el('p', 'aide', 'Corde' + (muettes.length > 1 ? 's' : '') + ' à ne pas jouer : ' + muettes.join(', ') + '.'));

    var actions = el('div', 'actions');
    var bJouer = el('button', 'btn primaire', '▶ Gratté');
    bJouer.onclick = function () { Audio5.jouerAccord(a.frettes, { timbre: Store.reglages().timbre }); };
    var bArp = el('button', 'btn', '▶ Arpégé');
    bArp.onclick = function () { Audio5.jouerAccord(a.frettes, { ecart: 0.28, duree: 3, timbre: Store.reglages().timbre }); };
    var bNotes = el('button', 'btn', '▶ Corde par corde');
    bNotes.onclick = function () { Audio5.jouerAccord(a.frettes, { ecart: 0.7, duree: 1.2, timbre: Store.reglages().timbre }); };
    actions.appendChild(bJouer); actions.appendChild(bArp); actions.appendChild(bNotes);
    h.appendChild(actions);

    // Le travailler en musique : les exercices d'accords qui l'utilisent.
    var avec = Morceaux.tous().filter(function (p) {
      return p.categorie === 'accords' && p.mains.gauche.some(function (g) { return g.id === a.id; });
    });
    if (avec.length) {
      h.appendChild(el('h3', null, 'S’entraîner avec cet accord'));
      var liste = el('div', 'actions');
      avec.forEach(function (p) {
        var b = el('button', 'btn', '🎸 ' + p.titre);
        b.onclick = function () { ouvrirMorceau(p.id); };
        liste.appendChild(b);
      });
      h.appendChild(liste);
    }

    aller('accord');
    if (Cast.connecte()) Cast.afficherAccord(a.id);
  }

  // ------------------------------------------------- cordes de référence
  /* Pas d'accordeur au micro : l'app joue les six cordes à vide, et on
   * accorde à l'oreille (méthode dans la leçon « Accorder »). */
  function jouerReference() {
    for (var n = 6, i = 0; n >= 1; n--, i++) {
      Audio5.jouerCase(n, 0, { retard: i * 0.9, duree: 2.4, timbre: Store.reglages().timbre });
    }
  }
  function cordesReference() {
    var d = el('div');
    var h = el('div', 'cordes-etat');
    for (var n = 6; n >= 1; n--) {
      (function (num) {
        var b = el('button', null, num + ' ' + Theorie.CORDES[num].court);
        b.onclick = function () { Audio5.jouerCase(num, 0, { duree: 3, timbre: Store.reglages().timbre }); };
        h.appendChild(b);
      })(n);
    }
    d.appendChild(h);
    var tout = el('button', 'btn primaire large', '🎵 Jouer les six cordes');
    tout.onclick = jouerReference;
    d.appendChild(tout);
    return d;
  }

  // ------------------------------------------------------------- métronome
  var metroTemps = 0;
  function reglerTempo(bpm) {
    var t = Audio5.tempoMetronome(bpm);
    $('metroTempo').textContent = t;
    $('metroSlider').value = t;
    Store.reglage('tempo', t);
    if (Audio5.metronomeActif()) demarrerMetro();   // relance avec le nouveau tempo
    return t;
  }

  function pointsMetro(par) {
    var h = vide($('metroPoints'));
    for (var i = 0; i < par; i++) {
      var p = el('i', i === 0 ? 'fort' : '');
      h.appendChild(p);
    }
  }

  function demarrerMetro() {
    var par = parseInt($('metroMesure').value, 10);
    var sub = parseInt($('metroSub').value, 10);
    pointsMetro(par);
    Audio5.demarrerMetronome({
      tempo: parseInt($('metroSlider').value, 10),
      parMesure: par,
      subdivision: sub,
      style: $('metroSon').value,
      surBattement: function (temps, sousPas) {
        if (sousPas !== 0) return;
        metroTemps = temps;
        var pts = $('metroPoints').children;
        for (var i = 0; i < pts.length; i++) pts[i].classList.toggle('actif', i === temps);
        if (Cast.connecte()) Cast.afficherMetronome(Audio5.tempoMetronome(parseInt($('metroSlider').value, 10)), temps, par);
      }
    });
    $('btnMetro').textContent = 'Arrêter';
  }

  /* Lance le métronome (ou la boîte à rythmes) à un tempo donné, depuis
   * n'importe quel écran — le travail de Françoise donne ses tempos. */
  function lancerTempo(tempo, style) {
    $('metroSon').value = style === 'rock' ? 'rock' : 'clic';
    $('metroMesure').value = '4';
    reglerTempo(tempo);
    demarrerMetro();
  }
  // Ce qui joue en ce moment : { tempo, style } ou null.
  function tempoEnCours() {
    return Audio5.metronomeActif() ? { tempo: parseInt($('metroSlider').value, 10), style: $('metroSon').value } : null;
  }

  function arreterMetro() {
    Audio5.arreterMetronome();
    $('btnMetro').textContent = 'Démarrer';
    Array.prototype.forEach.call($('metroPoints').children, function (p) { p.classList.remove('actif'); });
  }

  // --------------------------------------------------------------- morceaux
  // Un morceau intégré ou une tablature de l'élève : le lecteur ne fait pas
  // la différence, seule la liste les range à part.
  function trouverMorceau(id) { return Morceaux.get(id) || Store.tablature(id); }

  /* Rubriques de la liste : des menus dépliants, fermés par défaut. Ceux
   * qu'on ouvre le restent jusqu'à la fermeture de l'app (on revient d'un
   * morceau sur la liste telle qu'on l'a laissée). */
  function cap(x) { return x.charAt(0).toUpperCase() + x.slice(1); }
  var rubriquesOuvertes = {};
  /* Artiste (ou compositeur) d'un morceau, pour le rangement par artiste.
   * Les exercices écrits pour l'app n'en ont pas. */
  var COMPOSITEURS = [[/Beethoven/, 'L. van Beethoven'], [/Mozart/, 'W. A. Mozart'], [/Bach/, 'J. S. Bach'],
                      [/Mason/, 'L. Mason'], [/Hill/, 'Mildred et Patty Hill'], [/Pierpont/, 'J. L. Pierpont'],
                      [/[Tt]raditionnel|chant traditionnel/, 'Traditionnel']];
  function artisteDe(p) {
    if (p.artiste) return p.artiste;
    if (p.categorie === 'accords' || p.categorie === 'entrainement' || p.categorie === 'pouce') return null;
    var st = p.sous_titre || '';
    // Mélodie jouée au pouce : l'artiste de la mélodie d'origine.
    var orig = /^pouce-/.test(p.id) && Morceaux.get(p.id.replace(/^pouce-/, ''));
    if (orig) return artisteDe(orig);
    if (p.source) st = st.split(' · ')[0];
    for (var k = 0; k < COMPOSITEURS.length; k++) if (COMPOSITEURS[k][0].test(st)) return COMPOSITEURS[k][1];
    if (p.source) return st;
    return null;
  }
  // « The Police » se range à P ; un mot entier seulement (pas « Le » de Leonard).
  function cleArtiste(a) { return a.replace(/^(The|Les|Le|La)\s+|^L[’']/i, '').toLowerCase(); }
  function rendreMorceaux() {
    var h = vide($('listeMorceaux'));
    var cible = h;
    function rubrique(titre) {
      var d = el('details', 'rubrique-morceaux');
      d.open = !!rubriquesOuvertes[titre];
      var s = el('summary');
      s.appendChild(el('h3', null, titre));
      s.appendChild(el('span', 'rubrique-nb'));
      d.appendChild(s);
      d.addEventListener('toggle', function () { rubriquesOuvertes[titre] = d.open; });
      h.appendChild(d);
      return d;
    }
    var bProg = el('button', 'btn primaire large', '🪜 Mon programme progressif');
    bProg.onclick = function () { aller('programme'); };
    h.appendChild(bProg);
    // Rangement : par rubrique (niveaux, sections) ou par artiste.
    var rangement = Store.reglages().rangementMorceaux;
    var parArtiste = rangement === 'artiste', parDifficulte = rangement === 'difficulte';
    var choix = el('div', 'filtres rangement');
    [['rubrique', '📂 Par rubrique'], ['artiste', '🎤 Par artiste'], ['difficulte', '📊 Par difficulté']].forEach(function (o) {
      var b = el('button', o[0] === (parArtiste ? 'artiste' : parDifficulte ? 'difficulte' : 'rubrique') ? 'actif' : '', o[1]);
      b.dataset.rangement = o[0];
      b.onclick = function () { Store.reglage('rangementMorceaux', o[0]); rendreMorceaux(); };
      choix.appendChild(b);
    });
    h.appendChild(choix);
    var bloc = blocEnchainer();
    var tEnch = bloc.querySelector('h3');
    rubrique(tEnch.textContent).appendChild(bloc);
    tEnch.remove();
    var niveaux = {}, exercices = [], pouce = [], pouceMain = [], tiktok = [], top20 = {}, simplifiees = [];
    Morceaux.tous().forEach(function (p) {
      if (p.versionDe) return;   // version longue : proposée sur la fiche de la courte
      if (p.categorie === 'accords') exercices.push(p);
      else if (p.categorie === 'pouce') pouce.push(p);
      else if (p.categorie === 'pouce-main') pouceMain.push(p);
      else if (p.categorie === 'tiktok') tiktok.push(p);
      else if (p.categorie === 'simplifiee') simplifiees.push(p);
      else if (p.categorie === 'top20') (top20[p.top] = top20[p.top] || []).push(p);
      else if (p.categorie !== 'entrainement') (niveaux[p.niveau] = niveaux[p.niveau] || []).push(p);
    });
    function ligne(p, droite) {
      var b = el('button', 'ligne-morceau');
      var t = el('span');
      t.appendChild(el('b', null, (aimes.indexOf(p.id) !== -1 ? '♥ ' : '') + p.titre));
      t.appendChild(el('small', null, p.sous_titre));
      b.appendChild(t);
      b.appendChild(el('span', 'niveau', droite));
      b.onclick = function () { ouvrirMorceau(p.id); };
      return b;
    }
    var aimes = Store.aimes();
    if (parDifficulte) {
      /* Classés par la difficulté des notes (Programme.difficulte), pas par la
       * vitesse : le tempo se règle sur chaque fiche. */
      var parNiv = {};
      Morceaux.tous().forEach(function (p) {
        if (p.versionDe || p.simplifieDe || p.categorie === 'entrainement') return;
        var d = Programme.difficulte(p);
        (parNiv[d.niveau] = parNiv[d.niveau] || []).push(p);
      });
      Programme.NIVEAUX_DIFF.forEach(function (nv, k) {
        var l = parNiv[k + 1];
        if (!l) return;
        cible = rubrique('📊 ' + (k + 1) + ' · ' + nv.nom);
        cible.appendChild(el('p', 'aide', cap(nv.but) + '. Du plus simple au plus exigeant ; la vitesse ne compte pas, le tempo se règle sur chaque fiche.'));
        l.sort(function (a, b) { return Programme.difficulte(a).score - Programme.difficulte(b).score; })
          .forEach(function (p) { cible.appendChild(ligne(p, Programme.difficulte(p).raisons[0])); });
      });
      compterRubriques();
      return;
    }
    if (parArtiste) {
      var artistes = {};
      Morceaux.tous().forEach(function (p) {
        if (p.versionDe || p.simplifieDe) return;   // versions simplifiées : seulement dans leur rubrique
        var a = artisteDe(p);
        if (a) (artistes[a] = artistes[a] || []).push(p);
      });
      Object.keys(artistes).sort(function (x, y) { return cleArtiste(x).localeCompare(cleArtiste(y), 'fr'); }).forEach(function (a) {
        cible = rubrique('🎤 ' + a);
        artistes[a].forEach(function (p) { cible.appendChild(ligne(p, p.chanson ? 'grille' : '♩ = ' + p.tempo)); });
      });
      cible = rubrique('Mes tablatures');
      var persoA = Store.tablatures();
      if (!persoA.length) cible.appendChild(el('p', 'aide', 'Écris ta propre tablature, ou colles-en une trouvée sur internet.'));
      persoA.forEach(function (p) { cible.appendChild(ligne(p, p.notes.length + ' notes')); });
      var bNouvA = el('button', 'btn primaire large', '✏️ Nouvelle tablature');
      bNouvA.onclick = function () { ouvrirEditeur(null); };
      cible.appendChild(bNouvA);
      compterRubriques();
      return;
    }
    var favoris = aimes.map(trouverMorceau).filter(Boolean);
    if (favoris.length) {
      cible = rubrique('♥ Mes favoris');
      favoris.forEach(function (p) { cible.appendChild(ligne(p, etatSuivi(p.id))); });
    }
    // Les exercices d'accords d'abord : c'est par eux qu'on accompagne une
    // chanson, bien avant de lire une pièce du répertoire.
    if (exercices.length) {
      cible = rubrique('🎸 Travailler les accords');
      cible.appendChild(el('p', 'aide', 'Des tablatures faites pour poser les accords et passer de l’un à l’autre en musique : balayé au pouce, puis basse et accord plaqué, puis arpège.'));
      exercices.sort(function (a, b) { return a.niveau - b.niveau; })
        .forEach(function (p) { cible.appendChild(ligne(p, 'niv. ' + p.niveau)); });
    }
    if (pouce.length) {
      cible = rubrique('👍 Pouce seul — cordes à vide');
      cible.appendChild(el('p', 'aide', 'Uniquement le pouce de la main droite, uniquement des cordes à vide : la main gauche ne touche rien. Dans l’ordre : le rythme, les basses, les sauts de cordes, le balayé, le pom-tcha, le contretemps, le rock, et un petit morceau pour finir.'));
      pouce.forEach(function (p) { cible.appendChild(ligne(p, 'niv. ' + p.niveau)); });
    }
    if (pouceMain.length) {
      cible = rubrique('👍✋ Pouce + main gauche');
      cible.appendChild(el('p', 'aide', 'L’étape suivante : toujours le pouce seul à droite, mais la main gauche appuie des cases — gamme dans les basses, basses sur des accords, mélodies au pouce, chansons en pom-tcha.'));
      pouceMain.forEach(function (p) { cible.appendChild(ligne(p, 'niv. ' + p.niveau)); });
    }
    if (simplifiees.length) {
      cible = rubrique('🪶 Versions simplifiées');
      cible.appendChild(el('p', 'aide', 'Les pièces du répertoire, allégées par l’app : la mélodie et la basse au premier temps, qui gardent l’harmonie du morceau ; les voix intérieures tombent, et tout se joue en première position. Les cases sont choisies pour bouger le moins possible : cordes à vide d’abord, même corde ou corde voisine, pas d’auriculaire si on peut l’éviter. ✋ = mouvements de la main gauche en moins (doigts posés, déplacements le long du manche).'));
      simplifiees.sort(function (a, b) { return Programme.difficulte(a).score - Programme.difficulte(b).score; })
        .forEach(function (p) {
          var mo = Morceaux.mouvements(Morceaux.get(p.simplifieDe)).total, ms = Morceaux.mouvements(p).total;
          cible.appendChild(ligne(p, Programme.difficulte(Morceaux.get(p.simplifieDe)).niveau + ' → ' + Programme.difficulte(p).niveau + '/6 · ✋ −' + Math.round((1 - ms / mo) * 100) + ' %'));
        });
    }
    if (tiktok.length) {
      cible = rubrique('📱 TikTok');
      cible.appendChild(el('p', 'aide', 'Des morceaux relevés dans des vidéos TikTok, note par note. Quand la vidéo montrait le riff d’une chanson sous droits, l’app donne la grille d’accords de la chanson (ni mélodie ni paroles).'));
      tiktok.filter(function (p) { return !p.chanson; }).forEach(function (p) { cible.appendChild(ligne(p, '♩ = ' + p.tempo)); });
      var grillesTT = tiktok.filter(function (p) { return p.chanson; });
      if (grillesTT.length) {
        cible.appendChild(el('p', 'aide', 'Vu sur TikTok — grilles d’accords :'));
        grillesTT.forEach(function (p) { cible.appendChild(ligne(p, 'grille')); });
      }
    }
    /* Top 20 de la guitare acoustique, par niveau. Knockin' on Heaven's Door
     * et House of the Rising Sun y figurent aussi, depuis leurs rubriques. */
    var DEJA_TOP = { 'ch-knockin': 1, 'acc-rising-sun': 3 };
    Object.keys(DEJA_TOP).forEach(function (id) { var m = Morceaux.get(id); if (m) (top20[DEJA_TOP[id]] = top20[DEJA_TOP[id]] || []).unshift(m); });
    var NOMS_TOP = { 1: 'Débutant — accords ouverts, rythmiques de base', 2: 'Intermédiaire — premiers barrés, rythmiques syncopées',
                     3: 'Confirmé — arpèges et picking', 4: 'Avancé — fingerstyle' };
    [1, 2, 3, 4].forEach(function (n) {
      if (!top20[n]) return;
      cible = rubrique('⭐ Top 20 acoustique · ' + NOMS_TOP[n]);
      top20[n].forEach(function (p) { cible.appendChild(ligne(p, p.chanson ? 'grille' : 'niv. ' + p.niveau)); });
    });
    var NOMS_NIVEAUX = { 1: 'Niveau 1 — grand débutant', 2: 'Niveau 2 — premières mélodies', 3: 'Niveau 3 — premières pièces', 4: 'Niveau 4 — répertoire', 5: 'Niveau 5 — études',
                         6: 'Chansons françaises — grands classiques (grilles d’accords)', 7: 'Hits récents (grilles d’accords)', 8: 'Chansons internationales (grilles d’accords)', 9: 'Rock et reggae — Offspring, Nirvana, Cranberries, Police, Marley' };
    Object.keys(niveaux).sort().forEach(function (n) {
      cible = rubrique(NOMS_NIVEAUX[n] || 'Niveau ' + n);
      niveaux[n].forEach(function (p) { cible.appendChild(ligne(p, '♩ = ' + p.tempo)); });
    });

    cible = rubrique('Mes tablatures');
    cible.appendChild(el('p', 'aide', 'Niveaux 3 à 5 : pièces du Mutopia Project (partitions libres, domaine public ou Creative Commons). Le placement sur le manche est calculé par l’app : si une position te semble inconfortable, le doigté d’une édition papier peut différer.'));

    var perso = Store.tablatures();
    if (!perso.length) cible.appendChild(el('p', 'aide', 'Écris ta propre tablature, ou colles-en une trouvée sur internet : elle se jouera ici comme les autres, avec boucle, ralenti et manche.'));
    perso.forEach(function (p) { cible.appendChild(ligne(p, p.notes.length + ' notes')); });
    var bNouv = el('button', 'btn primaire large', '✏️ Nouvelle tablature');
    bNouv.onclick = function () { ouvrirEditeur(null); };
    cible.appendChild(bNouv);
    compterRubriques();
    // Nombre de morceaux dans chaque rubrique, à droite du titre.
    function compterRubriques() {
      Array.prototype.forEach.call(h.querySelectorAll('.rubrique-morceaux'), function (d) {
        var n = d.querySelectorAll('.ligne-morceau').length;
        if (n) d.querySelector('.rubrique-nb').textContent = n;
      });
    }
  }

  /* Le lecteur, façon logiciel de tablature : tempo, boucle sur une section,
   * entraîneur de vitesse, décompte, clic, capodastre, guitare muette et
   * manche qui suit la lecture. Chaque option se résume à un paramètre de
   * Tablature.jouer — ce fichier ne fait que les exposer. */
  /* Accompagnement : chaque accord du morceau avec SON doigté (diagramme +
   * main dessinée + consigne de passage), puis le travail de la main droite.
   * Ouvert par défaut : c'est ce qu'on regarde avant de jouer la première note. */
  function blocMains(mains) {
    var d = el('details', 'mains-morceau');
    d.open = true;
    d.appendChild(el('summary', null, 'Position des mains'));
    d.appendChild(el('h3', null, 'Main gauche'));
    var grille = el('div', 'mains-grille');
    mains.gauche.forEach(function (a) {
      var c = el('div', 'main-accord');
      c.innerHTML = '<div class="main-accord-nom"><b>' + a.id + '</b> · ' + a.fr + '</div>' +
        Accords.svg(a, { largeur: 140 }) + Illustrations.mainAccord(a, { largeur: 300 });
      c.appendChild(el('p', 'aide', a.consigne));
      var b = el('button', 'btn', '▶ Écouter');
      b.onclick = function () { Audio5.jouerAccord(a.frettes, { timbre: Store.reglages().timbre }); };
      c.appendChild(b);
      grille.appendChild(c);
    });
    d.appendChild(grille);
    d.appendChild(el('h3', null, 'Main droite'));
    var ul = el('ul');
    mains.droite.forEach(function (t) { ul.appendChild(el('li', null, t)); });
    d.appendChild(ul);
    return d;
  }

  /* Pastilles du manche : le chiffre est le DOIGT (pas la case), et la
   * pastille prend la couleur de ce doigt — la même que sur les diagrammes
   * d'accords et les mains dessinées. */
  function pointsManche(notes) {
    return notes.map(function (n) {
      var c = Tablature.consigne([n]).gauche[0];
      return { corde: n.corde, frette: n.frette, classe: 'joue' + (c.doigt ? ' doigt-' + c.doigt : ''),
               texte: c.doigt ? String(c.doigt) : '' };
    });
  }

  /* « Que font mes mains ? » : la note en cours, dite en phrases. On avance
   * note par note avec Précédente / Suivante (chaque pas se fait entendre), ou
   * on laisse la lecture le faire avancer toute seule. */
  function guideMains(p, montrer) {
    var temps = [];
    p.notes.forEach(function (n) { if (temps.indexOf(n.temps) === -1) temps.push(n.temps); });
    temps.sort(function (a, b) { return a - b; });
    var i = 0;

    var boite = el('section', 'guide-mains');
    boite.appendChild(el('h3', null, 'Que font mes mains ?'));
    var legende = el('details', 'guide-legende');
    legende.innerHTML = '<summary>Comment lire les chiffres et les lettres</summary><ul>' +
      '<li><b>Sur la tablature</b>, le chiffre posé sur une ligne est la <b>case</b> : 0 = corde à vide, 3 = 3e case en partant de la tête de la guitare.</li>' +
      '<li><b>Sur le manche</b> ci-dessous, le chiffre dans la pastille est le <b>doigt de la main gauche</b> : 1 index, 2 majeur, 3 annulaire, 4 auriculaire (le pouce reste derrière le manche).</li>' +
      '<li><b>Sous la tablature</b>, la lettre est le <b>doigt de la main droite</b> qui pince : p pouce, i index, m majeur, a annulaire.</li>' +
      '<li>Les cordes se comptent depuis <b>la plus fine (1re, Mi aigu)</b> jusqu’à la plus grosse (6e, Mi grave). Sur ta guitare, la plus fine est <b>en bas</b>, côté sol ; sur la tablature et sur le manche dessiné, elle est <b>en haut</b> — comme si tu regardais le manche couché sur tes genoux.</li></ul>';
    boite.appendChild(legende);
    var titre = el('p', 'guide-titre');
    var corps = el('div', 'guide-corps');
    var dessin = el('div', 'guide-dessin');
    boite.appendChild(titre);
    boite.appendChild(dessin);
    boite.appendChild(corps);

    var nav = el('div', 'actions');
    var bPrec = el('button', 'btn', '◀ Précédente');
    var bEcoute = el('button', 'btn', '🔊 Cette note');
    var bSuiv = el('button', 'btn primaire', 'Suivante ▶');
    nav.appendChild(bPrec); nav.appendChild(bEcoute); nav.appendChild(bSuiv);
    boite.appendChild(nav);

    function notesA(t) { return p.notes.filter(function (n) { return n.temps === t; }); }
    function rendre() {
      var ns = notesA(temps[i]);
      var c = Tablature.consigne(ns);
      // Accompagnement : les doigts de l'accord restent posés même sur les
      // cordes qu'on ne joue pas à cet instant — on le dit, et on les dessine.
      var acc = ns[0].accord && p.mains && p.mains.gauche.filter(function (a) { return a.id === ns[0].accord; })[0];
      if (acc) {
        c.accord = acc.id;
        c.tenus = [];
        acc.frettes.forEach(function (f, k) {
          var corde = k + 1;
          if (f > 0 && !ns.some(function (n) { return n.corde === corde; })) {
            c.tenus.push({ corde: corde, frette: f, doigt: acc.doigts[k] });
          }
        });
        if (c.tenus.length) {
          c.gauche.push({ corde: 0, frette: 0, doigt: 0, texte: 'Garde l’accord ' + acc.id + ' posé : ' + c.tenus.map(function (t) {
            return 'doigt ' + t.doigt + ' case ' + t.frette + ' sur la ' + t.corde + (t.corde === 1 ? 're' : 'e') + ' corde';
          }).join(', ') + '.' });
        }
      } else {
        // Notes tenues (basse ou accord qui continue de sonner) : leur doigt
        // reste posé, sinon la note s'éteint.
        c.tenus = p.notes.filter(function (n) {
          return n.frette > 0 && n.temps < temps[i] && temps[i] < n.temps + n.duree - 1e-6 &&
                 !ns.some(function (x) { return x.corde === n.corde; });
        }).map(function (n) { return { corde: n.corde, frette: n.frette, doigt: n.doigt }; });
        if (c.tenus.length) {
          c.gauche.push({ corde: 0, frette: 0, doigt: 0, texte: 'Laisse posé' + (c.tenus.length > 1 ? 's' : '') + ' : ' + c.tenus.map(function (t) {
            return 'doigt ' + t.doigt + ' case ' + t.frette + ' sur la ' + t.corde + (t.corde === 1 ? 're' : 'e') + ' corde';
          }).join(', ') + ' — la note continue de sonner.' });
        }
      }
      var accTitre = ns.length > 2 && ns[0].accord && Accords.get(ns[0].accord);
      titre.textContent = 'Note ' + (i + 1) + ' sur ' + temps.length + ' : ' +
        (accTitre ? 'accord ' + accTitre.id + ' (' + accTitre.fr + ')' : c.noms.join(' + '));
      dessin.innerHTML = Illustrations.deuxMains(c);
      vide(corps);
      function colonne(nom, lignes, pastille) {
        var col = el('div', 'guide-main');
        col.appendChild(el('h4', null, nom));
        lignes.forEach(function (l) {
          var ligne = el('p');
          var pa = pastille(l);
          if (pa) ligne.appendChild(pa);
          ligne.appendChild(document.createTextNode(l.texte));
          col.appendChild(ligne);
        });
        corps.appendChild(col);
      }
      colonne('✋ Main gauche (sur le manche)', c.gauche, function (l) {
        if (!l.corde) return el('span', 'guide-pastille doigt-0', '✋');
        return el('span', 'guide-pastille doigt-' + (l.doigt || 0), l.doigt ? String(l.doigt) : '0');
      });
      colonne('🤚 Main droite (au-dessus de la rosace)', c.droite, function (l) {
        return l.main ? el('span', 'guide-pastille droite', l.main) : null;
      });
      bPrec.disabled = i === 0;
      bSuiv.disabled = i === temps.length - 1;
    }
    function aller(k, jouer) {
      i = Math.max(0, Math.min(temps.length - 1, k));
      rendre();
      montrer(temps[i]);
      if (jouer) {
        notesA(temps[i]).forEach(function (n) { Audio5.jouerCase(n.corde, n.frette, { duree: 1.5, timbre: Store.reglages().timbre }); });
      }
    }
    bPrec.onclick = function () { aller(i - 1, true); };
    bSuiv.onclick = function () { aller(i + 1, true); };
    bEcoute.onclick = function () { aller(i, true); };
    if (temps.length) rendre();
    return {
      boite: boite,
      aller: function (k) { aller(k, true); },
      suivre: function (t) { var k = temps.indexOf(t); if (k !== -1) { i = k; rendre(); } }
    };
  }

  function defiler(n) { if (n.scrollIntoView) n.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  /* « Apprendre pas à pas » : le chemin du premier contact au morceau joué
   * seul. Chaque étape se coche (mémorisé par morceau) et son bouton règle
   * le lecteur pour elle. La première étape non cochée est mise en avant. */
  function blocEtapes(p, nbMesures, appliquer) {
    var etapes = Morceaux.etapes(p, nbMesures);
    var d = el('details', 'etapes-morceau');
    var titre = el('summary');
    d.appendChild(titre);
    var liste = el('ol', 'etapes-liste');
    d.appendChild(liste);
    function rendre() {
      var faites = Store.etapesFaites(p.id);
      var prochaine = -1;
      for (var k = 0; k < etapes.length; k++) if (faites.indexOf(k) === -1) { prochaine = k; break; }
      titre.textContent = '🎯 Apprendre pas à pas — ' + faites.length + ' / ' + etapes.length + ' étapes' +
        (prochaine === -1 ? ' ✓ morceau appris !' : '');
      vide(liste);
      etapes.forEach(function (e, k) {
        var fait = faites.indexOf(k) !== -1;
        var li = el('li', 'etape' + (fait ? ' faite' : '') + (k === prochaine ? ' prochaine' : ''));
        var tete = el('label', 'etape-titre');
        var cb = document.createElement('input');
        cb.type = 'checkbox'; cb.checked = fait;
        cb.onchange = function () { Store.marquerEtape(p.id, k, cb.checked); rendre(); };
        tete.appendChild(cb);
        tete.appendChild(el('b', null, 'Étape ' + (k + 1) + ' · ' + e.titre));
        li.appendChild(tete);
        li.appendChild(el('p', 'aide', e.texte));
        var b = el('button', 'btn' + (k === prochaine ? ' primaire' : ''), e.bouton);
        b.onclick = function () { appliquer(e.action, k); };
        li.appendChild(b);
        liste.appendChild(li);
      });
    }
    d.rafraichir = function () { rendre(); };
    rendre();
    // Ouvert tant que le morceau n'est pas appris : c'est par là qu'on commence.
    d.open = Store.etapesFaites(p.id).length < etapes.length;
    return d;
  }

  /* ================================================== Enchaînement ======
   * Listes de morceaux joués à la suite, comme une répétition : à la fin d'un
   * morceau, décompte de 5 s puis le suivant démarre seul, en plein écran.
   * Tempo : celui de chaque morceau, ou un même pourcentage pour tous.
   * « Révision du jour » : liste générée, les morceaux déjà joués d'abord (pas
   * encore acquis, puis les plus anciens), des nouveautés s'il en manque, figée pour la journée. */
  var session = null;      // {nom, ids, i, pct, boucle}
  var minuteurSuite = null;

  function titreDe(id) { var m = trouverMorceau(id); return m ? m.titre : '?'; }

  function revisionDuJour() {
    var jour = Store.jourCourant();
    var r = Store.revision();
    if (r && r.v === 2 && r.jour === jour && r.ids.every(trouverMorceau)) return r.ids;
    var joues = Store.joues(), suivi = Store.suivi();
    var tous = Morceaux.tous().filter(function (m) { return !m.versionDe && !m.simplifieDe; });
    var debut = new Date(); debut.setHours(0, 0, 0, 0);
    // Déjà joués (pas aujourd'hui) : en priorité. D'abord ceux qui ne sont
    // pas encore acquis (pour finir de les apprendre), puis du plus ancien
    // au plus récent.
    var acquis = function (m) { return Programme.acquis(suivi[m.id]); };
    var anciens = tous.filter(function (m) { return joues[m.id] && joues[m.id].t < debut.getTime(); })
      .sort(function (a, b) { return (acquis(a) - acquis(b)) || (joues[a.id].t - joues[b.id].t); });
    // Jamais joués, les plus faciles d'abord : à découvrir.
    var neufs = tous.filter(function (m) { return !joues[m.id]; })
      .sort(function (a, b) { return (a.niveau || 9) - (b.niveau || 9); });
    // Les nouveautés complètent seulement s'il manque des morceaux joués.
    var ids = anciens.slice(0, 5).map(function (m) { return m.id; });
    neufs.forEach(function (m) { if (ids.length < 5) ids.push(m.id); });
    Store.sauverRevision({ v: 2, jour: jour, ids: ids });
    return ids;
  }

  function blocEnchainer() {
    var bloc = el('section', 'carte enchainer');
    bloc.appendChild(el('h3', null, '🎶 Enchaîner des morceaux'));

    var rev = revisionDuJour();
    var ligneRev = el('div', 'liste-ligne revision');
    var t = el('span');
    t.appendChild(el('b', null, '📅 Révision du jour'));
    t.appendChild(el('small', null, rev.map(titreDe).join(' · ')));
    ligneRev.appendChild(t);
    var bRev = el('button', 'btn primaire', '▶ Lancer');
    bRev.onclick = function () { lancerListe({ nom: 'Révision du jour', morceaux: rev, pct: null, boucle: false }); };
    ligneRev.appendChild(bRev);
    bloc.appendChild(ligneRev);

    Store.listes().forEach(function (l) {
      var li = el('div', 'liste-ligne');
      var tt = el('span');
      tt.appendChild(el('b', null, l.nom));
      tt.appendChild(el('small', null, l.morceaux.length + ' morceau' + (l.morceaux.length > 1 ? 'x' : '') +
        (l.pct ? ' · tempo ' + l.pct + ' %' : '') + (l.boucle ? ' · en boucle' : '')));
      li.appendChild(tt);
      var bL = el('button', 'btn primaire', '▶');
      bL.setAttribute('aria-label', 'Lancer ' + l.nom);
      bL.disabled = !l.morceaux.length;
      bL.onclick = function () { lancerListe(l); };
      var bE = el('button', 'btn', '✏️');
      bE.setAttribute('aria-label', 'Modifier ' + l.nom);
      bE.onclick = function () { ouvrirEditeurListe(l.id); };
      li.appendChild(bL); li.appendChild(bE);
      bloc.appendChild(li);
    });
    var bNouv = el('button', 'btn large', '➕ Nouvelle liste');
    bNouv.onclick = function () { ouvrirEditeurListe(null); };
    bloc.appendChild(bNouv);
    return bloc;
  }

  function ouvrirEditeurListe(id) {
    var l = id ? Store.listes().filter(function (x) { return x.id === id; })[0] : null;
    var brouillon = l ? JSON.parse(JSON.stringify(l))
      : { id: 'l' + Date.now().toString(36), nom: 'Ma liste', morceaux: [], pct: null, boucle: false };
    var h = vide($('editeurListe'));
    h.appendChild(el('h2', null, l ? 'Modifier la liste' : 'Nouvelle liste'));

    var lNom = el('label', 'ligne', 'Nom');
    var iNom = el('input'); iNom.value = brouillon.nom; iNom.maxLength = 40;
    lNom.appendChild(iNom); h.appendChild(lNom);

    var lTempo = el('label', 'ligne', 'Tempo');
    var sTempo = el('select');
    [['', 'Celui de chaque morceau'], ['100', 'Tous à 100 %'], ['90', 'Tous à 90 %'], ['80', 'Tous à 80 %'],
     ['70', 'Tous à 70 %'], ['60', 'Tous à 60 %']].forEach(function (o) {
      var op = el('option', null, o[1]); op.value = o[0]; sTempo.appendChild(op);
    });
    sTempo.value = brouillon.pct ? String(brouillon.pct) : '';
    lTempo.appendChild(sTempo); h.appendChild(lTempo);

    var bBoucle = el('button', 'interrupteur', '🔁 Tout reboucler à la fin');
    function majBoucle() { bBoucle.classList.toggle('actif', !!brouillon.boucle); bBoucle.setAttribute('aria-pressed', brouillon.boucle ? 'true' : 'false'); }
    bBoucle.onclick = function () { brouillon.boucle = !brouillon.boucle; majBoucle(); };
    majBoucle();
    var fb = el('div', 'filtres'); fb.appendChild(bBoucle); h.appendChild(fb);

    h.appendChild(el('h3', null, 'Ordre de jeu'));
    var ordre = el('ol', 'ordre-liste');
    h.appendChild(ordre);
    function rendreOrdre() {
      vide(ordre);
      if (!brouillon.morceaux.length) ordre.appendChild(el('p', 'aide', 'Ajoute des morceaux ci-dessous.'));
      brouillon.morceaux.forEach(function (mid, k) {
        var li = el('li', 'ordre-ligne');
        li.appendChild(el('span', 'ordre-titre', titreDe(mid)));
        [['↑', -1], ['↓', 1]].forEach(function (d) {
          var b = el('button', 'btn', d[0]);
          b.setAttribute('aria-label', d[1] < 0 ? 'Monter' : 'Descendre');
          b.disabled = (d[1] < 0 && k === 0) || (d[1] > 0 && k === brouillon.morceaux.length - 1);
          b.onclick = function () {
            var x = brouillon.morceaux.splice(k, 1)[0];
            brouillon.morceaux.splice(k + d[1], 0, x); rendreOrdre();
          };
          li.appendChild(b);
        });
        var bx = el('button', 'btn', '✕');
        bx.setAttribute('aria-label', 'Retirer');
        bx.onclick = function () { brouillon.morceaux.splice(k, 1); rendreOrdre(); rendreAjout(); };
        li.appendChild(bx);
        ordre.appendChild(li);
      });
    }

    h.appendChild(el('h3', null, 'Ajouter des morceaux'));
    var recherche = el('input'); recherche.placeholder = '🔎 Chercher un morceau'; recherche.type = 'search';
    h.appendChild(recherche);
    var ajout = el('div', 'ajout-liste');
    h.appendChild(ajout);
    function rendreAjout() {
      vide(ajout);
      var q = recherche.value.trim().toLowerCase();
      Morceaux.tous().concat(Store.tablatures()).forEach(function (m) {
        if (q && (m.titre + ' ' + (m.sous_titre || '')).toLowerCase().indexOf(q) === -1) return;
        var b = el('button', 'ligne-morceau');
        var tt = el('span');
        tt.appendChild(el('b', null, m.titre));
        tt.appendChild(el('small', null, m.sous_titre || ''));
        b.appendChild(tt);
        var n = brouillon.morceaux.filter(function (x) { return x === m.id; }).length;
        b.appendChild(el('span', 'niveau', n ? '✓ ' + n : '➕'));
        b.onclick = function () { brouillon.morceaux.push(m.id); rendreOrdre(); rendreAjout(); };
        ajout.appendChild(b);
      });
    }
    recherche.oninput = rendreAjout;
    rendreOrdre(); rendreAjout();

    var actions = el('div', 'actions');
    var bSauver = el('button', 'btn primaire', '💾 Enregistrer');
    function lireForm() {
      brouillon.nom = iNom.value.trim() || 'Ma liste';
      brouillon.pct = sTempo.value ? Number(sTempo.value) : null;
      return brouillon;
    }
    bSauver.onclick = function () { Store.sauverListe(lireForm()); aller('morceaux'); };
    var bJouerL = el('button', 'btn', '▶ Enregistrer et lancer');
    bJouerL.onclick = function () { if (!brouillon.morceaux.length) return; Store.sauverListe(lireForm()); lancerListe(brouillon); };
    actions.appendChild(bSauver); actions.appendChild(bJouerL);
    if (l) {
      var bSuppr = el('button', 'btn', '🗑 Supprimer');
      bSuppr.onclick = function () {
        if (!window.confirm('Supprimer la liste « ' + l.nom + ' » ?')) return;
        Store.supprimerListe(l.id); aller('morceaux');
      };
      actions.appendChild(bSuppr);
    }
    h.appendChild(actions);
    aller('liste');
  }

  function lancerListe(l) {
    // Les tempos par passage (programme) restent alignés : on ne filtre pas.
    var ids = l.pcts ? l.morceaux : (l.morceaux || []).filter(trouverMorceau);
    if (!ids.length) return;
    session = { nom: l.nom, ids: ids, i: 0, pct: l.pct || null, boucle: !!l.boucle,
                pcts: l.pcts || null, etiquettes: l.etiquettes || null, programme: !!l.programme };
    // Geste de l'utilisateur : c'est le moment de passer l'APPLI en plein
    // écran (document entier) — la page d'un morceau est reconstruite à
    // chaque titre, un plein écran sur un élément sauterait à chaque fois.
    var de = document.documentElement, req = de.requestFullscreen || de.webkitRequestFullscreen;
    if (req) { try { var pr = req.call(de); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {} }
    jouerIndex(0);
  }
  function jouerIndex(i) {
    clearInterval(minuteurSuite); minuteurSuite = null;
    if (!session) return;
    session.i = i;
    ouvrirMorceau(session.ids[i], { session: true });
  }
  function arreterSession() {
    clearInterval(minuteurSuite); minuteurSuite = null;
    session = null;
  }

  function ouvrirMorceau(id, opts) {
    opts = opts || {};
    // Changer de morceau referme le micro.
    if (window.Ecoute) Ecoute.arreter();
    // Ouvrir un morceau hors de la liste en cours met fin à l'enchaînement.
    if (!opts.session) arreterSession();
    var p = trouverMorceau(id);
    if (!p) return;
    var r = Store.reglages();
    var parMesure = Tablature.noiresParMesure(p);
    // Largeur réelle disponible : la tablature tient dans l'écran, sans
    // défilement horizontal (1 mesure par ligne en portrait, jusqu'à 4).
    function largeurDispo() {
      var d = $('detailMorceau');
      return Math.max(260, (zone && zone.clientWidth) || (d && d.clientWidth) || (window.innerWidth - 32));
    }
    var zone = null;
    var page = Tablature.miseEnPage(p, largeurDispo());
    var nbMesures = Math.max(1, Math.ceil(Tablature.duree_totale(p) / parMesure));
    var enListe = !!(opts.session && session);
    var etat = {
      // Chansons : le capo qui redonne la tonalité du disque est réglé d'office.
      tempo: p.tempo, capo: p.capo || 0, de: 1, a: nbMesures,
      boucle: false, entraineur: false,
      pct: enListe && session.pcts ? session.pcts[session.i] : enListe && session.pct ? session.pct : 100,
      decompte: r.decompte, clic: r.clicLecture, muet: false, manche: true
    };

    var h = vide($('detailMorceau'));
    var bandeau = null;
    if (enListe) {
      bandeau = el('div', 'bandeau-liste');
      var suivantId = session.ids[session.i + 1] || (session.boucle ? session.ids[0] : null);
      bandeau.appendChild(el('span', 'bl-txt', '🎶 ' + session.nom + ' — ' + (session.i + 1) + ' / ' + session.ids.length +
        (session.etiquettes ? ' · ' + session.etiquettes[session.i] : '') +
        (suivantId ? ' · ensuite : ' + titreDe(suivantId) : ' · dernier morceau')));
      var bPrec = el('button', 'btn', '⏮'), bSuiv = el('button', 'btn', '⏭'), bFin = el('button', 'btn', '⏹');
      bPrec.setAttribute('aria-label', 'Morceau précédent'); bSuiv.setAttribute('aria-label', 'Morceau suivant');
      bFin.setAttribute('aria-label', 'Arrêter l’enchaînement');
      bPrec.disabled = session.i === 0;
      bPrec.onclick = function () { Tablature.arreter(); jouerIndex(session.i - 1); };
      bSuiv.onclick = function () { Tablature.arreter(); suite(true); };
      bFin.onclick = function () { Tablature.arreter(); effacer(); arreterSession(); fermerPleinEcran(); bandeau.remove(); };
      [bPrec, bSuiv, bFin].forEach(function (b) { bandeau.appendChild(b); });
    }
    h.appendChild(el('h2', null, p.titre));
    h.appendChild(el('p', 'aide', p.sous_titre));
    if (window.Programme && Morceaux.get(p.id)) {
      var dif = Programme.difficulte(p);
      h.appendChild(el('p', 'difficulte', '📊 Difficulté ' + dif.niveau + '/6 · ' + Programme.NIVEAUX_DIFF[dif.niveau - 1].nom + ' — ' + dif.raisons.join(', ')));
    }
    h.appendChild(blocRessenti(p.id));
    // Version longue / courte de la même chanson, sur la même fiche.
    var autre = p.longue ? trouverMorceau(p.longue) : p.versionDe ? trouverMorceau(p.versionDe) : null;
    if (autre) {
      var nbAutre = Math.ceil(Tablature.duree_totale(autre) / Tablature.noiresParMesure(autre));
      var bAutre = el('button', 'btn large version-autre', p.longue
        ? '📜 Version longue : la chanson entière (' + nbAutre + ' mesures)'
        : '⏱ Version courte (' + nbAutre + ' mesures)');
      bAutre.onclick = function () { ouvrirMorceau(autre.id); };
      h.appendChild(bAutre);
    }
    // Version simplifiée / originale d'une pièce du répertoire.
    var autreS = p.simple ? trouverMorceau(p.simple) : p.simplifieDe ? trouverMorceau(p.simplifieDe) : null;
    if (autreS) {
      var bS = el('button', 'btn large version-simple', p.simple
        ? '🪶 Version simplifiée : mélodie et basse, première position (' + Programme.difficulte(autreS).niveau + '/6)'
        : '🎼 Version originale (' + Programme.difficulte(autreS).niveau + '/6)');
      bS.onclick = function () { ouvrirMorceau(autreS.id); };
      h.appendChild(bS);
      if (p.simplifieDe) {
        var mvO = Morceaux.mouvements(autreS), mvS = Morceaux.mouvements(p);
        h.appendChild(el('p', 'difficulte', '✋ Mouvements des doigts : ' + mvS.total + ' au lieu de ' + mvO.total + ' — ' +
          mvS.poses + ' doigts posés (' + mvO.poses + '), ' +
          (mvS.deplacements ? mvS.deplacements + ' déplacements de la main' : 'aucun déplacement de la main') + ' (' + mvO.deplacements + '), ' +
          mvS.auriculaire + ' notes à l’auriculaire (' + mvO.auriculaire + '), ' + mvS.sauts + ' sauts de corde (' + mvO.sauts + ').'));
      }
    }
    // Barre de lecture en haut de la fiche, avant la description : Écouter,
    // Arrêter et le tempo sont ce qu'on touche en premier (remplie plus bas).
    var hautLecture = el('div', 'barre-lecture');
    h.appendChild(hautLecture);
    if (p.description) h.appendChild(el('p', null, p.description));
    // Aides débutant (position des mains, pas à pas, « Que font mes mains ? »,
    // lecture de la tablature) : derrière un réglage, éteint par défaut —
    // une fois qu'on sait, elles repoussaient la tablature à 5 000 px.
    var aides = !!Store.reglages().aides;
    if (aides && p.mains) h.appendChild(blocMains(p.mains));
    // Le pas à pas (apprendre par parties) est sur chaque morceau ; sans les
    // aides débutant, il reste replié : un bandeau, qu'on ouvre au besoin.
    var blocPasAPas = blocEtapes(p, nbMesures, function (action, k) { appliquerEtape(action, k); });
    if (!aides) blocPasAPas.open = false;
    h.appendChild(blocPasAPas);
    if (p.source) {
      // Mention exigée par la licence (CC-BY) et due dans tous les cas.
      var credit = el('p', 'aide credit');
      credit.appendChild(document.createTextNode('Partition : Mutopia Project' +
        (p.source.copiste ? ', édition de ' + p.source.copiste : '') + ' · ' + p.source.licence +
        (p.tempoOriginal ? ' · tempo de la partition ♩ = ' + p.tempoOriginal : '') + ' · '));
      var lien = el('a', null, 'fiche');
      lien.href = p.source.url; lien.target = '_blank'; lien.rel = 'noopener';
      credit.appendChild(lien);
      h.appendChild(credit);
    }

    // Tempo : ±10, et, quand l'entraîneur tourne, le pourcentage en cours.
    var ligneTempo = el('div', 'actions');
    var affiche = el('b');
    function majTempo() {
      affiche.textContent = '♩ = ' + tempoEffectif() + (etat.entraineur ? ' (' + etat.pct + ' %)' : '');
      if (typeof majPeTempo === 'function' && peTempo) majPeTempo();
    }
    function tempoEffectif() { return Math.max(20, Math.round(etat.tempo * etat.pct / 100)); }
    var moins = el('button', 'btn', '−10');
    var plus = el('button', 'btn', '+10');
    moins.onclick = function () { etat.tempo = Math.max(30, etat.tempo - 10); majTempo(); };
    plus.onclick = function () { etat.tempo = Math.min(220, etat.tempo + 10); majTempo(); };
    ligneTempo.appendChild(moins); ligneTempo.appendChild(affiche); ligneTempo.appendChild(plus);
    hautLecture.appendChild(ligneTempo);
    majTempo();

    /* Portée, tablature, ou les deux. Le choix est mémorisé : un élève qui
     * apprend à lire la portée veut la portée SEULE, et rebasculer à chaque
     * morceau serait pénible. */
    var barreVue = el('div', 'filtres');
    zone = el('div');

    /* Zoom. null = ajusté à la largeur ; sur une télé, 2 mesures par ligne au
     * plus : l'écran fait 960 px CSS, 4 mesures y donnaient des chiffres de
     * 13 px lus à trois mètres. Sinon une échelle fixe du dessin, et la mise
     * en page met autant de mesures qu'il en tient à cette échelle. */
    var PAS_ZOOM = [0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.3, 2.6, 3, 3.5, 4];
    var zoomLabels = [], zoomPlus = [];
    /* Micro allumé : la tablature passe en grand (200 % par défaut), pour la
     * lire de loin, guitare en main. Ce zoom-là est mémorisé à part (les
     * boutons 🔍 le règlent pendant l'écoute) ; éteindre le micro rend le
     * zoom habituel. -1 = « Ajusté » choisi pendant l'écoute. */
    var ZOOM_MICRO = 2, microZoom = false;
    function zoomRegle() {
      if (microZoom) { var zm = Store.reglages().zoomMicro; return zm === -1 ? null : (zm || ZOOM_MICRO); }
      return Store.reglages().zoomPartition;
    }
    function noterZoom(z) { Store.reglage(microZoom ? 'zoomMicro' : 'zoomPartition', microZoom && z == null ? -1 : z); }
    function largeurSvg(s) { return +((s.getAttribute('viewBox') || '').split(' ')[2]) || 0; }
    /* Vue choisie, ou par défaut selon l'écran : sur un téléphone en
     * portrait, la portée doublerait la longueur d'une tablature déjà faite
     * d'une mesure par ligne — tablature seule ; ailleurs, les deux. */
    function vueActive() {
      return Store.reglages().vuePartition || (Math.min(window.innerWidth || 1024, window.innerHeight || 1024) < 600 ? 'tablature' : 'deux');
    }
    function mettreEnPage() {
      var z = zoomRegle(), l = largeurDispo();
      if (z) return Tablature.miseEnPage(p, l * 0.8 / z, 8);
      return Tablature.miseEnPage(p, l, document.documentElement.classList.contains('tv') ? 2 : 4);
    }
    function appliquerZoom() {
      var z = zoomRegle();
      Array.prototype.forEach.call(zone.querySelectorAll('svg.tab, svg.portee'), function (s) {
        var w = z && largeurSvg(s);
        s.style.width = w ? Math.round(w * z) + 'px' : '';
        s.style.maxWidth = w ? '100%' : '';
      });
      var t = texteZoom();
      zoomLabels.forEach(function (x) { x.textContent = t; });
      var auMax = zoomAuMax();
      zoomPlus.forEach(function (b) { b.disabled = auMax; b.title = auMax ? 'Déjà au plus grand : une mesure occupe toute la largeur' : ''; });
    }
    /* Échelle vraiment appliquée : une mesure ne dépasse jamais la largeur
     * de l'écran (max-width 100 %), donc au-delà, zoomer ne change rien. */
    function echelleReelle() {
      var s0 = zone && zone.querySelector('svg.tab, svg.portee');
      var w = s0 && largeurSvg(s0), r = s0 && s0.getBoundingClientRect().width;
      return w && r ? r / w : null;
    }
    function zoomAuMax() {
      var z = zoomRegle(), e = echelleReelle();
      return !!(z && e && e < z * 0.97);
    }
    function texteZoom() {
      var z = zoomRegle();
      if (!z) return 'Ajusté';
      var e = echelleReelle();
      return e && e < z * 0.97 ? Math.round(e * 100) + ' % (max)' : Math.round(z * 100) + ' %';
    }
    function echelleActuelle() {
      var z = zoomRegle(), e = echelleReelle();
      if (z) return e ? Math.min(z, e) : z;
      return e || 1;
    }
    function zoomer(sens) {
      var c = echelleActuelle();
      var z = sens > 0 ? (PAS_ZOOM.filter(function (x) { return x > c * 1.04; })[0] || PAS_ZOOM[PAS_ZOOM.length - 1])
                       : (PAS_ZOOM.filter(function (x) { return x < c / 1.04; }).pop() || PAS_ZOOM[0]);
      noterZoom(z);
      dessiner();
      if (typeof suiviE !== 'undefined' && suiviE && !suiviE.fini()) { montrerAttendue(); }
    }
    function groupeZoom() {
      var g = el('span', 'zoom-groupe');
      var m = el('button', 'btn', '🔍−'), t = el('button', 'btn zoom-val', texteZoom()), pl = el('button', 'btn', '🔍+');
      m.setAttribute('aria-label', 'Dézoomer'); pl.setAttribute('aria-label', 'Zoomer');
      t.setAttribute('aria-label', 'Ajuster à la largeur');
      m.onclick = function () { zoomer(-1); };
      pl.onclick = function () { zoomer(1); };
      t.onclick = function () { noterZoom(null); dessiner(); if (typeof suiviE !== 'undefined' && suiviE && !suiviE.fini()) montrerAttendue(); };
      zoomLabels.push(t); zoomPlus.push(pl);
      pl.disabled = zoomAuMax();
      g.appendChild(m); g.appendChild(t); g.appendChild(pl);
      return g;
    }

    function dessiner() {
      var vue = vueActive();
      page = mettreEnPage();
      if (vue === 'deux') {
        // Entrelacées ligne par ligne (portée puis sa tablature, comme Guitar
        // Pro) : avant, toute la portée passait avant toute la tablature, qui
        // commençait des milliers de pixels plus bas.
        var po = document.createElement('div'), ta = document.createElement('div');
        po.innerHTML = Portee.svg(p, page);
        ta.innerHTML = Tablature.svg(p, { pxParTemps: page.pxParTemps, mesuresParLigne: page.mesuresParLigne, margeG: 62 });
        var lp = Array.prototype.slice.call(po.children), lt = Array.prototype.slice.call(ta.children);
        zone.innerHTML = '';
        for (var i = 0; i < Math.max(lp.length, lt.length); i++) {
          var paire = el('div', 'systeme');
          if (lp[i]) paire.appendChild(lp[i]);
          if (lt[i]) paire.appendChild(lt[i]);
          zone.appendChild(paire);
        }
      } else {
        zone.innerHTML = vue === 'portee' ? Portee.svg(p, page) : Tablature.svg(p, page);
      }
      Array.prototype.forEach.call(barreVue.children, function (b) {
        b.classList.toggle('actif', b.dataset.vue === vue);
      });
      ligneSuivie = null;
      if (typeof majPagesBientot === 'function' && pages) majPagesBientot();
      appliquerZoom();
      marquerSection();
    }
    [['portee', 'Portée'], ['tablature', 'Tablature'], ['deux', 'Les deux']].forEach(function (v) {
      var b = el('button', '', v[1]);
      b.dataset.vue = v[0];
      b.onclick = function () { Store.reglage('vuePartition', v[0]); dessiner(); };
      barreVue.appendChild(b);
    });
    h.appendChild(barreVue);

    /* Partition en plein écran : la tablature (et/ou la portée) occupe tout
     * l'écran, mise en page sur toute la largeur (plus de mesures par ligne
     * en paysage), avec une barre Jouer / Arrêter / tempo / Quitter, et elle
     * défile seule pour suivre la note jouée. API Fullscreen quand elle
     * existe (masque aussi la barre d'état), sinon simple calque fixe. */
    /* Repères d'une longue tablature : un bouton par section (ou toutes les
     * 8 mesures), qui amène la ligne à l'écran — sur un téléphone, on ne
     * fait pas défiler 30 lignes à la main pour retrouver le refrain. */
    var reperes = el('div', 'reperes');
    var listeReperes = (p.sections && p.sections.length > 1) ? p.sections.map(function (s) { return { titre: s.titre, de: s.de }; }) : [];
    if (!listeReperes.length && nbMesures >= 12) {
      for (var mr = 1; mr <= nbMesures; mr += 8) listeReperes.push({ titre: 'Mes. ' + mr, de: mr });
    }
    if (listeReperes.length) {
      reperes.appendChild(el('span', 'reperes-titre', 'Aller à :'));
      listeReperes.forEach(function (r) {
        var b = el('button', 'btn', r.titre);
        b.onclick = function () { allerMesure(r.de); };
        reperes.appendChild(b);
      });
    } else reperes.hidden = true;
    function ligneDeMesure(m) {
      var lignes = zone.children;
      return lignes[Math.min(lignes.length - 1, Math.floor((m - 1) / page.mesuresParLigne))];
    }
    /* Zone réellement visible : sous l'en-tête collant (ou la barre du plein
     * écran), au-dessus de la barre d'onglets. */
    function bornesVisibles() {
      if (pleinEcranOuvert()) {
        // La ligne d'apprentissage, fixée sous la barre, cache aussi le haut.
        var ct = typeof compteurTours !== 'undefined' && compteurTours && !compteurTours.hidden && compteurTours.classList.contains('en-pe') ? compteurTours.offsetHeight : 0;
        return { haut: peBarre.offsetHeight + ct, bas: window.innerHeight };
      }
      var en = document.querySelector('.entete'), on = $('onglets');
      // Pendant l'écoute, le panneau colle sous l'en-tête : la ligne suivie
      // doit rester visible SOUS lui.
      var pe = typeof panneauE !== 'undefined' && panneauE && !panneauE.hidden ? panneauE.getBoundingClientRect().bottom : 0;
      return { haut: Math.max(en ? Math.max(0, en.getBoundingClientRect().bottom) : 0, pe),
               bas: window.innerHeight - (on && on.offsetParent ? on.offsetHeight : 0) };
    }
    function defilerDe(d) {
      if (pleinEcranOuvert()) {
        if (boitePartition.scrollBy) boitePartition.scrollBy({ top: d, behavior: 'smooth' }); else boitePartition.scrollTop += d;
      } else if (window.scrollBy) window.scrollBy({ top: d, behavior: 'smooth' });
    }
    function amener(ligne, haut) {
      if (!ligne) return;
      var r = ligne.getBoundingClientRect();
      defilerDe(r.top - (haut != null ? haut : bornesVisibles().haut + 8));
    }
    function allerMesure(m) { amener(ligneDeMesure(m)); }
    var boitePartition = el('div', 'partition');
    var peBarre = el('div', 'pe-barre');
    var peTitre = el('span', 'pe-titre', p.titre);
    var peJouer = el('button', 'btn primaire', '▶');
    var peStop = el('button', 'btn', '■');
    var peMoins = el('button', 'btn', '−');
    var peTempo = el('b');
    var pePlus = el('button', 'btn', '+');
    var peQuitter = el('button', 'btn', '✕');
    var peApprendre = el('button', 'btn', '🎯');
    peJouer.setAttribute('aria-label', 'Jouer'); peStop.setAttribute('aria-label', 'Arrêter');
    peQuitter.setAttribute('aria-label', 'Quitter le plein écran');
    peApprendre.setAttribute('aria-label', 'Apprendre par parties');
    [peTitre, peJouer, peStop, peApprendre, peMoins, peTempo, pePlus, groupeZoom(), peQuitter].forEach(function (x) { peBarre.appendChild(x); });
    boitePartition.appendChild(peBarre);
    if (bandeau) boitePartition.appendChild(bandeau);
    var panneauSuite = el('div', 'suite-liste');
    panneauSuite.hidden = true;
    boitePartition.appendChild(panneauSuite);
    // Les lettres sous la tablature : sans cette ligne, « pm » ou « im » ne
    // veulent rien dire pour qui débute (et le pupitre plein écran n'a pas
    // d'autre aide).
    var legende = el('p', 'legende-doigts');
    legende.innerHTML = 'Lettres sous la tablature = doigts de la <b>main droite</b> : <b>p</b> pouce · <b>i</b> index · <b>m</b> majeur · <b>a</b> annulaire. ' +
      'Deux lettres (<b>pm</b>, <b>im</b>…) = deux doigts qui pincent en même temps, de la corde grave à l’aiguë.';
    boitePartition.appendChild(legende);
    boitePartition.appendChild(reperes);
    boitePartition.appendChild(zone);
    /* Tablature plus haute que l'écran : « ⬇ Suite » amène la première ligne
     * qui n'est pas entièrement visible, « ⬆ » revient d'un écran. Les
     * boutons n'apparaissent que si la partition dépasse et qu'elle est à
     * l'écran (pas pendant qu'on lit la description). */
    var pages = el('div', 'pages-partition');
    var bHaut = el('button', 'btn', '⬆'), bSuite = el('button', 'btn primaire', '⬇ Suite');
    bHaut.setAttribute('aria-label', 'Écran précédent de la tablature');
    bSuite.setAttribute('aria-label', 'Écran suivant de la tablature');
    pages.appendChild(bHaut); pages.appendChild(bSuite);
    boitePartition.appendChild(pages);
    function lignesPartition() { return Array.prototype.slice.call(zone.children); }
    bSuite.onclick = function () {
      var b = bornesVisibles();
      var l = lignesPartition().filter(function (x) { return x.getBoundingClientRect().bottom > b.bas + 2; })[0];
      if (l) amener(l);
      setTimeout(majPages, 400);
    };
    bHaut.onclick = function () {
      var b = bornesVisibles();
      var hauteur = b.bas - b.haut - 16;
      var premiere = lignesPartition()[0];
      var r = premiere && premiere.getBoundingClientRect();
      // Pas plus haut que le début de la partition.
      defilerDe(-Math.min(hauteur, r ? Math.max(0, b.haut + 8 - r.top) : hauteur));
      setTimeout(majPages, 400);
    };
    function majPages() {
      if (!zone.isConnected) return;
      var b = bornesVisibles(), z = zone.getBoundingClientRect();
      var visible = z.bottom > b.haut + 40 && z.top < b.bas - 40;
      var avant = z.top < b.haut - 2, apres = z.bottom > b.bas + 2;
      pages.hidden = !(visible && (avant || apres));
      bHaut.disabled = !avant; bSuite.disabled = !apres;
    }
    var minuteurPages = null;
    function majPagesBientot() { clearTimeout(minuteurPages); minuteurPages = setTimeout(majPages, 80); }
    window.addEventListener('scroll', majPagesBientot, { passive: true });
    window.addEventListener('resize', majPagesBientot);
    boitePartition.addEventListener('scroll', majPagesBientot, { passive: true });
    // Pincement à deux doigts (en plus des boutons 🔍) : aperçu immédiat
    // (agrandissement CSS), puis mise en page à la nouvelle échelle au lâcher.
    // La page elle-même ne zoome pas (touch-action).
    var pince = null;
    function ecart(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); }
    zone.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 2) return;
      var r = zone.getBoundingClientRect();
      pince = { d0: ecart(e.touches), z0: echelleActuelle(), r: 1 };
      zone.style.transformOrigin = ((e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left) + 'px ' +
                                   ((e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top) + 'px';
    }, { passive: true });
    zone.addEventListener('touchmove', function (e) {
      if (!pince || e.touches.length !== 2) return;
      e.preventDefault();
      pince.r = Math.max(0.5, Math.min(3, ecart(e.touches) / pince.d0));
      zone.style.transform = 'scale(' + pince.r + ')';
    }, { passive: false });
    zone.addEventListener('touchend', function (e) {
      if (!pince || e.touches.length) return;
      zone.style.transform = ''; zone.style.transformOrigin = '';
      var z = pince.z0 * pince.r; pince = null;
      Store.reglage('zoomPartition', Math.max(PAS_ZOOM[0], Math.min(PAS_ZOOM[PAS_ZOOM.length - 1], Math.round(z * 20) / 20)));
      dessiner();
    });

    /* Fin d'un morceau de la liste : décompte de 5 s puis le suivant. */
    function suite(immediat, note) {
      if (!session) return;
      // Programme : à la fin du dernier passage d'un morceau, on demande
      // comment c'était — c'est ce qui décide quand on le reverra.
      if (!immediat && !note && session.programme && session.ids[session.i + 1] !== session.ids[session.i]) {
        var idFini = session.ids[session.i];
        panneauSuite.hidden = false;
        vide(panneauSuite);
        panneauSuite.appendChild(el('b', null, 'Comment s’est passé « ' + titreDe(idFini) + ' » ?'));
        boutonsRessenti(idFini, function () { suite(false, true); }).forEach(function (b) { panneauSuite.appendChild(b); });
        return;
      }
      var n = session.i + 1;
      if (n >= session.ids.length) {
        if (!session.boucle) {
          panneauSuite.hidden = false;
          vide(panneauSuite);
          panneauSuite.appendChild(el('b', null, '🎉 Liste « ' + session.nom + ' » terminée !'));
          var bOk = el('button', 'btn primaire', 'OK');
          bOk.onclick = function () { panneauSuite.hidden = true; fermerPleinEcran(); };
          panneauSuite.appendChild(bOk);
          arreterSession();
          return;
        }
        n = 0;
      }
      if (immediat) return jouerIndex(n);
      var reste = 5;
      panneauSuite.hidden = false;
      vide(panneauSuite);
      var txt = el('b');
      var bMaint = el('button', 'btn primaire', '▶ Maintenant');
      var bStopS = el('button', 'btn', '⏹ Arrêter');
      bMaint.onclick = function () { jouerIndex(n); };
      bStopS.onclick = function () { arreterSession(); panneauSuite.hidden = true; if (bandeau) bandeau.remove(); };
      panneauSuite.appendChild(txt); panneauSuite.appendChild(bMaint); panneauSuite.appendChild(bStopS);
      function maj() { txt.textContent = 'Suivant : ' + titreDe(session.ids[n]) + ' dans ' + reste + ' s'; }
      maj();
      clearInterval(minuteurSuite);
      minuteurSuite = setInterval(function () {
        if (!session) { clearInterval(minuteurSuite); return; }
        reste -= 1;
        if (reste <= 0) jouerIndex(n); else maj();
      }, 1000);
    }
    h.appendChild(boitePartition);
    var bPleinEcran = el('button', 'btn', '⛶ Plein écran');
    var barrePE = el('div', 'partition-barre');
    barrePE.appendChild(groupeZoom());
    barrePE.appendChild(bPleinEcran);
    h.insertBefore(barrePE, boitePartition);

    function pleinEcranOuvert() { return boitePartition.classList.contains('plein-ecran'); }
    function majPeTempo() { peTempo.textContent = '♩ ' + tempoEffectif(); }
    function ouvrirPleinEcran() {
      boitePartition.classList.add('plein-ecran');
      document.documentElement.classList.add('plein-ecran-ouvert');
      majPeTempo();
      // Sur le document entier : la fiche est reconstruite à chaque morceau
      // d'une liste, un plein écran posé sur un élément sauterait.
      var de = document.documentElement;
      var req = de.requestFullscreen || de.webkitRequestFullscreen;
      if (req && !(document.fullscreenElement || document.webkitFullscreenElement)) {
        try { var pr = req.call(de); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {}
      }
      // Touche Retour (télécommande, geste Android) : elle referme le plein
      // écran au lieu de quitter l'appli. Une seule entrée d'historique, même
      // quand une liste reconstruit la fiche à chaque morceau.
      if (!(history.state && history.state.pleinEcran)) {
        try { history.pushState({ pleinEcran: true }, ''); } catch (e) {}
      }
      dessiner();
      boitePartition.scrollTop = 0;
      if (typeof placerCompteur === 'function') placerCompteur();
      // Le focus restait sur « Plein écran », caché sous le calque.
      peJouer.focus();
    }
    function fermerPleinEcran(depuisHistorique) {
      if (!pleinEcranOuvert()) return;
      if (depuisHistorique !== true && history.state && history.state.pleinEcran) {
        try { history.back(); } catch (e) {}
      }
      boitePartition.classList.remove('plein-ecran');
      document.documentElement.classList.remove('plein-ecran-ouvert');
      var fs = document.fullscreenElement || document.webkitFullscreenElement;
      var exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (fs && exit) { try { var pr = exit.call(document); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {} }
      dessiner();
      if (typeof placerCompteur === 'function') placerCompteur();
      if (bPleinEcran.isConnected) bPleinEcran.focus();
    }
    bPleinEcran.onclick = ouvrirPleinEcran;
    peQuitter.onclick = function () { fermerPleinEcran(); };
    window.addEventListener('popstate', function () {
      if (pleinEcranOuvert() && boitePartition.isConnected) fermerPleinEcran(true);
    });
    /* Télécommande en plein écran : dpad-nav.js déplace le focus entre les
     * boutons de la barre ; quand il n'y a rien plus haut/plus bas, haut/bas
     * font défiler la partition. Touches média : lecture et zoom. */
    document.addEventListener('keydown', function (e) {
      if (!pleinEcranOuvert() || !boitePartition.isConnected || e.defaultPrevented) return;
      var k = e.key;
      if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'PageDown' || k === 'PageUp') {
        var d = (/Down/.test(k) ? 1 : -1) * Math.round(boitePartition.clientHeight * 0.6);
        if (boitePartition.scrollBy) boitePartition.scrollBy({ top: d, behavior: 'smooth' });
        else boitePartition.scrollTop += d;
      } else if (k === 'MediaPlayPause' || k === 'MediaPlay') {
        if (Tablature.enLecture()) bStop.onclick(); else bJouer.onclick();
      } else if (k === 'MediaStop' || k === 'MediaPause') {
        bStop.onclick();
      } else if (k === 'MediaFastForward' || k === '+') {
        zoomer(1);
      } else if (k === 'MediaRewind' || k === '-') {
        zoomer(-1);
      } else return;
      e.preventDefault();
    });
    // Sortie par le geste « retour » du système ou la touche Échap.
    document.addEventListener('fullscreenchange', function () {
      if (!document.fullscreenElement && pleinEcranOuvert() && boitePartition.isConnected) fermerPleinEcran();
    });
    // Rotation / redimensionnement : on remet en page à la nouvelle largeur.
    var dernierL = largeurDispo(), minuteurL = null;
    window.addEventListener('resize', function () {
      clearTimeout(minuteurL);
      minuteurL = setTimeout(function () {
        if (!zone.isConnected) return;
        var l = largeurDispo();
        if (Math.abs(l - dernierL) > 20) { dernierL = l; dessiner(); }
      }, 200);
    });
    /* Suit la note jouée : la ligne en cours reste à l'écran, en plein écran
     * comme sur la page (téléphone : les deux mains sont sur la guitare). */
    var ligneSuivie = null;
    function suivreLigne() {
      var n = zone.querySelector('.en-cours');
      var ligne = n && n.closest('.systeme, .tab-ligne, .portee-ligne-bloc');
      if (!ligne || ligne === ligneSuivie) return;
      // Sur la page : seulement si la partition est à l'écran — on ne
      // vient pas arracher l'élève à la lecture de la description.
      if (!pleinEcranOuvert()) {
        var z = zone.getBoundingClientRect();
        if (z.bottom < 0 || z.top > window.innerHeight) return;
      }
      ligneSuivie = ligne;
      var r = ligne.getBoundingClientRect(), b = bornesVisibles();
      if (r.top < b.haut + 6 || r.bottom > b.bas - 20) amener(ligne, b.haut + Math.round(window.innerHeight * 0.15));
    }

    // Manche virtuel : la note jouée s'allume là où poser le doigt.
    var manche = el('div', 'manche-boite');
    function majManche(temps) {
      var pts = temps == null ? [] : pointsManche(p.notes.filter(function (n) { return n.temps === temps; }));
      var maxCase = p.notes.reduce(function (m, n) { return Math.max(m, n.frette); }, 0);
      manche.innerHTML = Manche.svg({ cases: Math.max(5, Math.min(19, maxCase + 1)), points: pts });
    }
    h.appendChild(manche);
    majManche(null);

    var guide = guideMains(p, function (temps) {
      Array.prototype.forEach.call(zone.querySelectorAll('.tab-note, .portee-note'), function (g) {
        g.classList.toggle('en-cours', parseFloat(g.dataset.temps) === temps);
      });
      majManche(temps);
    });
    if (aides) h.insertBefore(guide.boite, manche);

    var actions = el('div', 'actions');
    var bJouer = el('button', 'btn primaire', '▶ Écouter');
    var bStop = el('button', 'btn', '■ Arrêter');
    var bMetro = el('button', 'btn', '🥁 Métronome seul');
    var bApprendre = el('button', 'btn', '🎯 Apprendre');
    bApprendre.setAttribute('aria-label', 'Apprendre ce morceau par parties');
    actions.appendChild(bJouer); actions.appendChild(bStop); actions.appendChild(bApprendre); actions.appendChild(bMetro);
    hautLecture.insertBefore(actions, hautLecture.firstChild);

    /* Interrupteur « 🎤 Micro » : une fois allumé, l'app écoute TOUT le
     * morceau, du début à la fin (même si une section est en boucle), note
     * après note, et dit si c'est juste. Elle attend la bonne note (pas de
     * tempo imposé) : on joue à son rythme. Le micro reste allumé jusqu'à ce
     * qu'on l'éteigne — à la fin, rejouer la première note relance un tour —
     * et se referme si on quitte la page. */
    // Deux modes, jamais sur les exercices du cours (pouce buté, Ve position,
    // riffs) : note à note pour les morceaux joués note à note ; « accords »
    // pour les grilles grattées (chansons, Zombie) — l'app reconnaît alors
    // l'accord à chaque coup de gratte (Ecoute.SuiviAccords).
    var horsExercices = p.categorie !== 'entrainement' && p.categorie !== 'accords';
    var modeAccords = horsExercices && !!(p.mains && p.mains.gauche && p.mains.gauche.length > 1) &&
      p.notes.some(function (n) { return n.accord; }) && (p.chanson || p.notes.some(function (n) { return n.accord && p.notes.filter(function (x) { return x.temps === n.temps; }).length > 2; }));
    var ecoutable = horsExercices && (modeAccords || p.notes.some(function (n) { return n.midi != null; }));
    var bEcoute = el('button', 'btn', '🎤 Micro');
    bEcoute.setAttribute('aria-pressed', 'false');
    if (ecoutable) actions.appendChild(bEcoute);
    function nomAccord(id) {
      var a = (p.mains && p.mains.gauche || []).filter(function (x) { return x.id === id; })[0];
      return a && a.fr ? a.fr.replace(/ \(barré\)$/, '') + ' (' + id + ')' : id;
    }
    // Ce qui change d'un mode à l'autre : le suivi, le nom affiché, la valeur comparée.
    function nouveauSuivi() { return modeAccords ? new Ecoute.SuiviAccords(p.notes) : new Ecoute.Suivi(notesEcoute()); }
    function nomE(x) { return modeAccords ? nomAccord(x) : Theorie.nomSansOctave(x); }
    function valeurE(n) { return modeAccords ? n.accord : n.midi; }
    function modelesAccords() {
      var m = {};
      p.mains.gauche.forEach(function (a) { m[a.id] = Ecoute.modeleAccord(a.frettes, etat.capo || 0); });
      return m;
    }
    function majBoutonMicro(allume) {
      bEcoute.textContent = allume ? '🎤 Micro allumé' : '🎤 Micro';
      bEcoute.classList.toggle('primaire', allume);
      bEcoute.setAttribute('aria-pressed', allume ? 'true' : 'false');
    }
    var panneauE = el('div', 'carte ecoute-panneau');
    panneauE.hidden = true;
    // Placé dans la page elle-même (pas dans la barre de lecture, trop courte
    // pour qu'il reste collé en haut pendant que la tablature défile).
    hautLecture.appendChild(panneauE);
    var suiviE = null, verdictE = null, entenduE = '…', zoomEcoute = null, dernierBrut = null, nbBrut = 0;
    var CORDES_NOM = ['', '1re corde (Mi aigu)', '2e corde (Si)', '3e corde (Sol)', '4e corde (Ré)', '5e corde (La)', '6e corde (Mi grave)'];
    // Tout le morceau, toujours : la section en boucle ne limite pas l'écoute.
    function notesEcoute() {
      var capo = etat.capo || 0;
      return p.notes.filter(function (n) { return n.midi != null; })
        .map(function (n) { return { temps: n.temps, midi: n.midi + capo, corde: n.corde, frette: n.frette, doigt: n.doigt }; });
    }
    function decrire(n) {
      if (modeAccords) return nomAccord(n.accord) + ' — mesure ' + (Math.floor(n.temps / parMesure) + 1);
      return CORDES_NOM[n.corde] + ', ' + (n.frette ? 'case ' + n.frette + (n.doigt ? ' (doigt ' + n.doigt + ')' : '') : 'à vide') +
        ' — ' + Theorie.nomSansOctave(n.midi);
    }
    function montrerAttendue() {
      var e = suiviE && suiviE.attendue();
      Array.prototype.forEach.call(zone.querySelectorAll('.tab-note, .portee-note'), function (g) {
        g.classList.toggle('en-cours', !!e && parseFloat(g.dataset.temps) === e[0].temps);
      });
      if (e) { if (etat.manche) majManche(e[0].temps); guide.suivre(e[0].temps); suivreDoux(); }
    }
    /* Pendant l'écoute, la tablature avance tranquillement : à chaque
     * nouvelle ligne, la page glisse en douceur (~0,7 s) pour garder la note
     * attendue juste sous le panneau, au lieu de sauter. */
    var animDoux = null;
    function defilerDoux(d, ms) {
      if (!d) return;
      if (animDoux) animDoux.stop = true;
      var raf = window.requestAnimationFrame;
      if (!raf || !window.scrollTo) { defilerDe(d); return; }
      var a = { stop: false }, y0 = window.scrollY || window.pageYOffset || 0, t0 = null, duree = ms || 700;
      animDoux = a;
      raf(function pas(t) {
        if (a.stop) return;
        if (t0 == null) t0 = t;
        var k = Math.min(1, (t - t0) / duree), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        window.scrollTo(0, y0 + d * e);
        if (k < 1) raf(pas); else if (animDoux === a) animDoux = null;
      });
    }
    function suivreDoux() {
      var n = zone.querySelector('.en-cours');
      var ligne = n && n.closest('.systeme, .tab-ligne, .portee-ligne-bloc');
      if (!ligne || ligne === ligneSuivie) return;
      ligneSuivie = ligne;
      defilerDoux(ligne.getBoundingClientRect().top - (bornesVisibles().haut + 8));
    }
    function rendreEcoute() {
      vide(panneauE);
      panneauE.classList.toggle('fini', !!suiviE && suiviE.fini());
      if (!suiviE) return;
      var b = suiviE.bilan();
      if (suiviE.fini()) {
        panneauE.appendChild(el('h3', null, b.pct >= 90 ? '🎉 Bravo !' : b.pct >= 70 ? '👍 Presque !' : '💪 Encore un peu de travail'));
        panneauE.appendChild(el('p', 'ecoute-score', b.justes + ' / ' + b.total + (modeAccords ? ' accords justes' : ' notes justes') + ' du premier coup (' + b.pct + ' %)'));
        if (b.erreurs.length) {
          var ul = el('ul', 'ecoute-erreurs');
          b.erreurs.slice(0, 6).forEach(function (x) {
            var t = suiviE.etapes[x.etape][0].temps;
            ul.appendChild(el('li', null, 'Mesure ' + (Math.floor(t / parMesure) + 1) + ' : ' + nomE(x.entendu) + ' au lieu de ' +
              nomE(x.attendu) + (modeAccords ? '' : ' (' + decrire(suiviE.etapes[x.etape][0]) + ')')));
          });
          if (b.erreurs.length > 6) ul.appendChild(el('li', null, '… et ' + (b.erreurs.length - 6) + ' autre(s).'));
          panneauE.appendChild(ul);
        }
        // Recommandations : calculées une fois par tour, avec le score du tour
        // précédent, puis ce score est retenu pour le prochain.
        if (!suiviE.conseils) {
          suiviE.conseils = modeAccords ? Ecoute.conseilsAccords(suiviE, parMesure, Store.scoreEcoute(p.id), nomAccord)
            : Ecoute.conseils(suiviE, parMesure, Store.scoreEcoute(p.id));
          Store.noterScoreEcoute(p.id, b.pct);
        }
        var rec = el('div', 'ecoute-conseils');
        rec.appendChild(el('b', null, '💡 Mes recommandations'));
        suiviE.conseils.forEach(function (c) {
          var li = el('p', null, c.texte);
          if (c.action) {
            var bA = el('button', 'btn', c.bouton);
            bA.onclick = function () {
              var act = {}; Object.keys(c.action).forEach(function (k) { act[k] = c.action[k]; });
              if (act.a == null) act.a = nbMesures;
              eteindreMicro();
              appliquerEtape(act);
            };
            li.appendChild(document.createElement('br'));
            li.appendChild(bA);
          }
          rec.appendChild(li);
        });
        panneauE.appendChild(rec);
        panneauE.appendChild(el('p', 'aide', '🎤 Le micro reste allumé : rejoue la première note du morceau pour refaire un tour.'));
        var act = el('div', 'actions');
        var bRe = el('button', 'btn', '↺ Recommencer');
        bRe.onclick = recommencer;
        var bOff = el('button', 'btn', '■ Éteindre le micro');
        bOff.onclick = eteindreMicro;
        act.appendChild(bRe); act.appendChild(bOff);
        panneauE.appendChild(act);
        return;
      }
      var e = suiviE.attendue();
      var tete = el('p', 'aide ecoute-etat');
      // Court : sur un téléphone, la ligne tient sans être coupée.
      tete.appendChild(document.createTextNode('🎤 ' + (modeAccords ? 'accord ' : 'note ') + (suiviE.i + 1) + ' / ' + b.total + ' · ' + b.justes + ' juste' + (b.justes > 1 ? 's' : '') + ' · '));
      tete.appendChild(el('span', 'ecoute-entendu', 'j’entends : ' + entenduE));
      panneauE.appendChild(tete);
      panneauE.appendChild(el('p', 'ecoute-attendue', (modeAccords ? 'Gratte : ' : e.length > 1 ? 'Ensemble (une suffit) : ' : 'Joue : ') + decrire(e[0])));
      // La ligne du verdict a toujours sa place, même vide : le panneau garde
      // la même hauteur, et la tablature dessous ne saute pas.
      panneauE.appendChild(el('p', 'ecoute-verdict ' + (verdictE ? verdictE.classe : 'vide'), verdictE ? verdictE.texte : '\u00a0'));
      var act2 = el('div', 'actions');
      var bP = el('button', 'btn', 'Passer ›');
      bP.onclick = function () { suiviE.passer(); verdictE = null; rendreEcoute(); montrerAttendue(); };
      var bD = el('button', 'btn', '⏮ Début');
      bD.onclick = recommencer;
      var bA = el('button', 'btn', '■ Éteindre');
      bA.setAttribute('aria-label', 'Éteindre le micro');
      bA.onclick = eteindreMicro;
      act2.className = 'actions ecoute-boutons';
      act2.appendChild(bP); act2.appendChild(bD); act2.appendChild(bA);
      panneauE.appendChild(act2);
      // Le zoom à portée de main pendant l'écoute : les boutons du haut de
      // la page sont loin quand la tablature a défilé. Le même groupe est
      // réutilisé d'un affichage à l'autre.
      if (!zoomEcoute) { zoomEcoute = el('div', 'actions ecoute-zoom'); zoomEcoute.appendChild(groupeZoom()); }
      panneauE.appendChild(zoomEcoute);
    }
    function eteindreMicro() {
      Ecoute.arreter();
      suiviE = null; panneauE.hidden = true; vide(panneauE);
      majBoutonMicro(false);
      effacer();
      if (microZoom) { microZoom = false; dessiner(); }
    }
    function recommencer() {
      suiviE = nouveauSuivi(); verdictE = null;
      rendreEcoute(); amenerAttendue();
    }
    function demarrerEcoute() {
      Ecoute.demarrer(function (midi) {
        if (!suiviE) return;
        // Pendant « ▶ Écouter », le micro entendrait la guitare de l'app.
        if (Tablature.enLecture()) return;
        // Morceau fini, micro toujours allumé : la première note relance un tour.
        if (suiviE.fini()) {
          var premier = nouveauSuivi();
          if (!premier.attendue().some(function (n) { return valeurE(n) === midi; })) return;
          suiviE = premier;
        }
        var att = suiviE.attendue();
        var r = suiviE.entendu(midi, Date.now());
        if (r.resultat === 'juste') verdictE = { classe: 'juste', texte: '✓ Juste : ' + nomE(midi) };
        else if (r.resultat === 'faux') verdictE = { classe: 'faux', texte: '✗ J’entends ' + nomE(midi) + ', il faut ' + nomE(valeurE(att[0])) + (modeAccords ? ' : regarde le dessin et regratte.' : ' : rejoue-la.') };
        else if (r.resultat === 'doute') verdictE = { classe: 'doute', texte: '❔ On dirait ' + nomE(midi) + ' : regratte pour vérifier.' };
        rendreEcoute(); montrerAttendue();
      }, function (m) {
        // Accords : l'affichage en direct ne change que si le même accord est
        // entendu trois mesures de suite (~120 ms) : pendant un changement,
        // l'accord qui s'éteint et celui qui arrive se mêlent un instant.
        if (modeAccords) {
          var brut = m.accord || null;
          if (brut !== dernierBrut) { dernierBrut = brut; nbBrut = 1; return; }
          if (++nbBrut < 3) return;
        }
        var t = modeAccords ? (m.accord || '…')
          : m.midi == null ? '…' : Theorie.nomSansOctave(m.midi) + (Math.abs(m.ecart) > 25 ? (m.ecart > 0 ? ' (un peu haut)' : ' (un peu bas)') : '');
        if (t !== entenduE) { entenduE = t; var x = panneauE.querySelector('.ecoute-entendu'); if (x) x.textContent = 'j’entends : ' + t; }
      }, function (msg) {
        suiviE = null; vide(panneauE);
        panneauE.appendChild(el('p', 'ecoute-verdict faux', '🎤 ' + msg));
        majBoutonMicro(false);
        if (microZoom) { microZoom = false; dessiner(); }
      }, function () {
        // La note attendue : validée dès qu'on l'entend nettement.
        var e = suiviE && !suiviE.fini() ? suiviE.attendue() : null;
        return e ? e.map(valeurE) : (suiviE ? nouveauSuivi().attendue().map(valeurE) : null);
      }, modeAccords ? { accords: modelesAccords() } : null);
    }
    // La note attendue juste sous le panneau collé en haut.
    function amenerAttendue() {
      var e0 = suiviE && suiviE.attendue();
      var cible = e0 && zone.querySelector('.tab-note[data-temps="' + e0[0].temps + '"]');
      var ligneC = cible && cible.closest('.systeme, .tab-ligne, .portee-ligne-bloc');
      if (ligneC) { ligneSuivie = ligneC; defilerDoux(ligneC.getBoundingClientRect().top - (bornesVisibles().haut + 8), 500); }
      montrerAttendue();
    }
    bEcoute.onclick = function () {
      if (suiviE) { eteindreMicro(); return; }
      Tablature.arreter(); effacer();
      var suiviNeuf = nouveauSuivi();
      if (!suiviNeuf.etapes.length) return;
      suiviE = suiviNeuf; verdictE = null; entenduE = '…';
      if (hautLecture.parentNode && panneauE.parentNode === hautLecture) hautLecture.parentNode.insertBefore(panneauE, hautLecture.nextSibling);
      panneauE.hidden = false;
      // Collé sous l'en-tête : le verdict reste à l'écran quand la tablature défile.
      var ent = document.querySelector('.entete');
      panneauE.style.top = (ent ? ent.offsetHeight : 0) + 'px';
      majBoutonMicro(true);
      // Zoom de lecture : la tablature en grand pendant l'écoute.
      microZoom = true; dessiner();
      rendreEcoute();
      demarrerEcoute();
      // Une seconde fois un peu plus tard : à l'ouverture, la tablature se
      // redessine dès que la largeur de l'écran est connue.
      amenerAttendue();
      setTimeout(amenerAttendue, 400);
    };

    // Options de travail : des interrupteurs, pas des cases à cocher — plus
    // gros au doigt, et atteignables à la télécommande.
    var opts = el('div', 'filtres options-lecture');
    function interrupteur(cle, libelle, surChange) {
      var b = el('button', '', libelle);
      function maj() { b.classList.toggle('actif', !!etat[cle]); b.setAttribute('aria-pressed', etat[cle] ? 'true' : 'false'); }
      b.onclick = function () { etat[cle] = !etat[cle]; maj(); if (surChange) surChange(); };
      maj();
      majs.push(maj);
      opts.appendChild(b);
      return b;
    }
    var majs = [];
    interrupteur('boucle', '🔁 Boucle');
    interrupteur('entraineur', '📈 Entraîneur de vitesse', function () {
      // L'entraîneur n'a de sens qu'en boucle : il accélère à chaque tour.
      etat.pct = etat.entraineur ? 60 : 100;
      if (etat.entraineur && !etat.boucle) { etat.boucle = true; opts.children[0].classList.add('actif'); }
      majTempo();
    });
    interrupteur('decompte', '⏱ Décompte', function () { Store.reglage('decompte', etat.decompte); });
    interrupteur('clic', '🥁 Clic', function () { Store.reglage('clicLecture', etat.clic); });
    interrupteur('muet', '🔇 Guitare muette');
    interrupteur('manche', '🎸 Manche', function () { manche.hidden = !etat.manche; });
    h.appendChild(opts);
    if (aides) h.appendChild(el('p', 'aide', 'Entraîneur de vitesse : démarre à 60 % du tempo et gagne 5 % à chaque tour, jusqu’à 100 %. Guitare muette : l’app tient le temps et suit la partition, c’est toi qui joues.'));

    // Section (boucle A-B) et capodastre : des ± plutôt qu'un curseur, qui
    // capturerait les flèches de la télécommande.
    function reglage(libelle, get, moinsFn, plusFn) {
      var l = el('div', 'actions reglage-lecteur');
      l.appendChild(el('span', 'reglage-nom', libelle));
      var m = el('button', 'btn', '−'), v = el('b'), pl = el('button', 'btn', '+');
      function maj() { v.textContent = get(); }
      m.onclick = function () { moinsFn(); maj(); marquerSection(); };
      pl.onclick = function () { plusFn(); maj(); marquerSection(); };
      l.appendChild(m); l.appendChild(v); l.appendChild(pl);
      maj();
      majs.push(maj);
      h.appendChild(l);
    }
    reglage('Depuis la mesure', function () { return etat.de; },
      function () { etat.de = Math.max(1, etat.de - 1); },
      function () { etat.de = Math.min(etat.a, etat.de + 1); });
    reglage('Jusqu’à la mesure', function () { return etat.a + ' / ' + nbMesures; },
      function () { etat.a = Math.max(etat.de, etat.a - 1); },
      function () { etat.a = Math.min(nbMesures, etat.a + 1); });
    reglage('Capodastre', function () { return etat.capo ? 'case ' + etat.capo : 'aucun'; },
      function () { etat.capo = Math.max(0, etat.capo - 1); },
      function () { etat.capo = Math.min(9, etat.capo + 1); });

    // Les notes hors de la section sont estompées : on voit ce qu'on boucle.
    function marquerSection() {
      var de = (etat.de - 1) * parMesure, a = etat.a * parMesure;
      Array.prototype.forEach.call(zone.querySelectorAll('.tab-note, .portee-note'), function (g) {
        var t = parseFloat(g.dataset.temps);
        g.classList.toggle('hors-section', t < de || t >= a);
      });
      // Pendant « 🎯 Apprendre », seules les lignes de la partie en cours
      // restent affichées (mesures 1 à 4 : les lignes 1 et 3, pas les autres).
      var seule = typeof parcours !== 'undefined' && parcours && !parcours.fini, mpl = page.mesuresParLigne;
      Array.prototype.forEach.call(zone.children, function (l, i) {
        var m1 = i * mpl + 1, m2 = (i + 1) * mpl;
        l.hidden = seule && (m2 < etat.de || m1 > etat.a);
      });
    }
    dessiner();

    // Tablature texte : pour la recopier, l'envoyer, l'imprimer.
    var texte = document.createElement('details');
    texte.innerHTML = '<summary>Tablature texte (à copier)</summary>';
    var pre = el('pre', 'tab-texte', Tablature.versTexte(p, page.mesuresParLigne));
    var bCopier = el('button', 'btn', '📋 Copier');
    bCopier.onclick = function () {
      if (navigator.clipboard) navigator.clipboard.writeText(pre.textContent).then(function () { bCopier.textContent = '✓ Copiée'; }, function () {});
    };
    texte.appendChild(pre); texte.appendChild(bCopier);
    h.appendChild(texte);

    // Rappel de lecture, replié : utile les premières semaines, encombrant
    // ensuite — <details> laisse l'élève décider, sans code de notre part.
    if (aides) {
      var aide = document.createElement('details');
      aide.innerHTML = '<summary>Comment lire cette tablature ?</summary>' + Illustrations.rendre('tablature');
      h.appendChild(aide);
    }

    if (p.perso) {
      var gestion = el('div', 'actions');
      var bModif = el('button', 'btn', '✏️ Modifier');
      bModif.onclick = function () { ouvrirEditeur(p.id); };
      var bSuppr = el('button', 'btn', '🗑 Supprimer');
      bSuppr.onclick = function () {
        if (!window.confirm('Supprimer « ' + p.titre + ' » ?')) return;
        Store.supprimerTablature(p.id);
        aller('morceaux');
      };
      gestion.appendChild(bModif); gestion.appendChild(bSuppr);
      h.appendChild(gestion);
    }

    function effacer() {
      Array.prototype.forEach.call(zone.querySelectorAll('.tab-note, .portee-note'), function (g) { g.classList.remove('en-cours'); });
      majManche(null);
      pupitre.fin();
    }
    function surligner(note) {
      Array.prototype.forEach.call(zone.querySelectorAll('.tab-note, .portee-note'), function (g) {
        g.classList.toggle('en-cours', parseFloat(g.dataset.temps) === note.temps);
      });
      if (etat.manche) majManche(note.temps);
      guide.suivre(note.temps);
      suivreLigne();
      if (window.CasqueVR) CasqueVR.note(note);
      pupitre.note(note);
    }
    function lancer(premier) {
      if (premier) Store.morceauJoue(p.id);
      Tablature.jouer(p, {
        tempo: tempoEffectif(),
        de: (etat.de - 1) * parMesure,
        a: etat.a * parMesure,
        capo: etat.capo,
        // Le décompte n'est donné qu'au premier tour : en boucle, la reprise
        // doit s'enchaîner comme une vraie répétition.
        decompte: premier && etat.decompte ? Math.max(2, Math.round(parMesure)) : 0,
        metronome: etat.clic,
        muet: etat.muet,
        timbre: Store.reglages().timbre,
        surNote: function (n, i) { surligner(n); if (Cast.connecte()) Cast.afficherMorceau(p, i); },
        surFin: function () {
          effacer();
          if (enListe && session && !etat.boucle && zone.isConnected) { suite(false); return; }
          if (!etat.boucle || (ecranCourant !== 'morceau' && ecranCourant !== 'pupitre')) { if (window.CasqueVR) CasqueVR.fin(); return; }
          if (etat.entraineur && etat.pct < 100) { etat.pct = Math.min(100, etat.pct + 5); majTempo(); pupitre.maj(); }
          if (tourFini()) return;   // parcours « Apprendre » : il a pris la suite
          lancer(false);
        }
      });
    }
    /* Une étape du parcours règle le lecteur comme un professeur le ferait :
     * section, tempo, boucle, guitare muette — puis lance la lecture. */
    /* Répétitions comptées : une étape du pas à pas fixe un objectif de tours
     * (3 sans t'arrêter) ; la barre affiche le tour en cours, et au tour
     * visé propose de cocher l'étape et de passer à la suivante. */
    var compteurTours = el('div', 'compteur-tours');
    compteurTours.hidden = true;
    hautLecture.appendChild(compteurTours);
    function majCompteur() { majCompteurContenu(); placerCompteur(); }
    function majCompteurContenu() {
      vide(compteurTours);
      if (parcours && parcours.fini) {
        compteurTours.hidden = false;
        compteurTours.appendChild(el('span', 'compteur-texte', '🎉 Toutes les parties sont apprises.'));
        var kv = etapesM.map(function (e, k) { return k; }).filter(function (k) { return etapesM[k].action.entraineur; })[0];
        if (kv != null) {
          var bV = el('button', 'btn primaire', '📈 Monter en vitesse');
          bV.onclick = function () { parcours = null; appliquerEtape(etapesM[kv].action, kv); };
          compteurTours.appendChild(bV);
        }
        return;
      }
      if (!etat.objectif) { compteurTours.hidden = true; return; }
      compteurTours.hidden = false;
      var fait = etat.tours >= etat.objectif;
      if (parcours) {
        // Une seule ligne : où on en est. Pas d'explication à lire.
        var e = etapesM[etat.etapeK], rang = parcours.liste.indexOf(etat.etapeK) + 1;
        var debut = '🎯 ' + rang + ' / ' + parcours.liste.length + ' · ' + e.titre.replace(/ — mesures? .*$/, '') + ' · mesures ' + etat.de + ' à ' + etat.a + ' · ';
        if (parcours.micro && micP) {
          // Au micro : la note à jouer, ce qu'on entend, le verdict.
          compteurTours.appendChild(el('span', 'compteur-texte', '🎤 ' + debut + 'tour ' + Math.min(etat.tours + 1, etat.objectif) + ' / ' + etat.objectif));
          var att = micP.suivi.attendue();
          var ligne2 = el('div', 'p-micro');
          ligne2.appendChild(el('b', 'p-joue', att ? (modeAccords ? 'Gratte : ' : 'Joue : ') + decrire(att[0]) : ''));
          ligne2.appendChild(el('span', 'p-entendu', 'j’entends : ' + micP.entendu));
          compteurTours.appendChild(ligne2);
          compteurTours.appendChild(el('div', 'ecoute-verdict ' + (micP.verdict ? micP.verdict.classe : 'vide'), micP.verdict ? micP.verdict.texte : '\u00a0'));
          var bPrecM = el('button', 'btn', '⏮');
          bPrecM.setAttribute('aria-label', 'Partie précédente'); bPrecM.disabled = rang <= 1;
          bPrecM.onclick = function () { allerEtapeParcours(-1); };
          var bRecom = el('button', 'btn', '↺ Recommencer');
          bRecom.onclick = function () { micP.suivi = suiviSection(); micP.verdict = null; majCompteur(); montrerP(); };
          var bSuivM = el('button', 'btn', '⏭ Suivante');
          bSuivM.onclick = function () { etapeSuivanteParcours(false); };
          compteurTours.appendChild(bPrecM); compteurTours.appendChild(bRecom); compteurTours.appendChild(bSuivM);
        } else if (parcours.auto) {
          compteurTours.appendChild(el('span', 'compteur-texte', debut + 'tour ' + Math.min(etat.tours + 1, etat.objectif) + ' / ' + etat.objectif));
          var bEnc = el('button', 'btn', '↺ Encore');
          bEnc.onclick = function () { etat.tours = 0; majCompteur(); };
          var bSuiv = el('button', 'btn', '⏭ Suivante');
          bSuiv.onclick = function () { etapeSuivanteParcours(false); };
          compteurTours.appendChild(bEnc); compteurTours.appendChild(bSuiv);
        } else {
          // Manuel : la boucle tourne tant qu'on veut ; c'est l'élève qui passe.
          compteurTours.appendChild(el('span', 'compteur-texte', debut + 'tour ' + (etat.tours + 1) + (fait ? ' · ✓ objectif atteint' : ' · objectif ' + etat.objectif)));
          var bPrec = el('button', 'btn', '⏮ Précédente');
          bPrec.disabled = rang <= 1;
          bPrec.onclick = function () { allerEtapeParcours(-1); };
          var bOkM = el('button', 'btn' + (fait ? ' primaire' : ''), '✓ Réussie, la suivante');
          bOkM.onclick = function () { etapeSuivanteParcours(true); };
          var bPas = el('button', 'btn', '⏭ Passer');
          bPas.onclick = function () { etapeSuivanteParcours(false); };
          compteurTours.appendChild(bPrec); compteurTours.appendChild(bOkM); compteurTours.appendChild(bPas);
        }
        return;
      }
      compteurTours.appendChild(el('span', 'compteur-texte', (fait ? '✓ ' : '🔁 ') + 'Tour ' + Math.min(etat.tours + 1, etat.objectif) + ' / ' + etat.objectif +
        (fait ? ' fait' : '') + ' · mesures ' + etat.de + ' à ' + etat.a + ' · ' + etat.pct + ' %'));
      if (fait && etat.etapeK != null && blocPasAPas) {
        compteurTours.appendChild(el('span', 'aide', ' — joués sans t’arrêter ? '));
        var bOk = el('button', 'btn primaire', '✓ Étape réussie, la suivante');
        bOk.onclick = function () {
          Store.marquerEtape(p.id, etat.etapeK, true);
          etat.objectif = 0; majCompteur();
          bStop.onclick();
          blocPasAPas.rafraichir(); blocPasAPas.open = true;
          var prochaine = blocPasAPas.querySelector('.etape.prochaine');
          defiler(prochaine || blocPasAPas);
        };
        var bEncore = el('button', 'btn', 'Encore 3 tours');
        bEncore.onclick = function () { etat.tours = 0; majCompteur(); };
        compteurTours.appendChild(bOk); compteurTours.appendChild(bEncore);
      }
    }
    /* En plein écran, la ligne d'apprentissage se fixe sous la barre du haut
     * (la tablature défile dessous) ; hors plein écran, elle revient sur la
     * page, sous les boutons de lecture. */
    function placerCompteur() {
      var pe = pleinEcranOuvert();
      if (pe && compteurTours.parentNode !== boitePartition) boitePartition.appendChild(compteurTours);
      if (!pe && compteurTours.parentNode !== hautLecture) hautLecture.appendChild(compteurTours);
      compteurTours.classList.toggle('en-pe', pe);
      compteurTours.style.top = pe ? peBarre.offsetHeight + 'px' : '';
      boitePartition.style.paddingTop = pe && !compteurTours.hidden ? (peBarre.offsetHeight + compteurTours.offsetHeight + 8) + 'px' : '';
    }
    function tourFini() {
      if (!etat.objectif) return false;
      etat.tours++;
      // Parcours « Apprendre » : l'objectif atteint, l'étape est cochée et la
      // suivante démarre d'elle-même.
      if (parcours && parcours.auto && etat.tours >= etat.objectif) { etapeSuivanteParcours(true); return true; }
      majCompteur();
      return false;
    }

    /* « 🎯 Apprendre » : directement les parties du morceau, dans l'ordre du
     * pas à pas (parties, enchaînements, tout lentement), sans texte à lire.
     * On reprend à la première étape pas encore faite. */
    var etapesM = Morceaux.etapes(p, nbMesures), parcours = null;
    function listeParcours() {
      return etapesM.map(function (e, k) { return k; }).filter(function (k) {
        var e = etapesM[k]; return e.partie || e.chaine || (e.action.type === 'section' && e.action.objectif);
      });
    }
    // Avant de commencer : automatique ou manuel, au choix à chaque fois.
    function choisirParcours() {
      // L'apprentissage se fait en plein écran, avec la tablature.
      if (!pleinEcranOuvert()) ouvrirPleinEcran();
      vide(compteurTours); compteurTours.hidden = false;
      compteurTours.appendChild(el('span', 'compteur-texte', '🎯 Apprendre par parties :'));
      var bAuto = el('button', 'btn primaire', '⚡ Automatique');
      bAuto.title = 'L’étape suivante démarre seule après 3 tours';
      bAuto.onclick = function () { lancerParcours(true); };
      var bMan = el('button', 'btn', '✋ Manuel');
      bMan.title = 'La partie tourne en boucle ; tu passes à la suivante quand tu veux';
      bMan.onclick = function () { lancerParcours(false); };
      compteurTours.appendChild(bAuto); compteurTours.appendChild(bMan);
      if (ecoutable) {
        var bMic = el('button', 'btn', '🎤 Au micro, sans tempo');
        bMic.title = 'Rien ne joue : le micro t’écoute note après note, à ton rythme';
        bMic.onclick = function () { lancerParcours(true, true); };
        compteurTours.appendChild(bMic);
      }
      placerCompteur();
      bAuto.focus();
    }
    function lancerParcours(auto, micro) {
      var liste = listeParcours(), faites = Store.etapesFaites(p.id);
      if (!liste.length) return;
      var k = liste.filter(function (x) { return faites.indexOf(x) === -1; })[0];
      if (k == null) k = liste[0];               // tout est fait : on repart du début
      if (micro && suiviE) eteindreMicro();      // l'interrupteur 🎤 Micro laisse la place
      parcours = { liste: liste, auto: !!auto, micro: !!micro };
      bApprendre.textContent = '■ Arrêter d’apprendre'; bApprendre.classList.add('primaire');
      appliquerEtape(etapesM[k].action, k);
    }
    function arreterParcours() {
      if (parcours && parcours.micro) arreterMicroParcours();
      parcours = null;
      marquerSection();
      bApprendre.textContent = '🎯 Apprendre'; bApprendre.classList.remove('primaire');
      etat.objectif = 0; majCompteur();
    }
    function allerEtapeParcours(sens) {
      var i = parcours.liste.indexOf(etat.etapeK), k = parcours.liste[i + sens];
      if (k != null) appliquerEtape(etapesM[k].action, k);
    }
    function etapeSuivanteParcours(reussie) {
      if (!parcours) return;
      var k = etat.etapeK;
      if (reussie && k != null) { Store.marquerEtape(p.id, k, true); if (blocPasAPas) blocPasAPas.rafraichir(); }
      var i = parcours.liste.indexOf(k), suivante = parcours.liste[i + 1];
      if (suivante == null) {
        Tablature.arreter(); effacer();
        if (parcours.micro) arreterMicroParcours();
        parcours.fini = true; etat.objectif = 0;
        marquerSection();
        bApprendre.textContent = '🎯 Apprendre'; bApprendre.classList.remove('primaire');
        majCompteur();
        return;
      }
      appliquerEtape(etapesM[suivante].action, suivante);
    }

    function appliquerEtape(action, k) {
      if (action.type === 'reference') { jouerReference(); return; }
      // Sans les aides débutant, ces blocs ne sont pas sur la page : le pas à
      // pas les fait apparaître à la demande, juste sous lui.
      if (action.type === 'accords') {
        var bloc = h.querySelector('.mains-morceau');
        if (!bloc && p.mains) { bloc = blocMains(p.mains); h.insertBefore(bloc, blocPasAPas.nextSibling); }
        if (bloc) { bloc.open = true; defiler(bloc); }
        return;
      }
      if (action.type === 'guide') {
        if (!guide.boite.isConnected) h.insertBefore(guide.boite, blocPasAPas.nextSibling);
        guide.aller(0);
        defiler(guide.boite);
        return;
      }
      Tablature.arreter(); effacer();
      etat.de = action.de; etat.a = action.a;
      etat.entraineur = !!action.entraineur;
      etat.pct = action.entraineur ? 60 : (action.pct || 100);
      etat.boucle = !!action.boucle;
      etat.muet = !!action.muet;
      if (action.clic) etat.clic = true;
      etat.objectif = action.objectif || 0; etat.tours = 0; etat.etapeK = k == null ? null : k;
      majs.forEach(function (f) { f(); });
      majTempo(); marquerSection(); majCompteur();
      // En plein écran, la première ligne de la partie juste sous les
      // bandeaux du haut (barre + ligne d'apprentissage), pas dessous.
      if (pleinEcranOuvert()) { ligneSuivie = null; amener(ligneDeMesure(action.de)); } else defiler(zone);
      if (parcours && parcours.micro) { demarrerMicroParcours(); return; }
      lancer(true); pupitre.maj();
    }

    /* Apprendre au micro, sans tempo : rien ne joue. La partie en cours est
     * écoutée note après note (ou accord après accord, sur une grille) ; un
     * tour compte quand on l'a jouée jusqu'au bout avec une faute au plus. */
    var micP = null;    // { suivi, verdict, entendu, fautesTour }
    function suiviSection() {
      var t0 = (etat.de - 1) * parMesure, t1 = etat.a * parMesure;
      if (modeAccords) return new Ecoute.SuiviAccords(p.notes.filter(function (n) { return n.temps >= t0 - 1e-6 && n.temps < t1 - 1e-6; }));
      return new Ecoute.Suivi(notesEcoute().filter(function (n) { return n.temps >= t0 - 1e-6 && n.temps < t1 - 1e-6; }));
    }
    function montrerP() {
      var e = micP && micP.suivi.attendue();
      Array.prototype.forEach.call(zone.querySelectorAll('.tab-note, .portee-note'), function (g) {
        g.classList.toggle('en-cours', !!e && parseFloat(g.dataset.temps) === e[0].temps);
      });
      if (e) { if (etat.manche) majManche(e[0].temps); suivreLigne(); }
    }
    function demarrerMicroParcours() {
      var neuf = !micP;
      micP = { suivi: suiviSection(), verdict: null, entendu: micP ? micP.entendu : '…' };
      majCompteur(); montrerP();
      if (!neuf && Ecoute.enMarche()) return;
      Ecoute.demarrer(function (v) {
        if (!micP || !parcours || !parcours.micro) return;
        var att = micP.suivi.attendue();
        if (!att) return;
        var r = micP.suivi.entendu(v, Date.now());
        if (r.resultat === 'juste') micP.verdict = { classe: 'juste', texte: '✓ ' + nomE(v) };
        else if (r.resultat === 'faux') micP.verdict = { classe: 'faux', texte: '✗ ' + nomE(v) + ' → il faut ' + nomE(valeurE(att[0])) };
        else if (r.resultat === 'doute') micP.verdict = { classe: 'doute', texte: '❔ ' + nomE(v) + ' ? regratte' };
        if (micP.suivi.fini()) {
          // Fin de la partie : un tour compte avec une faute au plus.
          var fautes = micP.suivi.bilan().erreurs.length;
          if (fautes <= 1) etat.tours++;
          micP.verdict = fautes <= 1 ? { classe: 'juste', texte: '✓ Partie jouée' + (fautes ? ' (1 faute)' : ' sans faute') + ' : tour compté' }
            : { classe: 'faux', texte: '↺ ' + fautes + ' fautes : ce tour ne compte pas, on recommence' };
          if (parcours.auto && etat.tours >= etat.objectif) { etapeSuivanteParcours(true); return; }
          var v0 = micP.verdict;
          micP.suivi = suiviSection(); micP.verdict = v0;
        }
        majCompteur(); montrerP();
      }, function (m) {
        if (!micP) return;
        var t = modeAccords ? (m.accord || '…') : (m.midi == null ? '…' : Theorie.nomSansOctave(m.midi));
        if (t !== micP.entendu) { micP.entendu = t; var x = compteurTours.querySelector('.p-entendu'); if (x) x.textContent = 'j’entends : ' + t; }
      }, function (msg) {
        micP = null;
        vide(compteurTours); compteurTours.appendChild(el('span', 'compteur-texte', '🎤 ' + msg)); placerCompteur();
      }, function () {
        var e = micP && micP.suivi.attendue();
        return e ? e.map(valeurE) : null;
      }, modeAccords ? { accords: modelesAccords() } : null);
    }
    function arreterMicroParcours() { if (micP) { micP = null; Ecoute.arreter(); effacer(); } }

    // « Écouter » à la main : plus d'objectif de tours en cours.
    bJouer.onclick = function () { if (parcours) arreterParcours(); if (etat.objectif) { etat.objectif = 0; majCompteur(); } lancer(true); pupitre.maj(); };
    bApprendre.onclick = function () { if (parcours && !parcours.fini) bStop.onclick(); else { parcours = null; choisirParcours(); } };
    peApprendre.onclick = function () { bApprendre.onclick(); };
    peJouer.onclick = function () { bJouer.onclick(); };
    peStop.onclick = function () { bStop.onclick(); };
    peMoins.onclick = function () { moins.onclick(); };
    pePlus.onclick = function () { plus.onclick(); };
    bStop.onclick = function () { if (parcours && !parcours.fini) arreterParcours(); Tablature.arreter(); effacer(); if (window.CasqueVR) CasqueVR.fin(); pupitre.maj(); };
    bMetro.onclick = function () { reglerTempo(tempoEffectif()); aller('metronome'); demarrerMetro(); };

    if (window.CasqueVR) CasqueVR.brancher(h, p, { jouer: function () { lancer(true); }, arreter: bStop.onclick });

    // Mode casque : la même lecture, vue en pupitre plein écran.
    var pupitre = construirePupitre(p, {
      etat: etat, parMesure: parMesure, nbMesures: nbMesures,
      tempo: function () { return affiche.textContent; },
      jouer: bJouer.onclick, arreter: bStop.onclick,
      moins: function () { moins.onclick(); }, plus: function () { plus.onclick(); },
      basculer: function (cle) {
        var b = [].filter.call(opts.children, function (x) { return x.dataset.cle === cle; })[0];
        if (b) b.click();
      }
    });
    Array.prototype.forEach.call(opts.children, function (b, i) {
      b.dataset.cle = ['boucle', 'entraineur', 'decompte', 'clic', 'muet', 'manche'][i];
    });
    var bPupitre = el('button', 'btn ' + (casqueActif() ? 'primaire ' : '') + 'large', '🥽 Mode casque (pupitre)');
    bPupitre.onclick = function () { pupitre.ouvrir(); };
    h.insertBefore(bPupitre, h.children[casqueActif() ? 2 : h.children.length]);
    pupitreCourant = pupitre;

    aller('morceau');
    // Morceau d'une liste : plein écran et lecture tout de suite.
    if (enListe) {
      ouvrirPleinEcran();
      setTimeout(function () { if (session && zone.isConnected) { lancer(true); pupitre.maj(); } }, 400);
    }
  }

  function casqueActif() { return document.documentElement.classList.contains('casque'); }
  var pupitreCourant = null;

  /* Pupitre : la vue « casque ».
   *
   * Sur un Quest, une app Android s'affiche comme une fenêtre qui flotte dans
   * la pièce (réalité mixte) : on voit sa vraie guitare ET la fenêtre. Le
   * pupitre remplit cette fenêtre avec ce qui sert en jouant, et rien d'autre :
   * la ligne en cours en très gros, la suivante en dessous (les pages tournent
   * toutes seules), le manche, et une barre de gros boutons visables au rayon
   * ou au pincement. Marche aussi sur tablette ou télé, comme lutrin. */
  function construirePupitre(p, ctl) {
    var page = Tablature.miseEnPage(p);
    var lignes = Tablature.systemes(p, page.mesuresParLigne);
    var idx = -1;
    var hote = $('pupitreVue');
    var tete, partition, manche, barre, bLecture;
    var enLecture = false;

    function ligneDe(t) {
      for (var i = 0; i < lignes.length; i++) if (t >= lignes[i].debut && t < lignes[i].fin) return i;
      return 0;
    }
    function rendreLignes(i) {
      idx = i;
      var html = '';
      [i, i + 1].forEach(function (k, rang) {
        if (!lignes[k]) return;
        html += '<div class="pupitre-ligne' + (rang ? ' suivante' : '') + '">' +
          Tablature.svgSysteme(lignes[k], { parMesure: ctl.parMesure, pxParTemps: Math.round(page.pxParTemps * 1.3), interligne: 18 }) + '</div>';
      });
      partition.innerHTML = html;
    }
    function rendreManche(t) {
      var pts = t == null ? [] : pointsManche(p.notes.filter(function (n) { return n.temps === t; }));
      var maxCase = p.notes.reduce(function (m, n) { return Math.max(m, n.frette); }, 0);
      manche.innerHTML = Manche.svg({ cases: Math.max(5, Math.min(19, maxCase + 1)), points: pts });
    }
    function bouton(txt, fn, cle) {
      var b = el('button', 'btn', txt);
      b.onclick = function () { fn(); maj(); };
      if (cle) b.dataset.cle = cle;
      barre.appendChild(b);
      return b;
    }
    function maj() {
      if (!tete) return;
      var mesure = idx < 0 ? 1 : Math.floor(lignes[idx].debut / ctl.parMesure) + 1;
      tete.querySelector('.pupitre-info').textContent = ctl.tempo() + ' · mesure ' + mesure + ' / ' + ctl.nbMesures;
      bLecture.textContent = enLecture ? '■ Arrêter' : '▶ Jouer';
      bLecture.classList.toggle('primaire', !enLecture);
      Array.prototype.forEach.call(barre.querySelectorAll('[data-cle]'), function (b) {
        b.classList.toggle('actif', !!ctl.etat[b.dataset.cle]);
      });
    }

    function ouvrir() {
      vide(hote);
      tete = el('div', 'pupitre-tete');
      var q = el('button', 'btn', '‹ Quitter');
      q.onclick = function () { aller('morceau'); };
      tete.appendChild(q);
      tete.appendChild(el('b', 'pupitre-titre', p.titre));
      tete.appendChild(el('span', 'pupitre-info'));
      hote.appendChild(tete);
      partition = el('div', 'pupitre-partition');
      hote.appendChild(partition);
      manche = el('div', 'pupitre-manche');
      hote.appendChild(manche);
      barre = el('div', 'pupitre-barre');
      bouton('−10', ctl.moins);
      bLecture = bouton('▶ Jouer', function () {
        if (enLecture) { ctl.arreter(); enLecture = false; } else { ctl.jouer(); enLecture = true; }
      });
      bouton('+10', ctl.plus);
      bouton('🔁 Boucle', function () { ctl.basculer('boucle'); }, 'boucle');
      bouton('📈 Vitesse', function () { ctl.basculer('entraineur'); }, 'entraineur');
      bouton('🔇 Muette', function () { ctl.basculer('muet'); }, 'muet');
      bouton('🥁 Clic', function () { ctl.basculer('clic'); }, 'clic');
      if (window.CasqueVR && CasqueVR.immersifPossible) {
        CasqueVR.immersifPossible(p).then(function (libelle) {
          if (!libelle || !barre) return;
          bouton(libelle, function () { CasqueVR.immersif(p); });
        });
      }
      hote.appendChild(barre);
      rendreLignes(ligneDe((ctl.etat.de - 1) * ctl.parMesure));
      rendreManche(null);
      maj();
      aller('pupitre');
    }

    return {
      ouvrir: ouvrir,
      maj: maj,
      note: function (n) {
        if (!partition || ecranCourant !== 'pupitre') return;
        enLecture = true;
        var i = ligneDe(n.temps);
        if (i !== idx) rendreLignes(i);
        Array.prototype.forEach.call(partition.querySelectorAll('.pupitre-ligne:not(.suivante) .tab-note'), function (g) {
          g.classList.toggle('en-cours', parseFloat(g.dataset.temps) === n.temps);
        });
        rendreManche(n.temps);
        maj();
      },
      fin: function () {
        if (!partition) return;
        enLecture = false;
        Array.prototype.forEach.call(partition.querySelectorAll('.tab-note'), function (g) { g.classList.remove('en-cours'); });
        rendreManche(null);
        maj();
      }
    };
  }

  // --------------------------------------------------------------- éditeur
  /* Éditeur de tablature. On saisit comme sur une grille : une corde, une
   * case, et le curseur avance d'une durée. Tout se fait avec des boutons —
   * pas de clavier nécessaire, donc utilisable à la télécommande et au casque. */
  var ed = null;

  var DUREES = [[4, 'Ronde'], [2, 'Blanche'], [1, 'Noire'], [0.5, 'Croche'], [0.25, 'Double']];

  function ouvrirEditeur(id) {
    var base = id ? Store.tablature(id) : null;
    ed = {
      piece: base ? JSON.parse(JSON.stringify(base)) : {
        id: 'perso-' + Date.now(), titre: 'Ma tablature', sous_titre: 'Écrite par moi',
        niveau: 'perso', tempo: 80, signature: [4, 4], description: '', notes: [], perso: true
      },
      curseur: 0, duree: 1, corde: 1, accord: false
    };
    if (base) ed.curseur = Tablature.duree_totale(ed.piece);
    rendreEditeur();
    aller('editeur');
  }

  function rendreEditeur() {
    var p = ed.piece;
    var parMesure = p.signature[0];
    var h = vide($('editeurTab'));

    var titre = el('input', 'saisie');
    titre.value = p.titre; titre.maxLength = 60; titre.setAttribute('aria-label', 'Titre');
    titre.onchange = function () { p.titre = titre.value.trim() || 'Ma tablature'; };
    h.appendChild(titre);

    var ligne = el('div', 'actions');
    var tm = el('button', 'btn', '−5'), tv = el('b', null, '♩ = ' + p.tempo), tp = el('button', 'btn', '+5');
    tm.onclick = function () { p.tempo = Math.max(30, p.tempo - 5); tv.textContent = '♩ = ' + p.tempo; };
    tp.onclick = function () { p.tempo = Math.min(220, p.tempo + 5); tv.textContent = '♩ = ' + p.tempo; };
    ligne.appendChild(tm); ligne.appendChild(tv); ligne.appendChild(tp);
    [2, 3, 4].forEach(function (n) {
      var b = el('button', 'btn' + (parMesure === n ? ' primaire' : ''), n + '/4');
      b.onclick = function () { p.signature = [n, 4]; rendreEditeur(); };
      ligne.appendChild(b);
    });
    h.appendChild(ligne);

    // Aperçu, avec les notes sous le curseur allumées.
    var apercu = el('div', 'editeur-apercu');
    // Le curseur est une note fantôme sur la corde choisie : visible même sur
    // un temps encore vide, et elle prolonge la ligne d'une mesure si besoin.
    var libre = !p.notes.some(function (n) { return n.temps === ed.curseur && n.corde === ed.corde; });
    var notes = p.notes.slice();
    if (libre) notes.push({ corde: ed.corde, frette: '·', temps: ed.curseur, duree: ed.duree });
    apercu.innerHTML = Tablature.svg({ signature: p.signature, notes: notes }, { mesuresParLigne: 2 });
    Array.prototype.forEach.call(apercu.querySelectorAll('.tab-note'), function (g) {
      if (parseFloat(g.dataset.temps) === ed.curseur) g.classList.add('en-cours');
    });
    h.appendChild(apercu);
    var mesure = Math.floor(ed.curseur / parMesure) + 1;
    var temps = +(ed.curseur % parMesure + 1).toFixed(2);
    h.appendChild(el('p', 'aide', 'Curseur : mesure ' + mesure + ', temps ' + temps + ' · ' + p.notes.length + ' notes'));

    h.appendChild(el('h3', null, 'Corde'));
    var cordes = el('div', 'filtres');
    for (var c = 1; c <= 6; c++) {
      (function (num) {
        var b = el('button', ed.corde === num ? 'actif' : '', num + ' · ' + Theorie.CORDES[num].nom);
        b.onclick = function () { ed.corde = num; rendreEditeur(); };
        cordes.appendChild(b);
      })(c);
    }
    h.appendChild(cordes);

    h.appendChild(el('h3', null, 'Durée'));
    var durees = el('div', 'filtres');
    DUREES.forEach(function (d) {
      var b = el('button', ed.duree === d[0] ? 'actif' : '', d[1]);
      b.onclick = function () { ed.duree = d[0]; rendreEditeur(); };
      durees.appendChild(b);
    });
    var bAccord = el('button', ed.accord ? 'actif' : '', '🎶 Accord (ne pas avancer)');
    bAccord.onclick = function () { ed.accord = !ed.accord; rendreEditeur(); };
    durees.appendChild(bAccord);
    h.appendChild(durees);

    h.appendChild(el('h3', null, 'Case — corde ' + ed.corde));
    var grille = el('div', 'grille-cases');
    for (var f = 0; f <= 15; f++) {
      (function (fr) {
        var b = el('button', 'btn', String(fr));
        b.onclick = function () { poserNote(fr); };
        grille.appendChild(b);
      })(f);
    }
    h.appendChild(grille);

    var nav = el('div', 'actions');
    [['◀ Reculer', function () { ed.curseur = Math.max(0, +(ed.curseur - ed.duree).toFixed(4)); }],
     ['Avancer ▶', function () { ed.curseur = +(ed.curseur + ed.duree).toFixed(4); }],
     ['𝄽 Silence', function () { ed.curseur = +(ed.curseur + ed.duree).toFixed(4); }],
     ['⌫ Effacer ici', function () {
       p.notes = p.notes.filter(function (n) { return n.temps !== ed.curseur; });
     }],
     ['↶ Dernière note', function () {
       var n = p.notes.pop();
       if (n) ed.curseur = n.temps;
     }]].forEach(function (a) {
      var b = el('button', 'btn', a[0]);
      b.onclick = function () { a[1](); rendreEditeur(); };
      nav.appendChild(b);
    });
    h.appendChild(nav);

    var fin2 = el('div', 'actions');
    var bEcouter = el('button', 'btn', '▶ Écouter');
    bEcouter.onclick = function () { Tablature.jouer(p, { tempo: p.tempo, timbre: Store.reglages().timbre }); };
    var bSauver = el('button', 'btn primaire', '💾 Enregistrer');
    bSauver.onclick = function () {
      p.titre = titre.value.trim() || 'Ma tablature';
      p.notes.sort(function (x, y) { return x.temps - y.temps || x.corde - y.corde; });
      Store.sauverTablature(p);
      ouvrirMorceau(p.id);
    };
    fin2.appendChild(bEcouter); fin2.appendChild(bSauver);
    h.appendChild(fin2);

    // Import d'une tab texte trouvée sur le web : collée, analysée, ajoutée.
    var imp = document.createElement('details');
    imp.innerHTML = '<summary>Coller une tablature texte (internet)</summary>' +
      '<p class="aide">Six lignes qui commencent par e|, B|, G|, D|, A|, E|. Les notes et les cases sont reprises ; le rythme n’existe pas dans ce format, chaque note devient une croche — ajuste ensuite à l’oreille.</p>';
    var zoneTexte = el('textarea', 'saisie tab-texte');
    zoneTexte.rows = 8;
    zoneTexte.placeholder = 'e|---0---2---|\nB|-1-------3-|\nG|-----------|\nD|-----------|\nA|-----------|\nE|-----------|';
    var bImp = el('button', 'btn primaire', 'Importer');
    var etatImp = el('p', 'aide');
    bImp.onclick = function () {
      var notes = Tablature.depuisTexte(zoneTexte.value);
      if (!notes.length) { etatImp.textContent = 'Aucune tablature reconnue : il faut les six lignes, du Mi aigu (e) au Mi grave (E).'; return; }
      var decal = Tablature.duree_totale(p);
      notes.forEach(function (n) { n.temps += decal; p.notes.push(n); });
      ed.curseur = Tablature.duree_totale(p);
      rendreEditeur();
    };
    imp.appendChild(zoneTexte); imp.appendChild(bImp); imp.appendChild(etatImp);
    h.appendChild(imp);
  }

  function poserNote(frette) {
    var p = ed.piece;
    p.notes = p.notes.filter(function (n) { return !(n.temps === ed.curseur && n.corde === ed.corde); });
    p.notes.push({ corde: ed.corde, frette: frette, temps: ed.curseur, duree: ed.duree, midi: Theorie.midiDeCase(ed.corde, frette) });
    Audio5.jouerCase(ed.corde, frette, { duree: 1.2, timbre: Store.reglages().timbre });
    if (!ed.accord) ed.curseur = +(ed.curseur + ed.duree).toFixed(4);
    rendreEditeur();
  }

  // ---------------------------------------------------------------- gammes
  var gamme = { tonique: 9, type: 'penta-min' };   // La mineur pentatonique : la première qu'on apprend

  function rendreGammes() {
    var h = vide($('gammesContenu'));
    h.appendChild(el('h2', null, 'Gammes sur le manche'));
    var toniques = el('div', 'filtres');
    Theorie.NOMS_FR.forEach(function (nom, i) {
      var b = el('button', gamme.tonique === i ? 'actif' : '', nom);
      b.onclick = function () { gamme.tonique = i; rendreGammes(); };
      toniques.appendChild(b);
    });
    h.appendChild(toniques);
    var types = el('div', 'filtres');
    Gammes.TYPES.forEach(function (t) {
      var b = el('button', gamme.type === t.id ? 'actif' : '', t.nom);
      b.onclick = function () { gamme.type = t.id; rendreGammes(); };
      types.appendChild(b);
    });
    h.appendChild(types);

    h.appendChild(el('p', null, Theorie.NOMS_FR[gamme.tonique] + ' ' + Gammes.type(gamme.type).nom.toLowerCase() + ' : ' + Gammes.noms(gamme.tonique, gamme.type).join(' · ')));
    var m = el('div', 'manche-boite');
    m.innerHTML = Manche.svg({
      cases: 12,
      points: Gammes.positions(gamme.tonique, gamme.type, 12).map(function (pt) {
        return { corde: pt.corde, frette: pt.frette, classe: pt.tonique ? 'tonique' : 'gamme', texte: pt.nom.replace('♯', '#').slice(0, 3) };
      })
    });
    h.appendChild(m);
    h.appendChild(el('p', 'aide', 'Les pastilles pleines sont la tonique. Travaille la gamme case par case, un doigt par case, en montant puis en descendant — lentement, au métronome.'));

    var b = el('button', 'btn primaire large', '▶ Écouter (2 octaves, montante et descendante)');
    b.onclick = function () {
      Audio5.couperTout();
      var tempo = Audio5.tempoMetronome(Store.reglages().tempo);
      Gammes.aJouer(gamme.tonique, gamme.type, 2).forEach(function (midi, i) {
        Audio5.jouerNote(midi, { retard: i * 60 / tempo / 2, duree: 1.2, timbre: Store.reglages().timbre });
      });
    };
    h.appendChild(b);
  }

  // --------------------------------------------------------------- oreille
  var jeu = { id: null, n: 0, bons: 0, courante: null };

  function rendreOreilleAccueil() {
    var h = vide($('oreilleAccueil'));
    $('oreilleJeu').hidden = true;
    h.hidden = false;
    h.appendChild(el('h2', null, 'Former l’oreille'));
    h.appendChild(el('p', 'aide', 'Dix questions, une minute. L’oreille se travaille comme les doigts : un peu, tous les jours.'));
    Oreille.jeux().forEach(function (j) {
      var b = el('button', 'btn large', j.titre);
      b.onclick = function () { demarrerOreille(j.id); };
      h.appendChild(b);
    });
  }

  function demarrerOreille(idJeu) {
    jeu = { id: idJeu, n: 0, bons: 0, courante: null };
    $('oreilleAccueil').hidden = true;
    $('oreilleJeu').hidden = false;
    questionSuivante();
  }

  function questionSuivante() {
    var h = vide($('oreilleJeu'));
    if (jeu.n >= 10) {
      h.appendChild(el('h2', null, 'Résultat : ' + jeu.bons + ' sur 10'));
      h.appendChild(el('p', 'aide', jeu.bons >= 8 ? 'Objectif atteint. Passe au jeu suivant.' : 'Encore un tour : c’est en se trompant qu’on entend la différence.'));
      var r = el('button', 'btn primaire large', 'Rejouer');
      r.onclick = function () { demarrerOreille(jeu.id); };
      var q = el('button', 'btn large', 'Choisir un autre jeu');
      q.onclick = function () { rendreOreilleAccueil(); };
      h.appendChild(r); h.appendChild(q);
      return;
    }
    var q = Oreille.question(jeu.id);
    jeu.courante = q;
    h.appendChild(el('h2', null, 'Question ' + (jeu.n + 1) + ' sur 10'));
    var rejouer = el('button', 'btn primaire large', '🔊 Écouter');
    rejouer.onclick = function () { q.jouer(); };
    h.appendChild(rejouer);

    var choix = el('div', 'choix-oreille');
    q.choix.forEach(function (c) {
      var b = el('button', 'btn', c.libelle);
      b.onclick = function () {
        var bon = c.id === q.bonne;
        if (bon) jeu.bons++;
        b.classList.add(bon ? 'bon' : 'mauvais');
        Array.prototype.forEach.call(choix.children, function (x) { x.disabled = true; });
        var info = el('p', 'aide', (bon ? '✓ ' : '✗ ') + q.explication);
        h.appendChild(info);
        jeu.n++;
        setTimeout(questionSuivante, 1400);
      };
      choix.appendChild(b);
    });
    h.appendChild(choix);
    h.appendChild(el('div', 'score', 'Score : ' + jeu.bons + ' / ' + jeu.n));
    setTimeout(function () { q.jouer(); }, 250);
  }

  // -------------------------------------------------------------- réglages
  function rendreReglages() {
    var r = Store.reglages();
    $('regVolume').value = Math.round(r.volume * 100);
    $('regTimbre').value = r.timbre;
    $('regInstrument').value = r.instrument || '';
    $('regObjectif').value = String(r.objectifMinutes);
    $('regTv').value = r.modeTv == null ? 'auto' : (r.modeTv ? 'oui' : 'non');
    $('regCasque').value = r.modeCasque == null ? 'auto' : (r.modeCasque ? 'oui' : 'non');
    $('regEcran').value = r.ecranAllume === false ? 'non' : 'oui';
    $('regAides').value = r.aides ? 'oui' : 'non';
    $('regCast').value = r.castAppId || '';
    $('castUrl').textContent = urlRecepteur();
    $('castAide').textContent = Cast.configure()
      ? 'Récepteur configuré. Le bouton 📺 en haut à droite lance la diffusion.'
      : 'Sans identifiant de récepteur, la diffusion Chromecast reste désactivée — mais l’app s’installe aussi directement sur une télé Android, et le mode télévision s’y active tout seul.';
    $('aproposVersion').textContent = 'Version ' + (window.APP_VERSION || '?') +
      ' · ' + Lecons.tous().length + ' leçons · ' + Accords.tous().length + ' accords · ' + Morceaux.tous().length + ' morceaux · ' + Gammes.TYPES.length + ' gammes.';
    if (window.AutoBackup && AutoBackup.mount) AutoBackup.mount($('carteBackup'));
    $('majVersion').textContent = 'v' + (window.APP_VERSION || '?');
  }

  /* « Vérifier les mises à jour » : update-check.js fait le travail (et
   * affiche son bandeau) ; ici seulement le compte rendu. */
  function verifierMaj() {
    var b = $('btnVerifierMaj'), etat = $('majEtat');
    var fini = function () { b.disabled = false; b.textContent = 'Vérifier les mises à jour'; };
    if (typeof window.checkAppUpdate !== 'function') { etat.textContent = '⚠ Module de mise à jour absent'; return; }
    b.disabled = true; b.textContent = '⏳ Vérification…'; etat.textContent = '';
    window.checkAppUpdate(true).then(function (res) {
      fini();
      if (!res) etat.textContent = '⚠ Impossible de vérifier (pas de réseau ?)';
      else if (!res.newer) etat.textContent = '✓ Déjà à jour (v' + window.APP_VERSION + ')';
      else etat.textContent = '🔄 Version v' + res.latest + ' disponible — voir le bandeau en bas';
    }).catch(function () { fini(); etat.textContent = '⚠ Erreur réseau'; });
  }

  /* Lien profond « ?morceau=<id> » (ou « #tab=<json> » pour une tablature
   * perso, qui n'existe que dans le stockage de l'APK) : c'est ainsi que
   * l'APK passe la main au navigateur du casque pour la partition immersive. */
  function ouvrirLienProfond() {
    try {
      var id = new URLSearchParams(location.search).get('morceau');
      var m = /#tab=(.+)$/.exec(location.hash);
      if (m) {
        var piece = JSON.parse(decodeURIComponent(m[1]));
        if (piece && piece.id && Array.isArray(piece.notes)) {
          piece.perso = true;
          if (!Store.tablature(piece.id)) Store.sauverTablature(piece);
          id = piece.id;
        }
      }
      if (id && trouverMorceau(id)) { ouvrirMorceau(id); pupitreCourant.ouvrir(); }
    } catch (e) { /* lien abîmé : on reste sur l'accueil */ }
  }

  function urlRecepteur() {
    // La page récepteur est publiée à côté de la PWA (GitHub Pages).
    var base = location.origin + location.pathname.replace(/[^/]*$/, '');
    return /^https?:/.test(base) && location.protocol !== 'file:'
      ? base + 'recepteur.html'
      : 'https://laurentsar.github.io/guitare/recepteur.html';
  }

  // ------------------------------------------------------------------ cast
  function envoyerCast() { /* les écrans appellent Cast.afficher* directement */ }

  function majBoutonCast(etat) {
    var b = $('btnCast');
    b.hidden = !Cast.configure();
    b.classList.toggle('on', etat === 'connecte');
    b.title = etat === 'connecte' ? 'Diffusion en cours' : 'Diffuser sur la télé';
  }

  // ------------------------------------------------------------ démarrage
  function init() {
    Tv.appliquer();
    if (window.EcranAllume) EcranAllume.appliquer();
    $('chipVersion').textContent = 'v' + (window.APP_VERSION || '1.0');
    var inst = (Store.reglages().instrument || '').trim();
    $('sousTitre').textContent = (inst ? inst + ' · ' : '') + 'guitare classique · débutant';
    var r = Store.reglages();
    Audio5.volume(r.volume);
    $('metroSlider').value = r.tempo;
    $('metroTempo').textContent = r.tempo;
    pointsMetro(4);
    majStats();
    rendreAccueil();
    focusTele('accueil');

    $('raccourciEditeur').onclick = function () { ouvrirEditeur(null); };
    // Au casque : raccourci vers les morceaux, où se trouve la partition
    // flottante (elle n'a de sens qu'avec quelque chose à lire).
    if (window.CasqueVR) CasqueVR.appliquer();
    $('raccourciVR').hidden = !casqueActif();
    $('raccourciVR').onclick = function () { aller('morceaux'); };

    // Métronome
    $('btnMetro').onclick = function () { Audio5.metronomeActif() ? arreterMetro() : demarrerMetro(); };
    $('metroSlider').oninput = function () { $('metroTempo').textContent = this.value; };
    $('metroSlider').onchange = function () { reglerTempo(parseInt(this.value, 10)); };
    $('metroMesure').onchange = function () { pointsMetro(parseInt(this.value, 10)); if (Audio5.metronomeActif()) demarrerMetro(); };
    $('metroSub').onchange = function () { if (Audio5.metronomeActif()) demarrerMetro(); };
    $('metroSon').onchange = function () { if (Audio5.metronomeActif()) demarrerMetro(); };
    var vol = Store.reglages().volumeMetro;
    if (vol) { Audio5.volumeMetronome(vol); $('metroVolume').value = vol; }
    $('metroVolume').oninput = function () { Store.reglage('volumeMetro', Audio5.volumeMetronome(parseFloat(this.value))); };
    Array.prototype.forEach.call(document.querySelectorAll('[data-tempo]'), function (b) {
      b.onclick = function () { reglerTempo(parseInt($('metroSlider').value, 10) + parseInt(b.dataset.tempo, 10)); };
    });
    var taps = [];
    $('btnTap').onclick = function () {
      var t = Date.now();
      taps = taps.filter(function (x) { return t - x < 3000; });
      taps.push(t);
      if (taps.length >= 3) {
        var ecarts = [];
        for (var i = 1; i < taps.length; i++) ecarts.push(taps[i] - taps[i - 1]);
        var moy = ecarts.reduce(function (a, b) { return a + b; }, 0) / ecarts.length;
        reglerTempo(Math.round(60000 / moy));
      }
    };

    // Réglages
    $('btnVerifierMaj').onclick = verifierMaj;
    $('regVolume').oninput = function () { Audio5.volume(this.value / 100); Store.reglage('volume', this.value / 100); };
    $('regTimbre').onchange = function () { Store.reglage('timbre', this.value); };
    $('regInstrument').onchange = function () {
      Store.reglage('instrument', this.value.trim());
      var i = this.value.trim();
      $('sousTitre').textContent = (i ? i + ' · ' : '') + 'guitare classique · débutant';
    };
    $('regObjectif').onchange = function () { Store.reglage('objectifMinutes', parseInt(this.value, 10)); };
    $('regCasque').onchange = function () {
      Store.reglage('modeCasque', this.value === 'auto' ? null : this.value === 'oui');
      if (window.CasqueVR) CasqueVR.appliquer();
      $('raccourciVR').hidden = !casqueActif();
    };
    $('regAides').onchange = function () { Store.reglage('aides', this.value === 'oui'); };
    $('regEcran').onchange = function () {
      Store.reglage('ecranAllume', this.value === 'oui');
      if (window.EcranAllume) EcranAllume.appliquer();
    };
    $('regTv').onchange = function () {
      Store.reglage('modeTv', this.value === 'auto' ? null : this.value === 'oui');
      Tv.appliquer();
    };
    $('regCast').onchange = function () {
      Store.reglage('castAppId', this.value.trim().toUpperCase());
      Cast.chargerSdk();
      majBoutonCast('pret');
      rendreReglages();
    };

    // Cast
    Cast.ecouter(majBoutonCast);
    majBoutonCast('init');
    if (Cast.configure()) Cast.chargerSdk();
    $('btnCast').onclick = function () { Cast.connecter(); };

    ouvrirLienProfond();

    // Le service worker ne sert qu'à la version web (PWA) : dans l'APK, tout
    // est déjà local.
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // Exposé pour les tests d'interface (jsdom) : aucun autre usage.
  window.AppGuitare = { aller: aller, retour: retour, ouvrirLecon: ouvrirLecon, ouvrirAccord: ouvrirAccord, ouvrirMorceau: ouvrirMorceau, demarrerOreille: demarrerOreille, ouvrirEditeur: ouvrirEditeur, pupitre: function () { return pupitreCourant; } };
})();
