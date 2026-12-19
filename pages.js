'use strict';
/* Pages : accueils, grilles, fiches, télé, recherche, compte.
   Chaque onglet garde sa pile de pages, comme une appli iPhone : on revient exactement où on était.
   « g » : un titre (une œuvre) ; « v » : une de ses versions chez le fournisseur (VF, VOST, 4K…). */

const vues = $('#vues');
const NOMS = { vod: 'Films', series: 'Séries', live: 'Télé', chercher: 'Recherche' };

// ---------- Navigation ----------

const ORDRE = ['vod', 'series', 'live', 'chercher'];
const Nav = {
  onglet: '', piles: {}, boites: {}, occupe: false, vise: -1,
  get pile() { return this.piles[this.onglet]; },
  get page() { const p = this.pile; return p && p[p.length - 1]; },
  racine: { vod: () => pageAccueil('vod'), series: () => pageAccueil('series'), live: () => pageTele(), chercher: () => pageRecherche() },

  // Les quatre rubriques sont côte à côte : on passe de l'une à l'autre en glissant, avec l'inertie du téléphone.
  ouvrir(onglet) {
    for (const o of ORDRE) {
      const boite = this.boites[o] = h('div', { class: 'boite' }, bordRetour(o)), p = this.racine[o]();
      this.piles[o] = [p];
      boite.append(p.el);
      vues.append(boite);
    }
    this.onglet = onglet;
    vues.scrollLeft = ORDRE.indexOf(onglet) * vues.clientWidth;
    this.marquer(ORDRE.indexOf(onglet));
    this.page.entrer();
    this.prechauffer();
  },
  // La rubrique regardée d'abord, puis ses voisines : elles sont prêtes avant qu'on y glisse.
  async prechauffer() {
    const i = ORDRE.indexOf(this.onglet), tour = this.tour = {};
    for (const o of [...ORDRE].sort((a, b) => Math.abs(ORDRE.indexOf(a) - i) - Math.abs(ORDRE.indexOf(b) - i))) {
      if (o === 'chercher') { this.piles[o][0].entrer(); continue; }
      await loadMode(o).catch(() => {});
      await pause(60);
      if (this.tour !== tour) return;
      if (o !== this.onglet && this.piles[o].length === 1) this.piles[o][0].entrer();
    }
  },
  marquer(i) { [...$('#onglets').children].forEach((b, k) => b.setAttribute('aria-current', k === i ? 'page' : 'false')); },
  // Le glissement s'est posé sur une rubrique.
  poser() {
    const i = Math.round(vues.scrollLeft / Math.max(1, vues.clientWidth)), o = ORDRE[i];
    this.vise = -1;
    this.marquer(i);
    if (o !== this.onglet) {
      if (document.activeElement) document.activeElement.blur();
      this.onglet = o;
      store.set('onglet', o);
      if (this.page.entrer) this.page.entrer();
    }
    this.figer();
  },
  // Sur une fiche ou une grille, le glissement horizontal est réservé au retour.
  figer() { vues.classList.toggle('fige', this.pile.length > 1); },

  aller(onglet) {
    if (this.occupe) return;
    const i = ORDRE.indexOf(onglet);
    if (onglet === this.onglet && this.vise < 0) { // deuxième appui : retour au début, puis en haut
      const p = this.pile;
      if (p.length > 1) { while (p.length > 2) this.jeter(p.splice(p.length - 2, 1)[0]); this.revenir(); } else if (p[0].deuxieme) p[0].deuxieme(); else p[0].el.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    this.vise = i;
    this.marquer(i);
    vues.classList.remove('fige');
    vues.scrollTo({ left: i * vues.clientWidth, behavior: calme.matches ? 'instant' : 'smooth' });
  },

  async pousser(page, depuis) {
    if (this.occupe) return;
    // Appui pendant le glissement entre deux rubriques : on le termine d'abord, net.
    const i = this.vise >= 0 ? this.vise : Math.round(vues.scrollLeft / Math.max(1, vues.clientWidth)), x = i * vues.clientWidth;
    if (Math.abs(vues.scrollLeft - x) > 1) vues.scrollTo({ left: x, behavior: 'instant' });
    if (ORDRE[i] !== this.onglet) this.poser();
    this.occupe = true;
    if (document.activeElement) document.activeElement.blur();
    const sous = this.page, boite = this.boites[this.onglet];
    this.pile.push(page);
    boite.append(page.el);
    this.figer();
    boite.classList.add('empile');
    const vol = depuis && page.zoom ? page.zoom(depuis) : null;
    if (vol) await vol; else {
      const a = anime(page.el, [{ transform: 'translateX(100%)' }, { transform: 'none' }], { duration: 400, easing: GLISSE });
      anime(sous.el, [{ transform: 'none' }, { transform: 'translateX(-26%)' }], { duration: 400, easing: GLISSE });
      await fini(a);
    }
    sous.el.hidden = true;
    this.occupe = false;
    if (page.posee) page.posee();
  },

  async revenir(deja = 0) {
    if (this.occupe || this.pile.length < 2) return;
    this.occupe = true;
    const page = this.pile.pop(), sous = this.page, boite = this.boites[this.onglet];
    sous.el.hidden = false;
    if (sous.entrer) sous.entrer();
    const reste = Math.max(160, 340 * (1 - deja));
    anime(sous.el, [{ transform: `translateX(${-26 * (1 - deja)}%)` }, { transform: 'none' }], { duration: reste, easing: GLISSE });
    await fini(anime(page.el, [{ transform: `translateX(${deja * 100}%)` }, { transform: 'translateX(100%)' }], { duration: reste, easing: GLISSE, fill: 'forwards' }));
    this.jeter(page);
    boite.classList.toggle('empile', this.pile.length > 1);
    this.figer();
    this.occupe = false;
  },
  jeter(page) { if (page.partir) page.partir(); page.el.remove(); },
  vider() { this.tour = {}; for (const p of Object.values(this.piles)) for (const x of p) this.jeter(x); vues.replaceChildren(); this.piles = {}; this.boites = {}; this.onglet = ''; this.occupe = false; this.vise = -1; },
};
$('#onglets').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) Nav.aller(b.dataset.onglet); });
let poseTimer = 0;
vues.addEventListener('scroll', (e) => {
  if (e.target !== vues || !Nav.onglet) return;
  if (Nav.vise < 0) Nav.marquer(Math.round(vues.scrollLeft / Math.max(1, vues.clientWidth)));
  clearTimeout(poseTimer);
  poseTimer = setTimeout(() => Nav.poser(), 110);
}, { passive: true });
// Téléphone tourné : on reste sur la même rubrique.
new ResizeObserver(() => { if (Nav.onglet) vues.scrollLeft = ORDRE.indexOf(Nav.onglet) * vues.clientWidth; }).observe(vues);

// Bord gauche : on tire la page avec le doigt pour revenir, comme partout sur iPhone.
function bordRetour(onglet) {
  const bord = h('div', { class: 'bord', 'aria-hidden': 'true' });
  let x0 = 0, t0 = 0, dx = 0, page = null, sous = null;
  bord.addEventListener('pointerdown', (e) => {
    const pile = Nav.piles[onglet];
    if (Nav.occupe || Nav.onglet !== onglet || pile.length < 2) return;
    page = pile[pile.length - 1]; sous = pile[pile.length - 2];
    x0 = e.clientX; t0 = e.timeStamp; dx = 0;
    bord.setPointerCapture(e.pointerId);
    sous.el.hidden = false;
  });
  bord.addEventListener('pointermove', (e) => {
    if (!page) return;
    dx = Math.max(0, e.clientX - x0);
    page.el.style.transform = `translateX(${dx}px)`;
    sous.el.style.transform = `translateX(${-26 * (1 - dx / innerWidth)}%)`;
  });
  const fin = (e) => {
    if (!page) return;
    const p = page, s = sous, part = dx / innerWidth, vite = dx / Math.max(1, e.timeStamp - t0);
    page = null;
    p.el.style.transform = s.el.style.transform = '';
    if (e.type !== 'pointercancel' && (part > 0.4 || (vite > 0.45 && dx > 20))) { Nav.revenir(part); return; }
    anime(p.el, [{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 220 }).onfinish = () => { if (Nav.page === p) s.el.hidden = true; };
  };
  bord.addEventListener('pointerup', fin);
  bord.addEventListener('pointercancel', fin);
  return bord;
}

// ---------- Morceaux communs ----------

const retour = () => h('button', { class: 'rond retour', 'aria-label': 'Retour', onclick: () => Nav.revenir() }, svg(ICO.retour));
const boutonCompte = () => h('button', { class: 'rond', 'aria-label': 'Mon compte', onclick: () => Nav.pousser(pageCompte()) }, svg(ICO.compte));
const boutonsHaut = () => h('div', { class: 'duo' }, h('button', { class: 'rond', 'aria-label': 'Téléchargements', onclick: () => Nav.pousser(pageTelechargements()) }, svg(ICO.telecharger)), boutonCompte());
// En-tête posé sur l'image : il prend un fond plein dès que l'image est passée.
function surveillerTete(el, tete, repere) {
  const io = new IntersectionObserver(([x]) => tete.classList.toggle('pleine', !x.isIntersecting), { root: el, rootMargin: '-96px 0px 0px 0px' });
  io.observe(repere);
  return io;
}

const os = (n) => h('div', { class: 'os', 'aria-hidden': 'true' }, ...Array.from({ length: n }, () => h('i')));

function metaTextes(g, info) {
  return [g.year || (info && info.year), info && info.genre, g.mode === 'vod' ? fmtDuration((info && info.duration) || g.v[0].duration) : info && info.seasons ? plural(info.seasons.length, 'saison') : '',
    ((info && info.rating) || ratingOf(g.note)) && `${(info && info.rating) || ratingOf(g.note)}/10`].filter(Boolean);
}

function boutonListe(g, quand) {
  const b = h('button', { class: 'rond liste' }, svg(ICO.plus));
  const peindre = () => { const on = inList(g); b.classList.toggle('on', on); b.setAttribute('aria-label', on ? 'Retirer de ma liste' : 'Ajouter à ma liste'); b.setAttribute('aria-pressed', String(on)); };
  peindre();
  b.addEventListener('click', () => { const on = basculerListe(g); peindre(); toast(on ? 'Ajouté à votre liste.' : 'Retiré de votre liste.'); if (quand) quand(); });
  return b;
}

const carteDe = new WeakMap();
function carte(g, { bande } = {}) {
  const tuile = h('span', { class: 'tuile' }, h('span', { class: 'epele' }, g.name));
  picture(tuile, g.icon, 'w342');
  let sous = [g.year, g.seul].filter(Boolean).join(', ');
  if (bande) {
    let part = 0;
    if (g.mode === 'vod') { const s = started(g); if (s) { sous = `Reste ${fmtAbout(s.p.d - s.p.t)}`; part = s.p.t / s.p.d; } }
    else { const l = lastSeen(g); if (l) { sous = l.label || ''; const p = progress.get('ep:' + l.ep); part = p && p.d ? p.t / p.d : 0; } }
    tuile.append(h('span', { class: 'jauge' }, h('i', { style: `transform:scaleX(${Math.min(1, part)})` })));
  }
  const b = h('button', { class: 'carte', 'aria-label': [g.name, g.year].filter(Boolean).join(', ') }, tuile, h('b', null, g.name), h('small', null, sous || '\u00a0'));
  carteDe.set(b, g);
  return b;
}
// Le doigt se pose : la couleur et la fiche se préparent, elles sont souvent prêtes quand il se lève.
vues.addEventListener('pointerdown', (e) => { const c = e.target.closest('.carte'), g = c && carteDe.get(c); if (g) Teintes.of(g.icon); }, { passive: true });
vues.addEventListener('click', (e) => { const c = e.target.closest('.carte'), g = c && carteDe.get(c); if (g) Nav.pousser(pageFiche(g), c.querySelector('.tuile')); });

// Affiches suivantes chargées d'avance : les six premières avec la rangée, toutes les autres dès que le doigt s'y pose.
const devancer = (els) => { for (const c of els) for (const im of c.querySelectorAll('img[loading="lazy"]')) im.loading = 'eager'; };
function rayon({ titre, ouvrir, items, remplir, bande }) {
  const rangee = h('div', { class: 'rangee' });
  rangee.addEventListener('pointerdown', () => devancer(rangee.children), { once: true, passive: true });
  const el = h('section', { class: 'rayon' }, h('h2', null, ouvrir ? h('button', { onclick: ouvrir }, h('span', null, titre), svg(ICO.chevron)) : h('span', null, titre)), rangee);
  el.remplir = () => { if (el.plein) return; el.plein = true; rangee.replaceChildren(...(remplir ? remplir() : items).map((g) => carte(g, { bande }))); devancer([...rangee.children].slice(0, 6)); };
  return el;
}

// ---------- Feuille qui monte du bas ----------

function feuille(titre, contenu) {
  const voile = h('div', { class: 'voile' });
  const poignee = h('header', { class: 'poignee' }, h('i', { 'aria-hidden': 'true' }), h('h2', null, titre), h('button', { class: 'rond', 'aria-label': 'Fermer' }, svg(ICO.croix)));
  const panneau = h('section', { class: 'feuille', role: 'dialog', 'aria-label': titre }, poignee, contenu);
  // Pendant un film couché (ou téléphone tourné), la feuille se range sur le côté, dans le sens de l'image.
  const couche = !$('#lecteur').hidden && $('#lecteur').classList.contains('couche'), cote = couche || matchMedia('(orientation: landscape)').matches, axe = cote ? 'X' : 'Y';
  $('#feuilles').classList.toggle('couchee', couche);
  const el = h('div', { class: 'couche' + (cote ? ' cote' : '') }, voile, panneau);
  let ferme = false;
  const fermer = async (dy = 0) => {
    if (ferme) return;
    ferme = true;
    if (document.activeElement) document.activeElement.blur();
    anime(voile, [{ opacity: 1 }, { opacity: 0 }], { duration: 240, fill: 'forwards' });
    await fini(anime(panneau, [{ transform: `translate${axe}(${dy}px)` }, { transform: `translate${axe}(100%)` }], { duration: 260, easing: GLISSE, fill: 'forwards' }));
    el.remove();
  };
  voile.addEventListener('click', () => fermer());
  poignee.querySelector('button').addEventListener('click', () => fermer());
  let y0 = 0, t0 = 0, dy = 0, tire = false;
  poignee.addEventListener('pointerdown', (e) => { if (cote || e.target.closest('button')) return; tire = true; y0 = e.clientY; t0 = e.timeStamp; dy = 0; poignee.setPointerCapture(e.pointerId); });
  poignee.addEventListener('pointermove', (e) => { if (!tire) return; dy = Math.max(0, e.clientY - y0); panneau.style.transform = `translateY(${dy}px)`; });
  const fin = (e) => {
    if (!tire) return;
    tire = false;
    panneau.style.transform = '';
    if (dy > 110 || (dy > 20 && dy / Math.max(1, e.timeStamp - t0) > 0.5)) fermer(dy); else anime(panneau, [{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 220 });
  };
  poignee.addEventListener('pointerup', fin);
  poignee.addEventListener('pointercancel', fin);
  $('#feuilles').append(el);
  anime(voile, [{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
  anime(panneau, [{ transform: `translate${axe}(100%)` }, { transform: 'none' }], { duration: 380, easing: GLISSE });
  return fermer;
}

// Choix dans une liste : catégories, versions, pistes.
function choisir(titre, lignes, { filtre } = {}) {
  let fermer = null;
  const liste = h('div', { class: 'choix' });
  for (const l of lignes) {
    if (l.titre) { liste.append(h('h3', null, l.titre)); continue; }
    liste.append(h('button', { 'aria-current': l.actif ? 'true' : null, 'data-n': norm(l.nom), disabled: l.inactif, onclick: () => { fermer(); l.faire(); } }, h('span', null, l.nom, l.aide ? h('small', null, l.aide) : null), l.nombre != null ? h('em', null, fmtNum(l.nombre)) : null));
  }
  const champ = filtre ? h('input', { type: 'search', class: 'champ', placeholder: filtre, 'aria-label': filtre, autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search',
    oninput: (e) => { const q = norm(e.target.value); for (const b of liste.children) b.hidden = b.tagName === 'H3' ? Boolean(q) : !b.dataset.n.includes(q); liste.scrollTop = 0; } }) : null;
  fermer = feuille(titre, h('div', { class: 'feuille-corps' }, champ, liste));
  const actif = liste.querySelector('[aria-current]');
  if (actif) actif.scrollIntoView({ block: 'center' });
  return fermer;
}

const categories = (mode) => choisir('Catégories', [
  { nom: 'Reprendre', faire: () => Nav.pousser(pageGrille(mode, 'resume')) },
  { nom: 'Ma liste', faire: () => Nav.pousser(pageGrille(mode, 'fav')) },
  { nom: 'Téléchargements', faire: () => Nav.pousser(pageTelechargements()) },
  { nom: mode === 'vod' ? 'Tous les films' : 'Toutes les séries', nombre: (S.data[mode] || []).length, faire: () => Nav.pousser(pageGrille(mode, 'all')) },
  { titre: 'Chez votre fournisseur' },
  ...S.cats[mode].map((c) => ({ nom: c.nom, nombre: c.pos.length, faire: () => Nav.pousser(pageGrille(mode, c.id)) })),
], { filtre: 'Filtrer les catégories' });

// ---------- Accueil Films et Séries ----------

function pageAccueil(mode) {
  const el = h('section', { class: 'page accueil', 'aria-label': NOMS[mode] });
  const tete = h('header', { class: 'tete posee' }, h('button', { class: 'puce', onclick: () => { if (S.data[mode]) categories(mode); } }, 'Catégories', svg(ICO.bas)), h('b', null, NOMS[mode]), boutonsHaut());
  const une = h('div', { class: 'une' }, h('div', { class: 'affichette vide' }));
  const points = h('div', { class: 'points', 'aria-hidden': 'true' });
  const rayons = h('div', { class: 'rayons' });
  el.append(tete, une, points, rayons);
  surveillerTete(el, tete, une);
  const page = { el, titre: NOMS[mode], mode };
  let io = null, donnees = null, reprise = null, signature = '';

  const recents = () => ordre(mode, null, 'ajout');
  const remplirUne = () => {
    const bons = [], autres = [];
    for (const g of recents().slice(0, 600)) {
      if (g.adulte || !g.icon) continue;
      if (!g.seul && g.note >= 6) bons.push(g); else if (autres.length < 5) autres.push(g);
      if (bons.length === 6) break;
    }
    const choix = [...bons, ...autres].slice(0, 6);
    une.replaceChildren(...choix.map(affichette));
    devancer(une.children); // les six grandes affiches sont prêtes avant qu'on glisse
    points.replaceChildren(...(choix.length > 1 ? choix.map((_, i) => h('i', { class: i ? null : 'on' })) : []));
    une.scrollLeft = 0;
  };
  une.addEventListener('scroll', () => { const k = Math.round(une.scrollLeft / Math.max(1, une.clientWidth)); [...points.children].forEach((p, i) => p.classList.toggle('on', i === k)); teinterPoints(k); }, { passive: true });
  const teinterPoints = (k) => { const a = une.children[k]; if (a) points.style.setProperty('--teinte', a.style.getPropertyValue('--teinte') || '#1c1c21'); };

  function affichette(g) {
    const art = h('span', { class: 'image' }, h('span', { class: 'epele' }, g.name));
    picture(art, g.icon, 'w780', sized(g.icon, 'w500'));
    const meta = h('p', { class: 'meta' }, metaTextes(g, null).join(' · '));
    const s = h('article', { class: 'affichette', style: `--teinte:${Teintes.known(g.icon) || '#1c1c21'}` },
      h('button', { class: 'ouvrir', 'aria-label': `Voir la fiche de ${g.name}`, onclick: () => Nav.pousser(pageFiche(g)) }, art),
      h('div', { class: 'socle' }, h('h1', { class: g.name.length > 26 ? 'long' : null }, g.name), meta,
        h('div', { class: 'actions' }, h('button', { class: 'cta', onclick: () => jouer(g) }, svg(ICO.lire), (g.mode === 'vod' ? started(g) : lastSeen(g)) ? 'Reprendre' : 'Lire'), boutonListe(g), h('button', { class: 'cta douce', onclick: () => Nav.pousser(pageFiche(g)) }, 'Fiche'))));
    Teintes.of(g.icon).then((c) => { if (c) { s.style.setProperty('--teinte', c); teinterPoints(Math.round(une.scrollLeft / Math.max(1, une.clientWidth))); } });
    Infos.of(g.v[0]).then((i) => { meta.textContent = metaTextes(g, i).join(' · '); }).catch(() => {});
    return s;
  }

  const remplir = () => {
    donnees = S.data[mode];
    remplirUne();
    const neufs = []; for (const g of recents()) { if (!g.adulte) neufs.push(g); if (neufs.length === 24) break; }
    const rows = [];
    if (neufs.length) rows.push(rayon({ titre: mode === 'vod' ? 'Ajoutés récemment' : 'Mises à jour récentes', ouvrir: () => Nav.pousser(pageGrille(mode, 'all')), items: neufs }));
    for (const c of S.cats[mode]) if (!c.adulte && c.pos.length >= 4) rows.push(rayon({ titre: c.nom, ouvrir: () => Nav.pousser(pageGrille(mode, c.id)), remplir: () => Array.from(c.pos.subarray(0, 24), (i) => donnees[i]) }));
    if (!rows.length) rows.push(h('p', { class: 'vide-texte' }, mode === 'vod' ? 'Votre abonnement ne propose aucun film.' : 'Votre abonnement ne propose aucune série.'));
    rayons.replaceChildren(...rows);
    if (io) io.disconnect();
    io = new IntersectionObserver((es) => { for (const x of es) if (x.isIntersecting) { io.unobserve(x.target); x.target.remplir(); } }, { root: el, rootMargin: '700px 0px' });
    for (const r of rows) if (r.remplir) io.observe(r);
    reprise = null; signature = '';
    rayonReprise();
  };
  const rayonReprise = () => {
    if (!donnees) return;
    const items = resumeList(mode).slice(0, 20);
    const sig = items.map((g) => { const s = mode === 'vod' ? started(g) : lastSeen(g); return g.pos + ':' + (s ? (s.p ? Math.round(s.p.t / 30) : s.ep + Math.round(((progress.get('ep:' + s.ep) || { t: 0 }).t) / 30)) : ''); }).join();
    if (sig === signature) return;
    signature = sig;
    if (reprise) { reprise.remove(); reprise = null; }
    if (!items.length) return;
    reprise = rayon({ titre: 'Reprendre', ouvrir: () => Nav.pousser(pageGrille(mode, 'resume')), items, bande: true });
    reprise.remplir();
    rayons.prepend(reprise);
  };
  const attendre = async () => {
    rayons.replaceChildren(h('p', { class: 'attente', role: 'status' }), os(4), os(4));
    const dire = setInterval(() => { const p = rayons.querySelector('.attente'), mo = S.got[mode] / 1e6; if (p) p.textContent = `Premier chargement ${mode === 'vod' ? 'des films' : 'des séries'}${mo >= 1 ? ` : ${fmtNum(Math.round(mo))} Mo reçus` : '…'}`; }, 400);
    try { await loadMode(mode); } catch {
      rayons.replaceChildren(h('div', { class: 'vide-texte' }, h('p', null, 'Le serveur ne répond pas.'), h('button', { class: 'puce', onclick: attendre }, 'Réessayer')));
    } finally { clearInterval(dire); }
  };
  page.entrer = () => { if (!S.data[mode]) attendre(); else if (donnees !== S.data[mode] && (!donnees || el.scrollTop < 40)) remplir(); else rayonReprise(); };
  page.maj = () => { if (!donnees || (Nav.page === page && el.scrollTop < 40) || Nav.page !== page) { if (S.data[mode]) remplir(); } };
  return page;
}
Catalogue.ecouter((mode) => { for (const p of Object.values(Nav.piles)) for (const x of p) if (x.mode === mode && x.maj) x.maj(); });

// Lire directement : reprise si c'est commencé, bon épisode pour une série.
async function jouer(g) {
  const v = pickVersion(g);
  Lecteur.debloquer();
  if (g.mode === 'vod') { const s = started(g); Lecteur.film(g, v, s ? s.p.t : 0); return; }
  Lecteur.preparer(g.name);
  try {
    const info = await Infos.of(v), n = nextEpisode(v, info.episodes);
    if (n) Lecteur.episode(g, v, n.ep, n.startAt); else { Lecteur.fermer(); toast('Aucun épisode disponible pour l’instant.'); }
  } catch { Lecteur.fermer(); toast('Impossible de charger les épisodes.'); }
}

// ---------- Grille ----------

const TRIS = [['ajout', 'Date d’ajout'], ['titre', 'Titre'], ['annee', 'Année'], ['note', 'Note']];

function pageGrille(mode, cat, donnee) {
  const film = mode === 'vod', perso = cat === 'resume' || cat === 'fav';
  const c = S.cats[mode].find((x) => x.id === cat);
  const titre = donnee ? donnee.titre : cat === 'resume' ? 'Reprendre' : cat === 'fav' ? 'Ma liste' : cat === 'all' ? (film ? 'Tous les films' : 'Toutes les séries') : c ? c.nom : '';
  const vide = cat === 'resume' ? (film ? 'Aucun film en cours. Un film arrêté en route vous attendra ici.' : 'Aucune série en cours.') : cat === 'fav' ? `Votre liste est vide. Ajoutez-y ${film ? 'un film' : 'une série'} avec le bouton + de sa fiche.` : 'Cette catégorie est vide.';
  const el = h('section', { class: 'page grille-page', 'aria-label': titre });
  const nombre = h('span'), grand = h('div', { class: 'grand' }, h('h1', null, titre), nombre);
  const tete = h('header', { class: 'tete' }, retour(), h('b', null, titre));
  const grille = h('div', { class: 'grille' }), bout = h('div', { class: 'bout' });
  let tri = store.get('tri', 'ajout'), items = [], vus = 0;
  if (!perso && !donnee) {
    const sel = h('select', { 'aria-label': 'Trier par' }, ...TRIS.map(([k, n]) => h('option', { value: k, selected: k === tri }, n)));
    const nom = h('span', null, TRIS.find(([k]) => k === tri)[1]);
    sel.addEventListener('change', () => { tri = sel.value; store.set('tri', tri); nom.textContent = TRIS.find(([k]) => k === tri)[1]; el.scrollTop = 0; remplir(); });
    tete.append(h('label', { class: 'puce tri' }, nom, svg(ICO.bas), sel));
  }
  el.append(tete, grand, grille, bout);
  surveillerTete(el, tete, grand);
  const suite = () => { if (vus >= items.length) return; grille.append(...items.slice(vus, vus + 48).map((g) => carte(g, { bande: cat === 'resume' }))); vus += 48; };
  const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.unobserve(bout); suite(); if (vus < items.length) io.observe(bout); } }, { root: el, rootMargin: '1200px 0px' });
  const liste = () => (donnee ? donnee.items : cat === 'resume' ? resumeList(mode) : cat === 'fav' ? favList(mode) : ordre(mode, cat === 'all' ? null : S.cats[mode].find((x) => x.id === cat) || { pos: new Uint32Array() }, tri));
  const remplir = () => {
    items = liste(); vus = 0;
    nombre.textContent = items.length ? plural(items.length, film ? 'film' : 'série') : '';
    grille.replaceChildren();
    if (!items.length) grille.append(h('p', { class: 'vide-texte' }, vide));
    suite();
    io.unobserve(bout);
    if (vus < items.length) io.observe(bout);
  };
  remplir();
  return { el, titre, mode, partir: () => io.disconnect(), entrer: () => { if (!perso) return; const n = liste(); if (n.length !== items.length || n.some((g, i) => g !== items[i])) remplir(); }, maj: () => { if (el.scrollTop < 40 && !donnee) remplir(); } };
}

// ---------- Fiche d'un film ou d'une série ----------

function pageFiche(g) {
  const serie = g.mode === 'series';
  let v = pickVersion(g), info = Infos.peek(v), io = null, parti = false;
  const el = h('section', { class: 'page fiche', 'aria-label': g.name, style: `--teinte:${Teintes.known(g.icon) || '#1c1c21'}` });
  const art = h('div', { class: 'image' }, h('span', { class: 'epele' }, g.name));
  const haut = h('div', { class: 'haut' }, art);
  // L'affiche de la grille, déjà en mémoire, sert tout de suite ; la version fine la remplace sans qu'on le voie.
  const im = picture(art, g.icon && sized(g.icon, 'w342'), 'w342', g.icon);
  if (im) { im.loading = 'eager'; im.decoding = 'sync'; const fine = sized(g.icon, 'w780'); if (fine !== im.src) setTimeout(() => { const t = new Image(); t.src = fine; t.decode().then(() => { if (im.isConnected) im.src = fine; }).catch(() => {}); }, 420); }
  Teintes.of(g.icon).then((c) => { if (c) el.style.setProperty('--teinte', c); });
  const meta = h('p', { class: 'meta' }), resume = h('p', { class: 'resume' }), credits = h('p', { class: 'credits' }), actions = h('div', { class: 'actions hautes' }), versions = h('div', { class: 'versions' });
  const episodes = h('div', { class: 'episodes' }), suite = h('div', { class: 'suite' });
  const corps = h('div', { class: 'corps' }, h('h1', { class: g.name.length > 26 ? 'long' : null }, g.name), meta, actions, versions, resume, credits, episodes, suite);
  const tete = h('header', { class: 'tete posee' }, retour(), h('b', null, g.name));
  el.append(tete, haut, corps);
  surveillerTete(el, tete, haut);
  resume.addEventListener('click', () => resume.classList.toggle('ouvert'));

  const ecrire = () => {
    meta.textContent = metaTextes(g, info).join(' · ');
    resume.textContent = (info && info.plot) || plain(v.plot) || (info ? 'Pas de résumé pour ce titre.' : '');
    resume.classList.toggle('attend', !resume.textContent);
    const t = [info && info.by && `De ${info.by}`, info && info.cast && `avec ${info.cast}`].filter(Boolean).join(', ');
    credits.textContent = t ? t[0].toUpperCase() + t.slice(1) : '';
  };
  const boutons = () => {
    const b = [];
    if (!serie) {
      const p = progress.get(v.key), enRoute = resumable(p);
      b.push(h('button', { class: 'cta', onclick: () => { Lecteur.debloquer(); Lecteur.film(g, v, enRoute ? p.t : 0); } }, svg(ICO.lire), enRoute ? `Reprendre à ${fmtTime(p.t)}` : 'Lire'));
      actions.replaceChildren(h('div', { class: 'ligne' }, ...b, boutonListe(g), boutonDl(() => dlFilm(g, v))), enRoute ? h('button', { class: 'cta douce large', onclick: () => { Lecteur.debloquer(); Lecteur.film(g, v, 0); } }, 'Reprendre depuis le début') : '');
    } else {
      const n = info && nextEpisode(v, info.episodes || []);
      b.push(h('button', { class: 'cta', disabled: !n, onclick: () => { Lecteur.debloquer(); Lecteur.episode(g, v, n.ep, n.startAt); } }, svg(ICO.lire), !n ? 'Lire' : `${n.resume ? 'Reprendre' : 'Lire'} S${n.ep.season} É${n.ep.num}`));
      actions.replaceChildren(h('div', { class: 'ligne' }, ...b, boutonListe(g)));
    }
  };
  const changer = (x) => { v = x; info = Infos.peek(v); choix(); ecrire(); boutons(); if (info) { if (serie) lesEpisodes(); } else charger(); };
  const choix = () => {
    if (g.v.length < 2) return;
    if (g.v.length <= 3) versions.replaceChildren(h('div', { class: 'segments', role: 'group', 'aria-label': 'Version' }, ...g.v.map((x) => h('button', { 'aria-pressed': String(x === v), onclick: () => { if (x !== v) changer(x); } }, x.version || 'Standard'))));
    else versions.replaceChildren(h('button', { class: 'cta douce large', onclick: () => choisir('Version', g.v.map((x) => ({ nom: x.version || 'Standard', actif: x === v, faire: () => changer(x) }))) }, `Version : ${v.version || 'Standard'}`, svg(ICO.bas)));
  };

  // ----- Épisodes -----
  let saison = null;
  const lesEpisodes = () => {
    if (io) io.disconnect();
    if (!info.episodes.length) { episodes.replaceChildren(h('p', { class: 'vide-texte' }, 'Aucun épisode disponible pour l’instant.')); return; }
    const n = nextEpisode(v, info.episodes);
    if (saison == null || !info.seasons.includes(saison)) saison = n ? n.ep.season : info.seasons[0];
    const liste = h('div', { class: 'ep-liste' }), bout = h('div', { class: 'bout' });
    const eps = info.episodes.filter((e) => e.season === saison);
    let vus = 0;
    const plus = () => { liste.append(...eps.slice(vus, vus + 12).map(ligneEpisode)); vus += 12; };
    plus();
    io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.unobserve(bout); plus(); if (vus < eps.length) io.observe(bout); } }, { root: el, rootMargin: '900px 0px' });
    if (vus < eps.length) io.observe(bout);
    const nom = (s) => (s ? `Saison ${s}` : 'Bonus');
    episodes.replaceChildren(h('header', null, info.seasons.length > 1 ? h('button', { class: 'puce', onclick: () => choisir('Saison', info.seasons.map((s) => ({ nom: nom(s), nombre: info.episodes.filter((e) => e.season === s).length, actif: s === saison, faire: () => { saison = s; lesEpisodes(); } }))) }, nom(saison), svg(ICO.bas)) : h('h2', null, nom(saison)), h('span', null, plural(eps.length, 'épisode'))), liste, bout);
  };
  const ligneEpisode = (e) => {
    const p = progress.get('ep:' + e.id), part = p && p.d ? Math.min(1, p.t / p.d) : 0, titre = epTitle(g, e);
    const image = h('span', { class: 'vue' }, h('span', { class: 'epele' }, e.num || ''));
    picture(image, e.still, 'w300');
    if (part > 0.01) image.append(h('span', { class: 'jauge' }, h('i', { style: `transform:scaleX(${part})` })));
    const etat = [fmtDuration(e.duration || (p && p.d) || 0), part > 0.95 ? 'vu' : ''].filter(Boolean).join(' · ');
    return h('div', { class: 'ep' }, h('button', { class: 'ep-b', 'aria-label': `Lire l’épisode ${e.num}, ${titre}`, onclick: () => { Lecteur.debloquer(); Lecteur.episode(g, v, e, resumable(p) ? p.t : 0); } }, image,
      h('span', { class: 'ep-texte' }, h('b', null, e.num && !titre.startsWith('Épisode') ? `${e.num}. ${titre}` : titre), etat ? h('small', null, etat) : null)), boutonDl(() => dlEpisode(g, v, e)), e.plot ? h('span', { class: 'ep-resume' }, e.plot) : null);
  };

  const charger = async () => {
    const x = v;
    if (serie) episodes.replaceChildren(os(3));
    let i = null;
    try { i = await Infos.of(x); } catch {}
    if (parti || v !== x) return;
    info = i;
    if (!i) { resume.classList.remove('attend'); if (serie) episodes.replaceChildren(h('div', { class: 'vide-texte' }, h('p', null, 'Impossible de charger les épisodes.'), h('button', { class: 'puce', onclick: charger }, 'Réessayer'))); return; }
    if (art.classList.contains('nue') && i.posters.length) { art.classList.remove('nue'); picture(art, i.posters[0], 'w780', i.posters[1]); Teintes.of(i.posters[0]).then((c) => { if (c) el.style.setProperty('--teinte', c); }); }
    ecrire(); boutons();
    if (serie) lesEpisodes();
  };
  const voisins = () => {
    const all = S.data[g.mode];
    if (!all || all[g.pos] !== g) return;
    const c = g.cats.map((id) => S.cats[g.mode].find((x) => x.id === id)).filter((x) => x && x.pos.length > 5 && Boolean(x.adulte) === Boolean(g.adulte)).sort((a, b) => a.pos.length - b.pos.length)[0];
    if (!c) return;
    const k = c.pos.indexOf(g.pos), a = Math.max(0, Math.min(c.pos.length - 21, k - 6));
    const r = rayon({ titre: `Aussi dans ${c.nom}`, ouvrir: () => Nav.pousser(pageGrille(g.mode, c.id)), items: Array.from(c.pos.subarray(a, a + 21), (i) => all[i]).filter((x) => x !== g) });
    r.remplir();
    suite.replaceChildren(r);
  };

  choix(); ecrire(); boutons();
  return {
    el, titre: g.name,
    // L'affiche touchée s'agrandit jusqu'en haut de l'écran.
    zoom(tuile) {
      const a = tuile.getBoundingClientRect(), b = art.getBoundingClientRect();
      if (!a.width || !b.width || calme.matches) return null;
      const k = a.width / b.width;
      el.style.background = 'transparent';
      tuile.style.visibility = 'hidden';
      haut.classList.add('vole');
      const fond = h('div', { class: 'fond' });
      el.prepend(fond);
      anime(fond, [{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
      const vol = anime(art, [{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${k})`, borderRadius: `${8 / k}px` }, { transform: 'none', borderRadius: '0px' }], { duration: 460, easing: GLISSE });
      anime(corps, [{ transform: 'translateY(60%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 460, easing: GLISSE });
      anime(tete, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 140, fill: 'backwards' });
      return fini(vol).then(() => { el.style.background = ''; tuile.style.visibility = ''; haut.classList.remove('vole'); fond.remove(); });
    },
    posee() { if (info) { if (serie) lesEpisodes(); } else charger(); voisins(); },
    entrer() { boutons(); if (serie && info) lesEpisodes(); },
    partir() { parti = true; if (io) io.disconnect(); },
  };
}

// ---------- Télé ----------

const Recentes = {
  cle: () => 'recentes:' + acct(),
  liste() { return store.get(this.cle(), []).map((id) => S.byId.live.get(id)).filter(Boolean); },
  noter(c) { store.set(this.cle(), [c.id, ...store.get(this.cle(), []).filter((x) => x !== c.id)].slice(0, 12)); },
};

function logo(c) {
  const net = c.name.replace(/\b(HD|FHD|UHD|4K|SD|HEVC|H265|RAW|50FPS)\b/gi, '').replace(/[^\p{L}\p{N}+ ]/gu, '').trim(), mots = net.split(/\s+/);
  const box = h('span', { class: 'logo' }, h('span', { class: 'epele' }, net.length < 5 ? net : mots.length > 1 ? mots.map((m) => (/^\d+$/.test(m) ? m : m[0])).join('').slice(0, 4) : net.slice(0, 3)));
  picture(box, c.icon, 'w154');
  return box;
}

function pageTele() {
  const el = h('section', { class: 'page tele', 'aria-label': 'Télé' });
  const grand = h('div', { class: 'grand' }, h('h1', null, 'Télé')), tete = h('header', { class: 'tete' }, h('b', null, 'Télé'), boutonsHaut());
  const corps = h('div');
  el.append(tete, grand, corps);
  surveillerTete(el, tete, grand);
  const tuiles = (titre, l) => (l.length ? h('section', { class: 'rayon chaines' }, h('h2', null, h('span', null, titre)), h('div', { class: 'rangee' }, ...l.map((c) => h('button', { class: 'chaine-t', onclick: () => { Lecteur.debloquer(); Lecteur.chaine(c, l); } }, logo(c), h('b', null, c.name))))) : null);
  const remplir = () => {
    const favoris = [...favs.live].map((id) => S.byId.live.get(id)).filter(Boolean);
    corps.replaceChildren(...[tuiles('Favoris', favoris), tuiles('Regardées récemment', Recentes.liste())].filter(Boolean),
      h('h2', { class: 'intertitre' }, 'Catégories'),
      h('div', { class: 'choix plat' }, h('button', { onclick: () => Nav.pousser(pageChaines('all')) }, h('span', null, 'Toutes les chaînes'), h('em', null, fmtNum((S.data.live || []).filter((c) => !c.rubrique).length))),
        ...S.cats.live.map((c) => h('button', { onclick: () => Nav.pousser(pageChaines(c.id)) }, h('span', null, c.nom), h('em', null, fmtNum(c.pos.length))))));
  };
  const attendre = async () => {
    corps.replaceChildren(os(6));
    try { await loadMode('live'); } catch { corps.replaceChildren(h('div', { class: 'vide-texte' }, h('p', null, 'Le serveur ne répond pas.'), h('button', { class: 'puce', onclick: attendre }, 'Réessayer'))); }
  };
  return { el, titre: 'Télé', mode: 'live', entrer: () => { if (S.data.live) remplir(); else attendre(); }, maj: remplir };
}

// Programme en cours sous chaque chaîne visible : deux demandes à la fois, seulement quand le défilement se pose.
const Programmes = {
  file: [], encours: 0,
  demander(ligne, c) {
    const garde = epgCache.get(c.id);
    if (garde) { this.ecrire(ligne, garde.rows); if (Date.now() - garde.at < 300000) return; }
    this.file.push([ligne, c]);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.suite(), 260);
  },
  suite() {
    while (this.encours < 2 && this.file.length) {
      const [ligne, c] = this.file.shift();
      if (!ligne.visible || !ligne.isConnected) continue;
      this.encours++;
      shortEpg(c.id).then((rows) => this.ecrire(ligne, rows)).finally(() => { this.encours--; this.suite(); });
    }
  },
  ecrire(ligne, rows) {
    const e = enCours(rows), p = ligne.querySelector('small');
    if (!p) return;
    p.textContent = e ? e.title : '';
    const t = Date.now() / 1000;
    let j = ligne.querySelector('.jauge');
    if (e) { if (!j) { j = h('span', { class: 'jauge' }, h('i')); p.after(j); } j.firstChild.style.transform = `scaleX(${(t - e.start) / (e.stop - e.start)})`; } else if (j) j.remove();
  },
};

// Liste de chaînes, partagée entre les pages de la télé et le lecteur.
function listeChaines(racine, items, { courante, jouer: lire } = {}) {
  const el = h('div', { class: 'liste-ch' }), bout = h('div', { class: 'bout' }), boite = h('div', null, el, bout);
  let vus = 0;
  const vue = new IntersectionObserver((es) => { for (const x of es) { x.target.visible = x.isIntersecting; if (x.isIntersecting) Programmes.demander(x.target, x.target.chaine); } }, { root: racine });
  const ligne = (c) => {
    if (c.rubrique) return h('h3', null, c.name);
    const etoile = h('button', { class: 'etoile' + (favs.live.has(c.id) ? ' on' : ''), 'aria-label': 'Favori', 'aria-pressed': String(favs.live.has(c.id)) }, svg(ICO.etoile));
    etoile.addEventListener('click', (e) => {
      e.stopPropagation();
      const on = !favs.live.has(c.id);
      if (on) favs.live.add(c.id); else favs.live.delete(c.id);
      saveFavs();
      etoile.classList.toggle('on', on); etoile.setAttribute('aria-pressed', String(on));
      if (on) anime(etoile.firstChild, [{ transform: 'scale(.6)' }, { transform: 'scale(1.25)', offset: 0.5 }, { transform: 'none' }], { duration: 300 });
    });
    const r = h('div', { class: 'chaine' + (courante && courante() === c ? ' on' : '') }, h('button', { class: 'chaine-b', onclick: () => lire(c) }, logo(c), h('span', { class: 'chaine-x' }, h('b', null, c.name), h('small'))), etoile);
    r.chaine = c;
    vue.observe(r);
    return r;
  };
  const plus = () => { el.append(...items.slice(vus, vus + 40).map(ligne)); vus += 40; };
  const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.unobserve(bout); plus(); if (vus < items.length) io.observe(bout); } }, { root: racine, rootMargin: '900px 0px' });
  plus();
  if (vus < items.length) io.observe(bout);
  return { el: boite, marquer() { for (const r of el.children) if (r.chaine) r.classList.toggle('on', courante() === r.chaine); }, finir() { io.disconnect(); vue.disconnect(); } };
}

function pageChaines(cat) {
  const c = S.cats.live.find((x) => x.id === cat), titre = c ? c.nom : 'Toutes les chaînes';
  const items = c ? Array.from(c.pos, (p) => S.data.live[p]) : S.data.live;
  const el = h('section', { class: 'page', 'aria-label': titre });
  const grand = h('div', { class: 'grand' }, h('h1', null, titre), h('span', null, plural(items.filter((x) => !x.rubrique).length, 'chaîne')));
  const tete = h('header', { class: 'tete' }, retour(), h('b', null, titre));
  const l = listeChaines(el, items, { jouer: (x) => { Lecteur.debloquer(); Lecteur.chaine(x, items); } });
  el.append(tete, grand, l.el);
  surveillerTete(el, tete, grand);
  return { el, titre, mode: 'live', partir: () => l.finir() };
}

// ---------- Recherche ----------

function pageRecherche() {
  const el = h('section', { class: 'page recherche', 'aria-label': 'Recherche' });
  const champ = h('input', { type: 'search', class: 'champ', placeholder: 'Films, séries, chaînes', 'aria-label': 'Rechercher', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search', autocomplete: 'off' });
  const effacer = h('button', { type: 'button', class: 'effacer', 'aria-label': 'Effacer', hidden: true }, svg(ICO.croix));
  const trouve = h('div', { class: 'trouve' });
  const form = h('form', { class: 'barre-recherche', role: 'search', onsubmit: (e) => { e.preventDefault(); champ.blur(); noter(); } }, h('div', { class: 'champ-boite' }, champ, effacer));
  el.append(form, trouve);
  let timer = 0, q = '', tour = 0;
  const cle = () => 'cherches:' + acct();
  const noter = () => { if (q.length > 1) store.set(cle(), [q, ...store.get(cle(), []).filter((x) => norm(x) !== norm(q))].slice(0, 8)); };
  const accueil = () => {
    const l = store.get(cle(), []);
    trouve.replaceChildren(l.length ? h('h2', { class: 'intertitre' }, 'Dernières recherches') : h('p', { class: 'vide-texte' }, 'Un mot du titre suffit, sans les accents.'),
      h('div', { class: 'choix plat' }, ...l.map((x) => h('button', { onclick: () => { champ.value = x; lancer(); } }, h('span', null, x)))));
  };
  const lancer = async () => {
    q = champ.value.trim();
    effacer.hidden = !champ.value;
    const t = ++tour;
    if (!q) { accueil(); return; }
    const rows = [];
    let attend = false;
    for (const [mode, un, des] of [['vod', 'film', 'films'], ['series', 'série', 'séries'], ['live', 'chaîne', 'chaînes']]) {
      const hits = chercher(mode, q);
      if (!hits) { attend = true; loadMode(mode).then(() => { if (t === tour) lancer(); }).catch(() => {}); continue; }
      if (!hits.length) continue;
      const titre = plural(hits.length, un, des);
      if (mode === 'live') {
        const l = listeChaines(el, hits.slice(0, 60), { jouer: (x) => { noter(); Lecteur.debloquer(); Lecteur.chaine(x, hits); } });
        rows.push(h('section', { class: 'rayon' }, h('h2', null, h('span', null, titre)), l.el));
      } else {
        const r = rayon({ titre, items: hits.slice(0, 30), ouvrir: hits.length > 3 ? () => { noter(); Nav.pousser(pageGrille(mode, '', { titre: `« ${q} »`, items: hits })); } : null });
        r.remplir();
        rows.push(r);
      }
    }
    trouve.replaceChildren(...(rows.length ? rows : [h('p', { class: 'vide-texte' }, attend ? 'Recherche…' : 'Aucun résultat. Essayez avec un seul mot du titre.')]));
    el.scrollTop = 0;
  };
  champ.addEventListener('input', () => { clearTimeout(timer); effacer.hidden = !champ.value; timer = setTimeout(lancer, 180); });
  effacer.addEventListener('click', () => { champ.value = ''; lancer(); champ.focus(); });
  trouve.addEventListener('click', (e) => { if (e.target.closest('.carte')) noter(); }, true);
  return { el, titre: 'Recherche', entrer: () => { if (!q) accueil(); }, deuxieme: () => { el.scrollTop = 0; champ.focus(); } };
}

// ---------- Compte ----------

function pageCompte() {
  const el = h('section', { class: 'page compte', 'aria-label': 'Mon compte' });
  const grand = h('div', { class: 'grand' }, h('h1', null, 'Mon compte')), tete = h('header', { class: 'tete' }, retour(), h('b', null, 'Mon compte'));
  const fiche = h('dl'), essai = h('div', { class: 'essai' });
  const peindre = () => {
    const ui = S.account || {}, exp = Number(ui.exp_date);
    const rows = [['Identifiant', S.profile.user], ['Statut', !S.account ? 'Serveur injoignable' : ui.status === 'Active' ? 'Actif' : (ui.status || 'Inconnu')],
      ['Expire le', exp ? new Date(exp * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : S.account ? 'Jamais' : '…'],
      ['Écrans utilisés', S.account ? `${ui.active_cons ?? 0} sur ${ui.max_connections ?? '?'}` : '…'], ['Serveur', S.profile.server.replace(/^https?:\/\//, '')],
      ['Catalogue', S.at.vod ? `mis à jour ${new Date(S.at.vod).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : 'pas encore chargé'], ['Version', VERSION]];
    fiche.replaceChildren(...rows.flatMap(([k, x]) => [h('dt', null, k), h('dd', null, x)]));
  };
  const maj = h('button', { class: 'cta douce large', onclick: async () => {
    maj.disabled = true; maj.textContent = 'Mise à jour…';
    const r = await Promise.allSettled(['vod', 'series', 'live'].map(rafraichir));
    maj.disabled = false; maj.textContent = 'Mettre à jour le catalogue';
    toast(r.every((x) => x.status === 'fulfilled') ? 'Catalogue à jour.' : 'Le serveur n’a pas tout renvoyé.');
    peindre();
  } }, 'Mettre à jour le catalogue');
  const tester = h('button', { class: 'cta douce large', onclick: async () => { tester.disabled = true; essai.replaceChildren(); await diagnostic((t, ok) => essai.append(h('p', { class: ok ? 'bon' : 'mauvais' }, t))); tester.disabled = false; } }, 'Tester la connexion');
  const partage = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Passer du Mac à l’iPhone' }), etatMac = h('small', { role: 'status' });
  const nomMac = h('input', { type: 'text', class: 'champ', placeholder: 'Nom du Mac', 'aria-label': 'Nom du Mac', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done', value: store.get('relais-mac', '').replace(/(\.local)?:8799$/, '') });
  const reglageMac = h('form', { class: 'nom-mac', onsubmit: (e) => { e.preventDefault(); nomMac.blur(); } }, nomMac, etatMac);
  const direMac = () => { reglageMac.hidden = !partage.checked; etatMac.textContent = { ok: 'Mac trouvé.', cherche: 'Recherche du Mac…', absent: 'Mac introuvable. IPTeVe doit être ouvert sur le Mac, et les deux sur le même Wi‑Fi.' }[Relais.lien] || 'Le nom à écrire est affiché dans IPTeVe sur le Mac, dans Mon abonnement.'; };
  partage.checked = store.get('relais', false);
  partage.addEventListener('change', () => { store.set('relais', partage.checked); Relais.couper(); Relais.ecouter(); if (!partage.checked) Relais.changer(false); direMac(); });
  nomMac.addEventListener('change', () => Relais.regler(nomMac.value));
  document.addEventListener('relais', direMac);
  direMac();
  const plusieurs = S.account && Number(S.account.max_connections) > 1; // chaque appareil a alors sa connexion
  el.append(tete, grand, fiche, plusieurs ? '' : h('div', { class: 'partage' }, h('label', null, h('span', null, 'Passer du Mac à l’iPhone', h('small', null, 'Lancer une lecture sur l’un arrête l’autre, et les téléchargements se mettent en pause. Les deux se parlent par votre Wi‑Fi, sans passer par internet.')), partage), reglageMac),
    h('div', { class: 'pile-boutons' }, maj, tester, essai,
    h('button', { class: 'cta douce large', onclick: deconnecter }, 'Se déconnecter')),
  h('p', { class: 'note' }, 'Identifiants, favoris et reprises sont gardés dans cet iPhone, nulle part ailleurs.'));
  surveillerTete(el, tete, grand);
  peindre();
  slots().then(peindre);
  return { el, titre: 'Mon compte', partir: () => document.removeEventListener('relais', direMac) };
}
