'use strict';
/* Pages : accueils, grilles, fiches, télé, recherche, compte.
   Chaque onglet garde sa pile de pages, comme une appli iPhone : on revient exactement où on était.
   « g » : un titre (une œuvre) ; « v » : une de ses versions chez le fournisseur (VF, VOST, 4K…). */

const vues = $('#vues');
const NOMS = { accueil: 'Accueil', vod: 'Films', series: 'Séries', live: 'Télé', chercher: 'Recherche' };

// ---------- Navigation ----------

const ORDRE = ['accueil', 'live', 'vod', 'series', 'chercher'];
const Nav = {
  onglet: '', piles: {}, boites: {}, occupe: '', suivant: null, marque: -1, // occupe : 'ouvre' ou 'ferme' pendant une animation
  get pile() { return this.piles[this.onglet] || []; },
  get page() { const p = this.pile; return p[p.length - 1]; },
  racine: { accueil: () => pageUne(), vod: () => pageAccueil('vod'), series: () => pageAccueil('series'), live: () => pageTele(), chercher: () => pageRecherche() },

  // Les rubriques sont côte à côte : on passe de l'une à l'autre en glissant, avec l'inertie du téléphone.
  ouvrir(onglet) {
    for (const o of ORDRE) {
      const boite = this.boites[o] = h('div', { class: 'boite' }, bordRetour(o)), p = this.racine[o]();
      this.piles[o] = [p];
      boite.append(p.el);
      vues.append(h('div', { class: 'case' }, boite));
    }
    this.onglet = onglet;
    vues.scrollLeft = ORDRE.indexOf(onglet) * vues.clientWidth;
    this.marquer(ORDRE.indexOf(onglet));
    glisserGalet(ORDRE.indexOf(onglet));
    this.page.entrer();
    this.prechauffer();
  },
  // La rubrique regardée d'abord, puis ses voisines : elles sont prêtes avant qu'on y glisse.
  async prechauffer() {
    const i = ORDRE.indexOf(this.onglet), tour = this.tour = {};
    for (const o of [...ORDRE].sort((a, b) => Math.abs(ORDRE.indexOf(a) - i) - Math.abs(ORDRE.indexOf(b) - i))) {
      if (o === 'chercher' || o === 'accueil') { if (o !== this.onglet) this.piles[o][0].entrer(); continue; }
      await loadMode(o).catch(() => {});
      await pause(60);
      if (this.tour !== tour) return;
      if (o !== this.onglet && this.piles[o].length === 1) this.piles[o][0].entrer();
    }
  },
  marquer(i) { if (i === this.marque) return; this.marque = i; $('#onglets').querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-current', k === i ? 'page' : 'false')); },
  // Le glissement s'est posé sur une rubrique.
  poser() {
    const i = Math.round(vues.scrollLeft / Math.max(1, vues.clientWidth)), o = ORDRE[i];
    this.marquer(i);
    if (o !== this.onglet) {
      if (document.activeElement) document.activeElement.blur();
      this.onglet = o;
      if (this.page.entrer) this.page.entrer();
    }
    this.figer();
  },
  // Sur une fiche ou une grille, le glissement horizontal est réservé au retour.
  figer() { vues.classList.toggle('fige', this.pile.length > 1); },

  // Un appui fait pendant une animation n'est pas perdu : il est joué juste après. Un double appui, lui, ne compte qu'une fois.
  libre() { this.occupe = ''; const f = this.suivant; this.suivant = null; if (f) f(); },

  aller(onglet) {
    if (this.occupe) { this.suivant = () => this.aller(onglet); return; }
    const i = ORDRE.indexOf(onglet), x0 = vues.scrollLeft / Math.max(1, vues.clientWidth);
    if (onglet === this.onglet && Math.abs(x0 - i) < 0.02) { // deuxième appui : retour au début, puis en haut
      const p = this.pile;
      if (p.length > 1) { while (p.length > 2) this.jeter(p.splice(p.length - 2, 1)[0]); this.revenir(); } else if (p[0].deuxieme) p[0].deuxieme(); else p[0].el.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    // D'un appui, des capsules de couleur balaient l'écran et la rubrique change dessous ; du doigt, elle glisse. La pastille du menu fait le chemin tout de suite.
    this.occupe = 'passe';
    this.marquer(i);
    glisserGalet(i, x0);
    Passage.jouer($('#app'), couleursDe(onglet), () => { vues.classList.remove('fige'); vues.scrollTo({ left: i * vues.clientWidth, behavior: 'instant' }); this.poser(); }).finally(() => this.libre());
  },

  async pousser(page, depuis) {
    if (this.occupe) { if (this.occupe !== 'ouvre') this.suivant = () => this.pousser(page, depuis); return; }
    // Appui pendant le glissement entre deux rubriques : on le termine d'abord, net.
    const i = Math.round(vues.scrollLeft / Math.max(1, vues.clientWidth)), x = i * vues.clientWidth;
    if (Math.abs(vues.scrollLeft - x) > 1) vues.scrollTo({ left: x, behavior: 'instant' });
    if (ORDRE[i] !== this.onglet) this.poser();
    this.occupe = 'ouvre';
    if (document.activeElement) document.activeElement.blur();
    const sous = this.page, boite = this.boites[this.onglet];
    this.pile.push(page);
    page.ombre = h('div', { class: 'ombre' });
    boite.append(page.ombre, page.el);
    this.figer();
    boite.classList.add('empile');
    const vol = depuis && page.zoom ? page.zoom(depuis) : null;
    if (vol) { anime(page.ombre, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 }); await vol; } else {
      const a = anime(page.el, [{ transform: 'translateX(100%)' }, { transform: 'none' }], { duration: 420, easing: GLISSE });
      anime(page.ombre, [{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: GLISSE });
      anime(sous.el, [{ transform: 'none' }, { transform: 'translateX(-26%)' }], { duration: 420, easing: GLISSE });
      await fini(a);
    }
    this.ranger();
    if (page.posee) page.posee();
    this.libre();
  },
  // La page juste dessous reste prête : la redessiner au retour coûterait une demi-seconde. Les autres sont retirées de l'écran.
  ranger() { const p = this.pile, n = p.length; p.forEach((x, i) => { x.el.hidden = i < n - 2; x.el.toggleAttribute('aria-hidden', false); if (i < n - 1) x.el.setAttribute('aria-hidden', 'true'); }); },

  async revenir(deja = 0) {
    if (this.occupe === 'ouvre') this.suivant = () => this.revenir();
    if (this.occupe || this.pile.length < 2) return;
    this.occupe = 'ferme';
    const page = this.pile.pop(), sous = this.page, boite = this.boites[this.onglet];
    sous.el.hidden = false;
    if (sous.entrer) sous.entrer();
    const reste = Math.max(160, 360 * (1 - deja));
    anime(sous.el, [{ transform: `translateX(${-26 * (1 - deja)}%)` }, { transform: 'none' }], { duration: reste, easing: GLISSE });
    anime(page.ombre, [{ opacity: 1 - deja }, { opacity: 0 }], { duration: reste, easing: GLISSE, fill: 'forwards' });
    await fini(anime(page.el, [{ transform: `translateX(${deja * 100}%)` }, { transform: 'translateX(100%)' }], { duration: reste, easing: GLISSE, fill: 'forwards' }));
    this.jeter(page);
    this.ranger();
    boite.classList.toggle('empile', this.pile.length > 1);
    this.figer();
    this.libre();
  },
  jeter(page) { if (page.partir) page.partir(); if (page.ombre) page.ombre.remove(); page.el.remove(); },
  vider() { this.tour = {}; for (const p of Object.values(this.piles)) for (const x of p) this.jeter(x); vues.replaceChildren(); this.piles = {}; this.boites = {}; this.onglet = ''; this.occupe = ''; this.suivant = null; this.marque = -1; },
};
// La pastille blanche du menu suit le doigt pendant qu'on glisse d'une rubrique à l'autre.
const galet = $('#onglets .galet');
function glisserGalet(i, depuis) {
  galet.style.transform = `translateX(${i * 100}%)`;
  if (depuis == null || Math.abs(depuis - i) < 0.02) return;
  const loin = Math.min(1.16, 1 + Math.abs(i - depuis) * 0.07);
  anime(galet, [{ transform: `translateX(${depuis * 100}%)` }, { transform: `translateX(${(depuis + (i - depuis) * 0.62) * 100}%) scale(${loin}, ${2 - loin})`, offset: 0.36 }, { transform: `translateX(${i * 100}%)` }], { duration: 440, easing: 'ease-out' });
}
$('#onglets').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) Nav.aller(b.dataset.onglet); });
let poseTimer = 0;
vues.addEventListener('scroll', (e) => {
  if (e.target !== vues || !Nav.onglet || Nav.occupe === 'passe') return;
  const x = vues.scrollLeft / Math.max(1, vues.clientWidth);
  Nav.marquer(Math.round(x));
  glisserGalet(borne(x, 0, ORDRE.length - 1));
  clearTimeout(poseTimer);
  poseTimer = setTimeout(() => Nav.poser(), 110);
}, { passive: true });
// Téléphone tourné : on reste sur la même rubrique.
new ResizeObserver(() => { if (Nav.onglet) { vues.scrollLeft = ORDRE.indexOf(Nav.onglet) * vues.clientWidth; glisserGalet(ORDRE.indexOf(Nav.onglet)); } }).observe(vues);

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
    page.ombre.style.opacity = String(1 - dx / innerWidth);
  });
  const fin = (e) => {
    if (!page) return;
    const p = page, s = sous, part = dx / innerWidth, vite = dx / Math.max(1, e.timeStamp - t0);
    page = null;
    p.el.style.transform = s.el.style.transform = p.ombre.style.opacity = '';
    if (e.type !== 'pointercancel' && (part > 0.4 || (vite > 0.45 && dx > 20))) { Nav.revenir(part); return; }
    anime(p.el, [{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 220 });
    anime(s.el, [{ transform: `translateX(${-26 * (1 - part)}%)` }, { transform: 'none' }], { duration: 220 });
  };
  bord.addEventListener('pointerup', fin);
  bord.addEventListener('pointercancel', fin);
  return bord;
}

// ---------- Morceaux communs ----------

const retour = () => h('button', { class: 'rond retour', 'aria-label': 'Retour', onclick: () => Nav.revenir() }, svg(ICO.retour));
const boutonCompte = () => h('button', { class: 'rond', 'aria-label': 'Mon compte', onclick: () => Nav.pousser(pageCompte()) }, svg(ICO.compte));
const boutonsHaut = () => h('div', { class: 'duo' }, h('button', { class: 'rond', 'aria-label': 'Ma liste et téléchargements', onclick: () => Nav.pousser(pageListe()) }, svg(ICO.liste)), boutonCompte());
// En-tête posé sur l'image : il prend un fond plein dès que l'image est passée.
const toise = h('i', { style: 'position:absolute;visibility:hidden;width:0;height:var(--tete)', 'aria-hidden': 'true' });
document.body.append(toise);
function surveillerTete(el, tete, repere) {
  const io = new IntersectionObserver(([x]) => tete.classList.toggle('pleine', !x.isIntersecting), { root: el, rootMargin: `-${Math.max(40, Math.round(toise.offsetHeight || 60) - 14)}px 0px 0px 0px` });
  io.observe(repere);
  return io;
}

const os = (n) => h('div', { class: 'os', 'aria-hidden': 'true' }, ...Array.from({ length: n }, () => h('i')));

function metaTextes(g, info) {
  return [g.year || (info && info.year), info && info.genre, g.mode === 'vod' ? fmtDuration((info && info.duration) || g.v[0].duration) : info && info.seasons ? plural(info.seasons.length, 'saison') : '',
    ((info && info.rating) || ratingOf(g.note)) && `${(info && info.rating) || ratingOf(g.note)} sur 10`].filter(Boolean);
}

function boutonListe(g, quand) {
  const b = h('button', { class: 'rond liste' }, svg(ICO.plus));
  const peindre = () => { const on = inList(g); b.classList.toggle('on', on); b.setAttribute('aria-label', on ? 'Retirer de ma liste' : 'Ajouter à ma liste'); b.setAttribute('aria-pressed', String(on)); };
  peindre();
  b.addEventListener('click', () => { const on = basculerListe(g); peindre(); toast(on ? 'Ajouté à votre liste.' : 'Retiré de votre liste.'); if (quand) quand(); });
  b.peindre = peindre;
  return b;
}

const carteDe = new WeakMap(), abandons = new WeakMap();
const abandonner = (cartes) => { for (const c of cartes) { const f = abandons.get(c); if (f) f(); } };
function carte(g, { bande } = {}) {
  // Le moins d'éléments possible : iOS repasse chaque calque en revue à chaque cran de défilement.
  const tuile = h('span', { class: bande ? 'tuile entame' : 'tuile', 'data-nom': g.name });
  // Pas d'affiche, ou une adresse morte : une couleur et le nom, puis l'affiche de la fiche si elle existe.
  tuile.addEventListener('nue', () => SansAffiche.habiller(tuile, g.name, g.v[0].key, () => Infos.of(pickVersion(g)).then((i) => i.posters.find((u) => u !== g.icon)), (u) => {
    g.icon = u; tuile.classList.remove('nue'); tuile.querySelector('.epele').remove(); affiche(tuile, u, 'w342');
  }), { once: true });
  const abandon = affiche(tuile, g.icon, 'w342');
  let sous = [g.year, g.seul].filter(Boolean).join(', ');
  if (bande) {
    let part = 0;
    if (g.mode === 'vod') { const s = started(g); if (s) { sous = `Reste ${fmtAbout(s.p.d - s.p.t)}`; part = s.p.t / s.p.d; } }
    else { const l = lastSeen(g); if (l) { sous = l.label || ''; const p = progress.get('ep:' + l.ep); part = p && p.d ? p.t / p.d : 0; } }
    tuile.append(h('span', { class: 'jauge' }, h('i', { style: `transform:scaleX(${Math.min(1, part)})` })));
  }
  const b = h('button', { class: 'carte', 'aria-label': [g.name, g.year].filter(Boolean).join(', ') }, tuile, h('span', { class: 'legende' }, h('b', null, g.name), h('br'), sous || '\u00a0'));
  carteDe.set(b, g); abandons.set(b, abandon);
  return b;
}
// Le doigt se pose : la couleur et la fiche se préparent, elles sont souvent prêtes quand il se lève.
vues.addEventListener('pointerdown', (e) => { const c = e.target.closest('.carte'), g = c && carteDe.get(c); if (g) Teintes.of(g.icon); }, { passive: true });
// Le catalogue a pu être mis à jour depuis que l'affiche est à l'écran : on ouvre la fiche du titre le plus récent.
const frais = (g) => (S.byId[g.mode] && S.byId[g.mode].get(g.v[0].id)) || g;
vues.addEventListener('click', (e) => { const c = e.target.closest('.carte'), g = c && carteDe.get(c); if (g) Nav.pousser(pageFiche(frais(g)), c.querySelector('.tuile')); });
// Met les éléments voulus dans la boîte sans toucher à ceux qui y sont déjà.
function accorder(boite, voulus) {
  const garde = new Set(voulus);
  for (const x of [...boite.children]) if (!garde.has(x)) x.remove();
  voulus.forEach((x, i) => { if (boite.children[i] !== x) boite.insertBefore(x, boite.children[i] || null); });
}

const devancer = (els) => { for (const c of els) for (const im of c.querySelectorAll('img[loading="lazy"]')) im.loading = 'eager'; };
// Un rayon ne crée que les affiches visibles et leurs voisines ; la suite arrive pendant qu'on le fait glisser, dans une place déjà réservée.
// Sorti de l'écran, il est vidé : des centaines d'affiches gardées vivantes feraient saccader le téléphone.
const PAS = 128; // largeur d'une affiche et de son écart
function rayon({ titre, ouvrir, items, remplir, bande }) {
  const rangee = h('div', { class: 'rangee' });
  const el = h('section', { class: 'rayon' }, h('h2', null, ouvrir ? h('button', { onclick: ouvrir }, h('span', null, titre), svg(ICO.chevron)) : h('span', null, titre)), rangee);
  let tout = null, vus = 0, x = 0, touche = false;
  const jusqua = (n) => {
    n = Math.min(tout.length, n);
    if (n <= vus) return;
    const lot = tout.slice(vus, n).map((g) => carte(g, { bande }));
    rangee.append(...lot);
    vus = n;
    const reste = tout.length - vus;
    rangee.classList.toggle('suite-a-venir', reste > 0);
    rangee.style.setProperty('--reste', `${reste * PAS - 10}px`);
  };
  const voulu = () => Math.ceil((x + innerWidth) / PAS) + (touche ? 6 : 1); // chaque affiche de trop coûte son décodage
  rangee.addEventListener('pointerdown', () => { if (!touche && el.plein) { touche = true; jusqua(voulu()); } }, { passive: true });
  rangee.addEventListener('scroll', () => { if (el.plein) { x = rangee.scrollLeft; jusqua(voulu()); } }, { passive: true });
  el.remplir = () => { if (el.plein) return; el.plein = true; tout = tout || (remplir ? remplir() : items); jusqua(voulu()); if (x) rangee.scrollLeft = x; };
  el.completer = () => { if (el.plein) jusqua(voulu()); };
  el.vider = () => { if (!el.plein) return; el.plein = false; touche = false; vus = 0; abandonner(rangee.children); rangee.replaceChildren(); rangee.classList.remove('suite-a-venir'); };
  return el;
}

// Téléphone tourné : l'écran plus large montre davantage d'affiches.
addEventListener('resize', () => { for (const r of document.querySelectorAll('.rayon')) if (r.completer) r.completer(); });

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
    await fini(anime(panneau, [{ transform: `translate${axe}(${dy}px)` }, { transform: `translate${axe}(calc(100% + 24px))` }], { duration: 260, easing: GLISSE, fill: 'forwards' }));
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
  anime(panneau, [{ transform: `translate${axe}(calc(100% + 24px))` }, { transform: 'none' }], { duration: 380, easing: GLISSE });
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
  { nom: 'Téléchargés', faire: () => Nav.pousser(pageListe('dl')) },
  { nom: mode === 'vod' ? 'Tous les films' : 'Toutes les séries', nombre: (S.data[mode] || []).length, faire: () => Nav.pousser(pageGrille(mode, 'all')) },
  { titre: 'Chez votre fournisseur' },
  ...S.cats[mode].map((c) => ({ nom: c.nom, nombre: c.pos.length, faire: () => Nav.pousser(pageGrille(mode, c.id)) })),
], { filtre: 'Filtrer les catégories' });

// Lecture commencée : où on en est et à quelle heure ce sera fini. Pour une série, l'épisode en cours.
const finiA = (sec) => clock(Date.now() / 1000 + sec);
function resteTexte(g) {
  if (g.mode === 'vod') { const s = started(g); return s ? `Reste ${fmtAbout(s.p.d - s.p.t)}, fini à ${finiA(s.p.d - s.p.t)}` : ''; }
  const l = lastSeen(g);
  return l ? `Vous en étiez à ${String(l.label || 'un épisode').replace(/E(?=\d)/, 'É')}` : '';
}

// ---------- À la une ----------

const Pont = {
  icone: () => svg(ICO.lire),
  image(box, g) { const im = picture(box, g.icon, 'w780', sized(g.icon, 'w500')); if (im) im.loading = 'eager'; },
  couleur: (g) => Teintes.of(g.icon),
  retenir: (g, c) => { if (g.icon) Teintes.map.set(g.icon, c); },
  info: (g) => Infos.of(pickVersion(g)),
  ligne: (g, info) => metaTextes(g, info).join(', '),
  libelle: (g) => { const r = resteTexte(g); return [r ? 'Reprendre' : 'Lire', r]; },
  lire: (g) => jouer(frais(g)),
  fiche: (g, el) => Nav.pousser(pageFiche(frais(g)), el),
  liste: (g) => boutonListe(g),
};
// Les cinq capsules qui balaient l'écran prennent les couleurs de la page où l'on va.
function couleursDe(onglet) {
  const p = (Nav.piles[onglet] || [])[0], c = p && p.une ? p.une.couleurs() : [], sup = onglet === 'live' ? ['#1f55d6', '#e0352f', '#ee6a22', '#7a9c3c', '#b0479c'] : ['#e8441f', '#1c8aa8', '#f2b80c', '#3f7d5c', '#b0479c'];
  return [...c, ...sup].slice(0, 5);
}

// ---------- Accueil Films et Séries ----------

const recents = (mode, n) => { const out = []; for (const g of ordre(mode, null, 'ajout')) { if (!g.adulte && g.icon) out.push(g); if (out.length === n) break; } return out; }; // sans affiche, un titre attend dans la liste complète
// Films ou séries récents, bien notés, en français si possible.
function aLaUne(mode, n) {
  const bons = [], autres = [];
  for (const g of ordre(mode, null, 'ajout').slice(0, 600)) {
    if (g.adulte || !g.icon) continue;
    if (!g.seul && g.note >= 6) bons.push(g); else if (autres.length < n) autres.push(g);
    if (bons.length === n) break;
  }
  return [...bons, ...autres].slice(0, n);
}

function pageAccueil(mode) {
  const el = h('section', { class: 'page accueil', 'aria-label': NOMS[mode] });
  const tete = h('header', { class: 'tete titree' }, h('h1', null, NOMS[mode]), h('div', { class: 'duo' }, h('button', { class: 'puce', onclick: () => { if (S.data[mode]) categories(mode); } }, 'Catégories', svg(ICO.bas)), h('button', { class: 'rond', 'aria-label': 'Ma liste et téléchargements', onclick: () => Nav.pousser(pageListe()) }, svg(ICO.liste))));
  const place = h('div'), rayons = h('div', { class: 'rayons' });
  el.append(tete, place, rayons);
  el.addEventListener('scroll', () => Affiches.defile(el.scrollTop), { passive: true });
  const page = { el, titre: NOMS[mode], mode, une: null };
  let io = null, donnees = null, reprise = null, signature = '', rangs = [], uneCle = '';

  const remplirUne = () => {
    const l = aLaUne(mode, 14), cle = l.slice(0, 6).map((g) => g.v[0].key + g.icon).join();
    if (page.une && cle === uneCle) return; // mêmes films à la une : rien ne bouge
    uneCle = cle;
    const u = page.une = new Une(Pont, 4), t = S.data[mode];
    place.replaceChildren(u.el);
    u.choisir(l, () => S.data[mode] === t && page.une === u);
  };

  const remplir = () => {
    const premiere = !donnees, neufs = recents(mode, 24);
    donnees = S.data[mode];
    remplirUne();
    const voulus = [];
    if (neufs.length) voulus.push(['all', mode === 'vod' ? 'Ajoutés récemment' : 'Mises à jour récentes', neufs]);
    for (const c of S.cats[mode]) if (!c.adulte && c.pos.length >= 4) voulus.push([c.id, c.nom, Array.from(c.pos.subarray(0, 24), (i) => donnees[i])]);
    // Mise à jour du catalogue : un rayon qui n'a pas changé garde ses affiches, rien ne clignote.
    const avant = new Map(rangs.map((r) => [r.cle, r]));
    rangs = voulus.map(([cat, titre, items]) => {
      const cle = [cat, titre, ...items.map((g) => g.v[0].id + g.icon)].join('|'), deja = avant.get(cle);
      if (deja) return deja;
      const r = rayon({ titre, ouvrir: () => Nav.pousser(pageGrille(mode, cat)), items });
      r.cle = cle;
      return r;
    });
    if (!rangs.length) rayons.replaceChildren(h('p', { class: 'vide-texte' }, mode === 'vod' ? 'Votre abonnement ne propose aucun film.' : 'Votre abonnement ne propose aucune série.'));
    else accorder(rayons, reprise ? [reprise, ...rangs] : rangs);
    if (io) io.disconnect();
    // Page cachée sous une autre : on ne touche à rien, elle doit réapparaître telle quelle.
    io = new IntersectionObserver((es) => { if (el.hidden) return; for (const x of es) if (x.isIntersecting) x.target.remplir(); else x.target.vider(); }, { root: el, rootMargin: '800px 0px' });
    for (const r of rangs) io.observe(r);
    rayonReprise();
    if (premiere) monte([...rayons.children].slice(0, 3), { delay: 140, step: 80, y: 18, duration: 520 });
  };
  const rayonReprise = () => {
    if (!donnees) return;
    const items = resumeList(mode).slice(0, 20);
    const sig = 'r' + items.map((g) => { const s = mode === 'vod' ? started(g) : lastSeen(g); return g.v[0].id + ':' + (s ? (s.p ? Math.round(s.p.t / 30) : s.ep + Math.round(((progress.get('ep:' + s.ep) || { t: 0 }).t) / 30)) : ''); }).join();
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
  page.entrer = () => { if (page.une) page.une.rafraichir(); if (!S.data[mode]) attendre(); else if (donnees !== S.data[mode] && (!donnees || el.scrollTop < 40)) remplir(); else rayonReprise(); };
  page.maj = () => { if (!donnees || (Nav.page === page && el.scrollTop < 40) || Nav.page !== page) { if (S.data[mode]) remplir(); } };
  return page;
}
Catalogue.ecouter((mode) => { for (const p of Object.values(Nav.piles)) for (const x of p) if (x.mode === mode && x.maj) x.maj(); });

// Lire directement : reprise si c'est commencé, bon épisode pour une série.
async function jouer(g) {
  const v = pickVersion(g);
  Lecteur.debloquer();
  if (g.mode === 'vod') { const s = started(g); Lecteur.film(g, v, s ? s.p.t : 0); return; }
  Lecteur.preparer(g);
  try {
    const info = await Infos.of(v), n = nextEpisode(v, info.episodes);
    if (n) Lecteur.episode(g, v, n.ep, n.startAt); else { Lecteur.fermer(); toast('Aucun épisode disponible pour l’instant.'); }
  } catch { Lecteur.fermer(); toast('Impossible de charger les épisodes.'); }
}

// ---------- Grille ----------

const TRIS = [['ajout', 'Date d’ajout'], ['titre', 'Titre'], ['annee', 'Année'], ['note', 'Note']];

// Grille sans fin : seules les rangées proches de l'écran existent, la hauteur totale est réservée d'avance.
function grilleVivante(el, grille, faire) {
  let items = [], cols = 0, pas = 0, a = 0, b = 0;
  const peindre = (neuf) => {
    const H = el.clientHeight;
    if (!H || !cols || !items.length) return;
    const y = el.scrollTop - grille.offsetTop, rangs = Math.ceil(items.length / cols);
    const r0 = borne(Math.floor((y - H * 0.8) / pas / 2) * 2, 0, Math.max(0, rangs - 1)), r1 = borne(Math.ceil((y + H * 2.1) / pas / 2) * 2, r0 + 1, rangs);
    const na = r0 * cols, nb = Math.min(items.length, r1 * cols);
    if (!neuf && na === a && nb === b) return;
    const lot = (i, j) => items.slice(i, j).map(faire);
    if (neuf || na >= b || nb <= a) { abandonner(grille.children); grille.replaceChildren(...lot(na, nb)); }
    else {
      const partis = [...grille.children].filter((_, i) => a + i < na || a + i >= nb);
      abandonner(partis);
      for (const c of partis) c.remove();
      if (na < a) grille.prepend(...lot(na, a));
      if (nb > b) grille.append(...lot(b, nb));
    }
    a = na; b = nb;
    grille.style.paddingTop = `${r0 * pas}px`;
  };
  const mesurer = (neuf) => {
    const st = getComputedStyle(grille), w = grille.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
    if (!(w > 0)) return; // page cachée ou pas encore posée
    const c = Math.max(1, Math.floor((w + 10) / 114)), l = Math.round((w - 10 * (c - 1)) / c * 1.5) + 41, change = c !== cols || l + 18 !== pas;
    const rang = pas && change && !neuf ? Math.max(0, el.scrollTop - grille.offsetTop) / pas * cols : 0; // téléphone tourné : on garde les mêmes titres à l'écran
    cols = c; pas = l + 18;
    grille.style.gridTemplateColumns = `repeat(${c}, 1fr)`;
    grille.style.gridAutoRows = `${l}px`;
    grille.style.height = `${Math.ceil(items.length / c) * pas}px`;
    if (rang) el.scrollTop = grille.offsetTop + rang / c * pas;
    peindre(neuf || change);
  };
  const ro = new ResizeObserver(() => { if (items.length) mesurer(false); });
  ro.observe(el);
  el.addEventListener('scroll', () => { Affiches.defile(el.scrollTop); peindre(false); }, { passive: true });
  return {
    remplir(l, vide) { items = l; a = b = 0; if (l.length) mesurer(true); else { grille.removeAttribute('style'); grille.replaceChildren(h('p', { class: 'vide-texte' }, vide)); } },
    finir() { ro.disconnect(); },
  };
}

function pageGrille(mode, cat, donnee) {
  const film = mode === 'vod', perso = cat === 'resume' || cat === 'fav';
  const c = S.cats[mode].find((x) => x.id === cat);
  const titre = donnee ? donnee.titre : cat === 'resume' ? 'Reprendre' : cat === 'fav' ? 'Ma liste' : cat === 'all' ? (film ? 'Tous les films' : 'Toutes les séries') : c ? c.nom : '';
  const vide = cat === 'resume' ? (film ? 'Aucun film en cours. Un film arrêté en route vous attendra ici.' : 'Aucune série en cours.') : cat === 'fav' ? `Votre liste est vide. Ajoutez-y ${film ? 'un film' : 'une série'} avec le bouton + de sa fiche.` : 'Cette catégorie est vide.';
  const el = h('section', { class: 'page grille-page', 'aria-label': titre });
  const nombre = h('span'), grand = h('div', { class: 'grand' }, h('h1', null, titre), nombre);
  const tete = h('header', { class: 'tete' }, retour(), h('b', null, titre));
  const grille = h('div', { class: 'grille' }), vivante = grilleVivante(el, grille, (g) => carte(g, { bande: cat === 'resume' }));
  let tri = store.get('tri', 'ajout'), items = [];
  if (!perso && !donnee) {
    const sel = h('select', { 'aria-label': 'Trier par' }, ...TRIS.map(([k, n]) => h('option', { value: k, selected: k === tri }, n)));
    const nom = h('span', null, TRIS.find(([k]) => k === tri)[1]);
    sel.addEventListener('change', () => { tri = sel.value; store.set('tri', tri); nom.textContent = TRIS.find(([k]) => k === tri)[1]; el.scrollTop = 0; remplir(); });
    tete.append(h('label', { class: 'puce tri' }, nom, svg(ICO.bas), sel));
  }
  el.append(tete, grand, grille);
  surveillerTete(el, tete, grand);
  const liste = () => (donnee ? donnee.items : cat === 'resume' ? resumeList(mode) : cat === 'fav' ? favList(mode) : ordre(mode, cat === 'all' ? null : S.cats[mode].find((x) => x.id === cat) || { pos: new Uint32Array() }, tri));
  const remplir = () => {
    items = liste();
    nombre.textContent = items.length ? plural(items.length, film ? 'film' : 'série') : '';
    vivante.remplir(items, vide);
  };
  remplir();
  return { el, titre, mode, partir: () => vivante.finir(), entrer: () => { if (!perso) return; const n = liste(); if (n.length !== items.length || n.some((g, i) => g !== items[i])) remplir(); }, maj: () => { if (el.scrollTop < 40 && !donnee) remplir(); } };
}

// ---------- Fiche d'un film ou d'une série ----------

function pageFiche(g) {
  const serie = g.mode === 'series';
  let v = pickVersion(g), info = Infos.peek(v), io = null, parti = false;
  const el = h('section', { class: 'page fiche', 'aria-label': g.name });
  const art = h('div', { class: 'image' }, h('span', { class: 'epele' }, g.name)), fond = h('i', { class: 'pan-fond' }), nappe = h('div', { class: 'nappe' });
  // L'affiche de la grille, déjà en mémoire, sert tout de suite ; la version fine la remplace sans qu'on le voie.
  const im = picture(art, g.icon && sized(g.icon, 'w342'), 'w342', g.icon);
  if (im) { im.loading = 'eager'; im.decoding = 'sync'; const fine = sized(g.icon, 'w780'); if (fine !== im.src) setTimeout(() => { const t = new Image(); t.src = fine; t.decode().then(() => { if (im.isConnected) im.src = fine; }).catch(() => {}); }, 420); }
  const h1 = h('h1', { class: 'grand-titre' }); Titre.ecrire(h1, g.name);
  const meta = h('p', { class: 'meta' }), resume = h('p', { class: 'resume' }), credits = h('p', { class: 'credits' }), actions = h('div', { class: 'actions hautes' }), versions = h('div', { class: 'versions' });
  const episodes = h('div', { class: 'episodes' }), suite = h('div', { class: 'suite' });
  const corps = h('div', { class: 'corps' }, h1, meta, actions, versions, resume, credits), seuil = h('i', { class: 'seuil' });
  const pan = h('div', { class: 'pan' }, fond, art, corps, seuil), tete = h('header', { class: 'tete posee' }, retour(), h('b', null, g.name));
  const colorer = (c) => Couleurs.poser(pan, c || Couleurs.de(g.name));
  colorer(Teintes.known(g.icon));
  Teintes.of(g.icon).then((c) => { if (c) colorer(c); });
  el.append(nappe, tete, pan, episodes, suite);
  surveillerTete(el, tete, seuil);
  let largeur = 0;
  const ro = new ResizeObserver(() => { const w = corps.clientWidth; if (w && w !== largeur) { largeur = w; Titre.caler(h1, w, 118, 60); } });
  ro.observe(corps);
  resume.addEventListener('click', () => resume.classList.toggle('ouvert'));

  const ecrire = () => {
    meta.textContent = metaTextes(g, info).join(', ');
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
    const etat = [fmtDuration(e.duration || (p && p.d) || 0), part > 0.95 ? 'vu' : ''].filter(Boolean).join(', ');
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
    if (art.classList.contains('nue') && i.posters.length) { art.classList.remove('nue'); picture(art, i.posters[0], 'w780', i.posters[1]); Teintes.of(i.posters[0]).then((c) => { if (c) colorer(c); }); }
    ecrire(); boutons();
    if (serie) lesEpisodes();
    for (const x of [resume, credits, episodes]) apparait(x, 360);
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
    apparait(suite, 360);
  };

  choix(); ecrire(); boutons();
  return {
    el, titre: g.name,
    // L'affiche touchée s'envole jusqu'à sa place, et sa couleur s'ouvre derrière elle.
    zoom(tuile) {
      const a = tuile.getBoundingClientRect(), b = art.getBoundingClientRect(), p = fond.getBoundingClientRect();
      if (!a.width || !b.width || calme.matches) return null;
      const k = a.width / b.width, kh = a.height / k;
      el.style.background = 'transparent';
      tuile.style.visibility = 'hidden';
      anime(nappe, [{ opacity: 0 }, { opacity: 1 }], { duration: 320 });
      anime(fond, [{ transform: `translate(${a.left - p.left}px, ${a.top - p.top}px) scale(${a.width / p.width}, ${a.height / p.height})` }, { transform: 'none' }], { duration: 460, easing: GLISSE });
      const vol = anime(art, [{ transform: `translate(${a.left - b.left}px, ${a.top - b.top - (b.height - kh) / 2 * k}px) scale(${k})` }, { transform: 'none' }], { duration: 460, easing: GLISSE });
      monte([...corps.children].slice(1), { delay: 200, step: 45, y: 26, duration: 420 });
      Titre.etirer(h1, 170);
      for (const b of tete.querySelectorAll('.rond')) apparait(b, 300);
      return fini(vol).then(() => { el.style.background = ''; tuile.style.visibility = ''; });
    },
    posee() { if (info) { if (serie) lesEpisodes(); } else charger(); voisins(); },
    entrer() { boutons(); if (serie && info) lesEpisodes(); },
    partir() { parti = true; ro.disconnect(); if (io) io.disconnect(); },
  };
}

// ---------- Télé ----------

const Recentes = {
  cle: () => 'recentes:' + acct(),
  liste() { return store.get(this.cle(), []).map((id) => S.byId.live.get(id)).filter(Boolean); },
  noter(c) { store.set(this.cle(), [c.id, ...store.get(this.cle(), []).filter((x) => x !== c.id)].slice(0, 12)); },
};

function logo(c) {
  const net = nomNu(c.name).replace(/\b(HD|FHD|UHD|4K|SD|HEVC|H265|RAW|50FPS)\b/gi, '').replace(/[^\p{L}\p{N}+ ]/gu, '').trim(), mots = net.split(/\s+/);
  const box = h('span', { class: 'logo' }, h('span', { class: 'epele' }, net.length < 5 ? net : mots.length > 1 ? mots.map((m) => (/^\d+$/.test(m) ? m : m[0])).join('').slice(0, 4) : net.slice(0, 3)));
  picture(box, c.icon, 'w154');
  return box;
}

// Grandes tuiles de chaînes : leur nom sur leur couleur, ce qui passe et où en est le programme, dès qu'elles sont à l'écran.
function tuilesTele(racine) {
  let vue = null;
  const vider = () => { if (vue) vue.disconnect(); vue = new IntersectionObserver((es) => { for (const x of es) { x.target.visible = x.isIntersecting; if (x.isIntersecting) Programmes.demander(x.target, x.target.chaine); } }, { root: racine }); };
  vider();
  const tuile = (c, l) => {
    const nom = nomNu(c.name), face = Couleurs.poser(h('span', { class: 'tv-nom' + (nom.length > 9 ? ' long' : '') }, nom), livree(c) || Teintes.known(c.icon) || Couleurs.de(nom));
    if (c.icon && !livree(c) && !Teintes.known(c.icon)) Teintes.of(c.icon).then((x) => { if (x && x !== '#4a4d55') Couleurs.poser(face, x); });
    const t = h('button', { class: 'chaine-t', 'aria-label': `Regarder ${c.name}`, onclick: () => { Lecteur.debloquer(); Lecteur.chaine(c, l); } }, face, h('b', null, c.name), h('small'));
    t.chaine = c;
    vue.observe(t);
    return t;
  };
  return { tuile, vider };
}

function pageTele() {
  const el = h('section', { class: 'page tele', 'aria-label': 'Télé' });
  const tete = h('header', { class: 'tete titree' }, h('h1', null, 'Télé'), boutonsHaut());
  const corps = h('div');
  el.append(tete, corps);
  const { tuile, vider } = tuilesTele(el);
  const tuiles = (titre, l) => (l.length ? h('section', { class: 'rayon chaines' }, h('h2', null, h('span', null, titre)), h('div', { class: 'rangee' }, ...l.map((c) => tuile(c, l)))) : null);
  const remplir = () => {
    vider();
    const favoris = [...favs.live].map((id) => S.byId.live.get(id)).filter(Boolean);
    corps.replaceChildren(...[tuiles('Favoris', favoris), tuiles('Regardées récemment', Recentes.liste()), favoris.length ? null : tuiles('En ce moment', (S.data.live || []).filter((c) => !c.rubrique).slice(0, 14))].filter(Boolean),
      h('h2', { class: 'intertitre' }, 'Catégories'),
      h('div', { class: 'choix plat rond-l' }, h('button', { onclick: () => Nav.pousser(pageChaines('all')) }, h('span', null, 'Toutes les chaînes'), h('em', null, fmtNum((S.data.live || []).filter((c) => !c.rubrique).length))),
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
  const champ = h('input', { type: 'search', class: 'champ', placeholder: 'Film, série ou chaîne', 'aria-label': 'Rechercher', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search', autocomplete: 'off' });
  const effacer = h('button', { type: 'button', class: 'effacer', 'aria-label': 'Effacer', hidden: true }, svg(ICO.croix));
  const trouve = h('div', { class: 'trouve' }), compris = h('div', { class: 'compris' });
  const form = h('form', { class: 'barre-recherche', role: 'search', onsubmit: (e) => { e.preventDefault(); champ.blur(); noter(); } }, h('div', { class: 'champ-boite' }, champ, effacer));
  el.append(form, compris, trouve);
  let timer = 0, q = '', tour = 0;
  const cle = () => 'cherches:' + acct();
  const noter = () => { if (q.length > 1) store.set(cle(), [q, ...store.get(cle(), []).filter((x) => norm(x) !== norm(q))].slice(0, 8)); };
  const accueil = () => {
    const l = store.get(cle(), []);
    compris.replaceChildren();
    trouve.replaceChildren(h('h2', { class: 'intertitre' }, 'Dites ce que vous cherchez'), h('div', { class: 'essais' }, ...Idees.exemples().map((t) => h('button', { class: 'puce', onclick: () => { champ.value = t; lancer(); } }, t))),
      l.length ? h('h2', { class: 'intertitre' }, 'Dernières recherches') : '', h('div', { class: 'choix plat' }, ...l.map((x) => h('button', { onclick: () => { champ.value = x; lancer(); } }, h('span', null, x)))));
  };
  const lancer = async () => {
    q = champ.value.trim();
    effacer.hidden = !champ.value;
    const t = ++tour;
    if (!q) { accueil(); return; }
    // Ce qui a été compris s'enlève d'un appui ; ce qui peut préciser s'ajoute de même.
    const lu = Idees.lire(q), relancer = (x) => { champ.value = x; lancer(); };
    compris.replaceChildren(...lu.filtres.map((f) => h('button', { class: 'puce mis', 'aria-label': `Enlever ${f.nom}`, onclick: () => relancer(Idees.sans(lu, f)) }, f.nom, svg(ICO.croix))), ...Idees.preciser(lu).map((f) => h('button', { class: 'puce', onclick: () => relancer(`${q} ${f.texte}`) }, f.nom)));
    compris.scrollLeft = 0;
    const rows = [];
    let attend = false;
    for (const [mode, un, des] of [['vod', 'film', 'films'], ['series', 'série', 'séries'], ['live', 'chaîne', 'chaînes']]) {
      const titres = mode === 'live' ? Idees.chaines(lu) : Idees.parTitre(mode, lu), envie = Idees.comprendre(mode, lu), deja = new Set(envie || []);
      const hits = titres && (deja.size ? [...envie, ...titres.filter((g) => !deja.has(g))] : titres); // une envie comprise passe devant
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
    trouve.replaceChildren(...(rows.length ? rows : [h('p', { class: 'vide-texte' }, attend ? 'Recherche…' : 'Aucun résultat. Un seul mot du titre suffit, ou une envie : « comédie années 90 ».')]));
    el.scrollTop = 0;
  };
  champ.addEventListener('input', () => { clearTimeout(timer); effacer.hidden = !champ.value; timer = setTimeout(lancer, 180); });
  effacer.addEventListener('click', () => { champ.value = ''; lancer(); champ.focus(); });
  trouve.addEventListener('click', (e) => { if (e.target.closest('.carte')) noter(); }, true);
  return { el, titre: 'Recherche', entrer: () => { if (!q) accueil(); }, chercher: (x) => { champ.value = x; lancer(); }, deuxieme: () => { el.scrollTop = 0; champ.focus(); } };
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
  const tester = h('button', { class: 'cta douce large', onclick: async () => { tester.disabled = true; essai.replaceChildren(); await diagnostic((t, ok) => essai.append(h('p', { class: ok ? 'bon' : 'mauvais' }, t)), () => el.isConnected); tester.disabled = false; } }, 'Tester la connexion');
  const francais = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'En français seulement' });
  francais.checked = store.get('francais', true);
  // Le catalogue est rangé autrement : il est repris chez le fournisseur et l'accueil se refait.
  francais.addEventListener('change', async () => { store.set('francais', francais.checked); francais.disabled = true; await Promise.allSettled([pause(240), ...Object.values(charges), ...Object.values(Catalogue.encours)]); Nav.vider(); viderCatalogue(); Catalogue.oublier(); Nav.ouvrir('accueil'); toast(francais.checked ? 'En français seulement.' : 'Toutes les langues sont affichées.'); });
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
  el.append(tete, grand, fiche, h('div', { class: 'partage' }, h('label', null, h('span', null, 'En français seulement', h('small', null, 'Masque les films, séries et chaînes dans une autre langue. Les VOST, sous-titrés en français, restent.')), francais)), plusieurs ? '' : h('div', { class: 'partage' }, h('label', null, h('span', null, 'Passer du Mac à l’iPhone', h('small', null, 'Lancer une lecture sur l’un arrête l’autre, et les téléchargements se mettent en pause. Les deux se parlent par votre Wi‑Fi, sans passer par internet.')), partage), reglageMac),
    h('div', { class: 'pile-boutons' }, maj, tester, essai,
    h('button', { class: 'cta douce large', onclick: deconnecter }, 'Se déconnecter')),
  h('p', { class: 'note' }, 'Identifiants, favoris et reprises sont gardés dans cet iPhone, nulle part ailleurs.'));
  surveillerTete(el, tete, grand);
  peindre();
  slots().then(peindre);
  return { el, titre: 'Mon compte', partir: () => document.removeEventListener('relais', direMac) };
}
