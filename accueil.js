'use strict';
/* Accueil : reprendre, la télé en ce moment, les nouveautés. Et « Ma liste », avec ce qui est gardé dans l'iPhone. */

// Tenue dès que le haut de l'accueil est dessiné : l'ouverture l'attend.
const Pret = {}; Pret.attente = new Promise((k) => { Pret.dire = k; });

const encours = () => [...(S.data.vod ? resumeList('vod') : []), ...(S.data.series ? resumeList('series') : [])].map((g) => [(g.mode === 'vod' ? started(g).p : lastSeen(g)).at || 0, g]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);

function pageUne() {
  const el = h('section', { class: 'page accueil', 'aria-label': 'Accueil' });
  const tete = h('header', { class: 'tete titree' }, h('span', { class: 'marque' }, h('img', { src: 'logo.svg', alt: '' }), 'IPTeVe'), boutonsHaut());
  const place = h('div'), rayons = h('div', { class: 'rayons' }), rang = {};
  // Chaque rayon a sa place dès le départ : rien ne saute quand une liste arrive.
  for (const k of ['reprendre', 'tele', 'films', 'series', 'liste']) rayons.append(rang[k] = h('div'));
  rang.films.append(os(4));
  el.append(tete, place, rayons);
  el.addEventListener('scroll', () => Affiches.defile(el.scrollTop), { passive: true });
  const page = { el, titre: 'Accueil', une: null };
  const { tuile, vider } = tuilesTele(el);
  let films = null, series = null, persoCle = '', teleA = 0, uneCle = '', demande = false;

  const poser = (k, r) => { rang[k].replaceChildren(...(r ? [r] : [])); if (r && r.remplir) r.remplir(); };
  // Ce qu'on a commencé d'abord, puis films et séries récents mêlés.
  const laUne = () => {
    const f = aLaUne('vod', 14), s = S.data.series ? aLaUne('series', 6) : [], suite = [];
    f.forEach((g, i) => { suite.push(g); if (i % 2 && s[i >> 1]) suite.push(s[i >> 1]); });
    const e = encours()[0], l = e ? [e, ...suite.filter((g) => g !== e)] : suite, cle = f.slice(0, 4).map((g) => g.v[0].key + g.icon).join();
    if (page.une && cle === uneCle) return;
    uneCle = cle;
    const u = page.une = new Une(Pont, 4), t = S.data.vod;
    place.replaceChildren(u.el);
    u.choisir(l, () => S.data.vod === t && page.une === u).then(Pret.dire, Pret.dire);
  };
  // Ce qui dépend de vous : refait seulement quand ça a changé.
  const perso = () => {
    if (!S.data.vod) return;
    const suivre = encours().slice(0, 20), liste = [...favList('vod'), ...(S.data.series ? favList('series') : [])].slice(0, 24);
    const cle = suivre.map((g) => { const s = g.mode === 'vod' ? started(g) : lastSeen(g); return g.v[0].key + Math.round((s.p ? s.p.t : (progress.get('ep:' + s.ep) || { t: 0 }).t) / 60) + (s.ep || ''); }).join() + '|' + liste.map((g) => g.v[0].key).join();
    if (cle === persoCle) return;
    persoCle = cle;
    poser('reprendre', suivre.length ? rayon({ titre: 'Reprendre', items: suivre, bande: true }) : null);
    poser('liste', liste.length ? rayon({ titre: 'Ma liste', items: liste, ouvrir: () => Nav.pousser(pageListe()) }) : null);
  };
  const tele = () => {
    if (!S.data.live || Date.now() - teleA < 60000) return;
    teleA = Date.now();
    vider();
    const l = new Set([...[...favs.live].map((id) => S.byId.live.get(id)).filter(Boolean), ...Recentes.liste()].slice(0, 12)), miennes = l.size;
    for (const c of S.data.live) { if (l.size >= 12) break; if (!c.rubrique) l.add(c); }
    if (!l.size) return;
    const tout = [...l];
    rang.tele.replaceChildren(h('section', { class: 'rayon chaines' }, h('h2', null, h('button', { onclick: () => Nav.aller('live') }, h('span', null, miennes ? 'Vos chaînes en ce moment' : 'En ce moment à la télé'), svg(ICO.chevron))), h('div', { class: 'rangee' }, ...tout.map((c) => tuile(c, tout)))));
  };
  const nouveautes = (mode, titre) => { const l = recents(mode, 24); poser(mode === 'vod' ? 'films' : 'series', l.length ? rayon({ titre, items: l, ouvrir: () => Nav.pousser(pageGrille(mode, 'all')) }) : null); };
  const remplir = () => {
    if (S.data.vod && films !== S.data.vod) { films = S.data.vod; nouveautes('vod', 'Films ajoutés récemment'); laUne(); }
    if (S.data.series && series !== S.data.series) { series = S.data.series; nouveautes('series', 'Séries mises à jour'); }
    perso(); tele();
  };
  const charger = async () => {
    if (demande) return;
    demande = true;
    await loadMode('vod').catch(() => {
      rang.films.replaceChildren(h('div', { class: 'vide-texte' }, h('p', null, 'Le serveur ne répond pas.'), h('button', { class: 'puce', onclick: () => { rang.films.replaceChildren(os(4)); demande = false; charger(); } }, 'Réessayer')));
      Pret.dire();
    });
    remplir();
  };
  page.entrer = () => { if (page.une) page.une.rafraichir(); remplir(); charger(); };
  Catalogue.ecouter(() => { if (el.isConnected && !el.hidden) remplir(); });
  return page;
}

// ---------- Ma liste ----------

function pageListe(ici = 'liste') {
  const el = h('section', { class: 'page liste-page', 'aria-label': 'Ma liste' });
  const tete = h('header', { class: 'tete' }, retour(), h('b', null, 'Ma liste')), grand = h('div', { class: 'grand' }, h('h1', null, 'Ma liste'));
  const grille = h('div', { class: 'grille' }), vivante = grilleVivante(el, grille, (g) => carte(g)), dl = listeTelechargements();
  const boutons = [['liste', 'Gardés'], ['dl', 'Téléchargés']].map(([k, n]) => h('button', { 'aria-pressed': String(k === ici), onclick: () => { ici = k; montrer(); } }, n));
  let items = null;
  const lire = () => [...(S.data.vod ? favList('vod') : []), ...(S.data.series ? favList('series') : [])];
  const montrer = () => {
    boutons.forEach((b, i) => b.setAttribute('aria-pressed', String((i ? 'dl' : 'liste') === ici)));
    grille.hidden = ici !== 'liste'; dl.el.hidden = ici === 'liste';
    if (ici === 'liste') { const n = lire(); if (!items || n.length !== items.length || n.some((g, i) => g !== items[i])) { items = n; vivante.remplir(n, 'Votre liste est vide. Le bouton + d’un film ou d’une série l’ajoute ici.'); } } else dl.peindre();
  };
  el.append(tete, grand, h('div', { class: 'segments', role: 'group', 'aria-label': 'Afficher' }, ...boutons), grille, dl.el);
  surveillerTete(el, tete, grand);
  montrer();
  requestAnimationFrame(() => { items = null; montrer(); }); // la grille se mesure une fois dans la page
  return { el, titre: 'Ma liste', entrer: montrer, partir: () => vivante.finir() };
}
