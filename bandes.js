'use strict';
/* Les bandes de couleur, communes au Mac et à l'iPhone (outils/commun.sh recopie ce fichier) :
   couleurs vives prises dans les affiches, ouverture de l'appli, passage d'une rubrique à l'autre, lancement d'un film, films à la une.
   Mouvement : transform, opacity et clip-path. La seule largeur animée est celle des bandes à la une, cinq au plus. */

const CALME = matchMedia('(prefers-reduced-motion: reduce)');
const DETEND = 'cubic-bezier(.22, 1, .3, 1)', FRANC = 'cubic-bezier(.7, 0, .2, 1)';
const attendre = (ms) => new Promise((k) => setTimeout(k, CALME.matches ? 0 : ms));
function bouge(el, frames, opts) {
  return el.animate(frames, { duration: 600, easing: DETEND, fill: 'backwards', ...opts, ...(CALME.matches ? { duration: 1, delay: 0 } : {}) });
}
function noeud(tag, cls, ...kids) { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k != null && k !== false)); return e; }

// ---------- Couleurs ----------

const Couleurs = {
  RESERVE: ['#e8441f', '#f2b80c', '#1c8aa8', '#b0479c', '#3f7d5c', '#2a7fc4', '#e2453c', '#7a9c3c', '#5b57c8', '#d9771b'],
  // Toujours la même couleur pour le même nom.
  de(nom) { let n = 7; for (const c of String(nom)) n = (n * 31 + c.codePointAt(0)) >>> 0; return this.RESERVE[n % this.RESERVE.length]; },
  tsl(r, g, b) {
    const max = Math.max(r, g, b), min = Math.min(r, g, b), c = max - min, l = (max + min) / 2;
    const t = !c ? 0 : max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4;
    return [t * 60, c ? c / (1 - Math.abs(2 * l - 1)) : 0, l];
  },
  rvb(t, s, l) { const a = s * Math.min(l, 1 - l); return [0, 8, 4].map((n) => { const k = (n + t / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }); },
  hex: (c) => '#' + c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join(''),
  lu: (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255),
  lum(c) { const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; },
  // Encre à poser dessus : presque noire ou presque blanche, teintée de la même couleur.
  encre(hex) { const c = this.lu(hex), [t, s] = this.tsl(...c); return this.hex(this.lum(c) > 0.19 ? this.rvb(t, Math.min(0.5, s), 0.055) : this.rvb(t, Math.min(0.8, s), 0.97)); },
  teinte(hex) { return this.tsl(...this.lu(hex)); },
  proches(a, b) { const [t1, s1, l1] = this.teinte(a), [t2, s2, l2] = this.teinte(b), d = Math.abs(t1 - t2); return (Math.min(d, 360 - d) < 32 || s1 < 0.12 && s2 < 0.12) && Math.abs(l1 - l2) < 0.3; },
  // Couleur vive d'une image réduite à 40 × 60 points : la plus présente et la plus franche, réglée pour rester lisible.
  vive(d) {
    const bacs = Array.from({ length: 20 }, () => ({ w: 0, px: [] }));
    let total = 0;
    for (let i = 0; i < d.length / 4; i++) {
      if (d[4 * i + 3] < 200) continue;
      const r = d[4 * i] / 255, g = d[4 * i + 1] / 255, b = d[4 * i + 2] / 255, c = Math.max(r, g, b) - Math.min(r, g, b), [t, s, l] = this.tsl(r, g, b);
      if (l < 0.12 || l > 0.9 || c < 0.16 || s < 0.25) continue;
      const bac = bacs[Math.floor(t / 18 + 0.5) % 20], w = c * c;
      bac.w += w; total += w; bac.px.push([c, r, g, b]);
    }
    if (!total) return '#4a4d55';
    const px = bacs.sort((a, b) => b.w - a.w)[0].px.sort((a, b) => b[0] - a[0]), garde = px.slice(0, Math.max(6, px.length >> 1));
    const [t, s0, l0] = this.tsl(...[1, 2, 3].map((i) => garde.reduce((a, p) => a + p[i], 0) / garde.length));
    const jaune = t > 28 && t < 66, s = Math.max(jaune ? 0.84 : 0.58, Math.min(jaune ? 0.94 : 0.82, s0 * 1.15)); // un jaune éteint vire au moutarde
    let l = Math.max(jaune ? 0.48 : 0.36, Math.min(0.58, l0)), L = this.lum(this.rvb(t, s, l));
    // Entre les deux, ni l'encre noire ni la blanche ne se lit bien : on s'écarte du côté le plus proche.
    const pas = L > 0.19 ? 0.01 : -0.01;
    while (pas > 0 ? L < 0.225 : L > 0.16) L = this.lum(this.rvb(t, s, l += pas));
    return this.hex(this.rvb(t, s, l));
  },
  poser(el, hex) { el.style.setProperty('--c', hex); el.style.setProperty('--e', this.encre(hex)); return el; },
};

// ---------- Films sans affiche ----------
// Leur case prend une couleur et porte leur nom. Quand elle reste à l'écran, on demande l'affiche à la fiche du titre :
// deux demandes à la fois, quatre-vingts au plus par ouverture de l'appli, jamais deux fois pour le même titre.

const SansAffiche = {
  file: [], encours: 0, reste: 80, vus: new Set(), par: new WeakMap(), oeil: null,
  // « trouver » rend l'adresse de l'affiche, ou rien ; « poser » la met à l'écran.
  habiller(box, nom, cle, trouver, poser) {
    Couleurs.poser(box, Couleurs.de(nom));
    if (!trouver || this.vus.has(cle)) return;
    if (!this.oeil) this.oeil = new IntersectionObserver((es) => { for (const x of es) { const d = this.par.get(x.target); if (!d) continue; clearTimeout(d.t); if (x.isIntersecting) d.t = setTimeout(() => { this.oeil.unobserve(x.target); this.file.push(d); this.suite(); }, 500); } });
    this.par.set(box, { box, cle, trouver, poser });
    this.oeil.observe(box);
  },
  suite() {
    while (this.encours < 2 && this.file.length && this.reste > 0) {
      const d = this.file.pop();
      if (!d.box.isConnected || this.vus.has(d.cle)) continue;
      this.vus.add(d.cle); this.encours++; this.reste--;
      d.trouver().then((u) => { if (u) d.poser(u); }).catch(() => {}).finally(() => { this.encours--; this.suite(); });
    }
  },
};

// ---------- Chaînes ----------

const CHAINE_NUE = /\s+(?:U?HD\+?|FHD|4K|SD|HEVC|H\.?265|RAW)\b.*$/i;
const nomNu = (n) => n.replace(CHAINE_NUE, '').trim() || n;
// Les grandes chaînes gardent la couleur qu'on leur connaît ; les autres celle de leur logo, sinon une couleur fixe tirée de leur nom.
const LIVREES = { 'tf1': '#1f55d6', 'france 2': '#e0352f', 'france 3': '#1c8aa8', 'canal+': '#e9e9e9', 'canal +': '#e9e9e9', 'france 5': '#3f7d5c', 'm6': '#7a9c3c', 'arte': '#ee6a22', 'c8': '#b0479c', 'w9': '#f2b80c', 'tmc': '#5b57c8', 'bfm tv': '#2a7fc4', 'l\'equipe': '#e2453c', 'cnews': '#1c8aa8', 'tfx': '#d9437f', 'nrj 12': '#e2453c', 'lci': '#2a7fc4', 'france 4': '#5b57c8', 'franceinfo': '#f2b80c', 'gulli': '#f2b80c' };
const livree = (c) => LIVREES[nomNu(c.name).toLowerCase()];

// ---------- Titres qui s'étirent ----------

const Titre = {
  jauge: null,
  // Chaque lettre à part, sans que rien ne change pour une aide vocale.
  ecrire(el, texte) {
    el.setAttribute('aria-label', texte);
    el.replaceChildren(...texte.split(/\s+/).flatMap((m, i) => { const l = noeud('span', 'l', ...[...m].map((c) => noeud('span', '', c))); l.setAttribute('aria-hidden', 'true'); return i ? [' ', l] : [l]; }));
  },
  // La plus grande taille qui tient, en serrant ou en élargissant les lettres.
  caler(el, large, haut, max) {
    if (!(large > 0)) return;
    if (!this.jauge) { this.jauge = noeud('div', 'jauge-titre'); this.jauge.setAttribute('aria-hidden', 'true'); document.body.append(this.jauge); }
    const j = this.jauge, s = j.style;
    j.replaceChildren(...(el.getAttribute('aria-label') || el.textContent).split(/\s+/).flatMap((m, i) => (i ? [' ', noeud('span', 'l', m)] : [noeud('span', 'l', m)])));
    let mieux = 0, vu = [100, 20];
    for (const k of [75, 90, 105, 125]) {
      s.fontStretch = k + '%'; s.width = 'min-content'; s.fontSize = '100px';
      let z = Math.min(max, (100 * large) / j.scrollWidth * 0.97);
      s.width = large + 'px'; s.fontSize = z + 'px';
      for (let n = 0; n < 24 && j.offsetHeight > haut; n++) { z *= 0.93; s.fontSize = z + 'px'; }
      const aire = z * z * k;
      if (aire > mieux) { mieux = aire; vu = [k, z]; }
    }
    el.style.fontStretch = vu[0] + '%'; el.style.fontSize = vu[1].toFixed(1) + 'px';
  },
  etirer(el, retard = 130) {
    const l = [...el.querySelectorAll('.l span')], pas = Math.min(22, 420 / Math.max(1, l.length));
    l.forEach((c, i) => bouge(c, [{ transform: 'translateY(38%) scale(.35, 1.15)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 540, delay: retard + i * pas }));
  },
};

// ---------- Ouverture de l'appli ----------
// Le chargement a six étapes ; les capsules (six sur le Mac, trois plus larges sur l'iPhone) montent au même rythme. Elles sont déjà dans la page, sous l'écran.

const Amorce = {
  el: document.getElementById('amorce'), monte: 0, voulu: 0, file: Promise.resolve(),
  etape(n, texte) {
    if (!this.el) return;
    if (texte) this.el.querySelector('p').textContent = texte;
    const total = this.el.querySelectorAll('i').length, vise = Math.ceil(Math.min(6, n) * total / 6);
    while (this.voulu < vise) { this.voulu++; this.file = this.file.then(() => this.lever(this.voulu - this.monte > 2 ? 85 : 140)); }
  },
  lever(ms) {
    const b = this.el.querySelectorAll('i')[this.monte++];
    bouge(b, [{ transform: 'translateY(calc(100% + 150px))' }, { transform: 'none' }], { duration: 620, fill: 'both' });
    bouge(b.firstChild, [{ transform: 'translateY(130%) scale(.5, 1.5)' }, { transform: 'translateY(-7%) scale(1.04, .96)', offset: 0.7 }, { transform: 'none' }], { duration: 740, delay: 110, fill: 'both' });
    return attendre(ms);
  },
  // Tout est prêt : les capsules manquantes montent, puis toutes s'en vont et découvrent la page.
  async finir(decouvrir) {
    const el = this.el;
    if (!el) { if (decouvrir) decouvrir(); return; }
    this.etape(6);
    await this.file; await attendre(520);
    this.el = null;
    el.classList.add('part');
    el.querySelector('p').remove();
    const b = [...el.querySelectorAll('i')], fins = b.map((x, i) => bouge(x, [{ transform: 'none' }, { transform: 'translateY(calc(-100% - 110px))' }], { duration: 600, delay: (b.length - 1 - i) * (b.length > 4 ? 42 : 70), easing: FRANC, fill: 'both' }).finished);
    setTimeout(() => decouvrir && decouvrir(), CALME.matches ? 0 : 300);
    await Promise.all(fins);
    el.remove();
  },
};

// ---------- D'une rubrique à l'autre ----------
// Des capsules balaient l'écran ; la page change dessous, à l'abri.

const Passage = {
  occupe: false,
  async jouer(hote, couleurs, changer) {
    if (this.occupe) return;
    if (CALME.matches) { changer(); return; }
    this.occupe = true;
    const boite = noeud('div', 'passage', ...couleurs.map((c) => { const i = noeud('i'); i.style.background = c; return i; })), b = [...boite.children];
    hote.append(boite);
    try {
      await Promise.all(b.map((x, i) => bouge(x, [{ transform: 'translateY(101%)' }, { transform: 'none' }], { duration: 270, delay: i * 26, easing: FRANC, fill: 'both' }).finished));
      try { changer(); } catch (e) { console.error(e); }
      await new Promise((k) => requestAnimationFrame(() => requestAnimationFrame(k)));
      await Promise.all(b.map((x, i) => bouge(x, [{ transform: 'none' }, { transform: 'translateY(-101%)' }], { duration: 360, delay: i * 26, easing: FRANC, fill: 'both' }).finished));
    } finally { boite.remove(); this.occupe = false; }
  },
};

// ---------- Lancer un film ----------
// La couleur part de l'affiche ou de la bande touchée et prend tout l'écran.

const Depart = {
  boite: null, t: -1e4,
  noter(e) {
    const el = e.target.closest && e.target.closest('.bande, .volet, .card, .carte, .fiche-haut, .top, .tv, button');
    if (el) { this.boite = el.getBoundingClientRect(); this.t = performance.now(); }
  },
  recent() { return performance.now() - this.t < 1500 && !CALME.matches; },
  // « el » : un calque plein écran. Rend la fin du mouvement.
  couvrir(el) {
    const r = this.boite;
    this.t = -1e4;
    return bouge(el, [{ clipPath: `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px round 34px)` }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }], { duration: 500, easing: FRANC }).finished.catch(() => {});
  },
};
addEventListener('pointerdown', (e) => Depart.noter(e), { capture: true, passive: true });

// ---------- À la une ----------
// « pont » dit comment chaque appli dessine et lance un titre : image(boite, g), couleur(g), info(g), ligne(g, info), libelle(g), lire(g), fiche(g, el), liste(g).

class Une {
  constructor(pont, n) {
    this.pont = pont; this.items = []; this.cur = 0;
    this.el = noeud('section', 'une');
    this.el.setAttribute('aria-label', 'À la une');
    this.places = Array.from({ length: n }, (_, i) => { const s = noeud('article', 'bande vide' + (i ? '' : ' on')); s.addEventListener('click', () => { if (this.cur !== i && this.items[i]) this.ouvrir(i); }); return s; });
    this.el.append(...this.places);
    this.ro = new ResizeObserver(() => this.mesurer());
    this.ro.observe(this.el);
    let x0 = null, y0 = 0;
    this.el.addEventListener('touchstart', (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; }, { passive: true });
    this.el.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null; if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.4) this.ouvrir(this.cur - Math.sign(dx)); }, { passive: true });
  }
  mesurer(force) {
    const L = this.el.clientWidth, H = this.el.clientHeight;
    if (!L || (!force && L === this.L && H === this.H)) return;
    this.L = L; this.H = H;
    const st = getComputedStyle(this.el), px = (k) => parseFloat(st.getPropertyValue(k)) || 0;
    const debout = st.getPropertyValue('--debout').trim() === '1', W = L - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight) - (px('--fer') + parseFloat(st.columnGap)) * (this.places.length - 1);
    this.large = debout ? W - 34 : 0; this.haut = debout ? 96 : H * 0.44;
    const image = debout ? 0 : Math.min(W * 0.44, H * 0.72);
    if (!debout) this.large = W - image - 36 - 48;
    this.el.style.setProperty('--w', W + 'px');
    this.el.style.setProperty('--iw', image + 'px');
    for (const it of this.items) this.caler(it);
  }
  caler(it) { const d = this.L < 700; Titre.caler(it.h1, this.large, this.haut, d ? 66 : 136); }
  a(g) { return this.items.some((x) => x.g === g); }
  // Une bande de plus. L'image et le texte arrivent d'eux-mêmes.
  poser(g, couleur) {
    const i = this.items.length, s = this.places[i];
    if (!s || this.a(g)) return;
    const p = this.pont, image = noeud('span', 'b-image tile'), h1 = noeud('h1'), ligne = noeud('p', 'b-ligne'), texte = noeud('p', 'b-texte');
    const lire = noeud('button', 'cta'), actes = noeud('div', 'b-actes', lire, p.liste(g)), nom = noeud('span', 'b-nom', g.name);
    const voir = noeud('button', 'b-voir', image);
    voir.setAttribute('aria-label', `Voir la fiche de ${g.name}`);
    voir.addEventListener('click', () => { if (this.cur === i) p.fiche(g, voir); });
    lire.addEventListener('click', (e) => { e.stopPropagation(); p.lire(g); });
    Titre.ecrire(h1, g.name);
    const it = { g, s, h1, image, info: null };
    it.peindre = () => {
      const [nomLire, suite] = p.libelle(g);
      lire.replaceChildren(p.icone(), nomLire);
      ligne.textContent = suite || p.ligne(g, it.info);
      texte.textContent = (it.info && it.info.plot) || '';
      if (actes.lastChild.peindre) actes.lastChild.peindre();
    };
    it.peindre();
    Couleurs.poser(s, couleur);
    s.classList.remove('vide');
    s.replaceChildren(nom, noeud('div', 'b-tout', voir, noeud('div', 'b-texte-boite', h1, ligne, texte, actes)));
    this.items.push(it);
    if (this.L) this.caler(it);
    p.image(image, g);
    p.info(g).then((info) => { it.info = info; it.peindre(); }).catch(() => {});
    bouge(s, [{ transform: 'translateY(34%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 620, delay: i * 45 });
    if (i === this.cur) this.jouer(it, 160);
  }
  // Choisit dans une liste, en évitant deux couleurs semblables côte à côte.
  async choisir(titres, valable = () => true) {
    const c = titres.slice(0, 16), couleurs = c.map((g) => this.pont.couleur(g).catch(() => '')), reste = [];
    for (let k = 0; k < c.length && this.items.length < this.places.length; k++) {
      const h = (await couleurs[k]) || Couleurs.de(c[k].name);
      if (!valable()) return;
      if (this.voisine(h)) reste.push([c[k], h]); else this.poser(c[k], h);
    }
    // Plus assez de couleurs différentes : une bande restante en prend une de la réserve.
    for (const [g, h] of reste) {
      const c = this.voisine(h) ? Couleurs.RESERVE.find((x) => !this.voisine(x)) || h : h;
      if (c !== h && this.items.length < this.places.length) this.pont.retenir(g, c); // sa fiche et son lancement auront la même
      this.poser(g, c);
    }
    this.finir();
  }
  voisine(h) { return this.couleurs().slice(-3).some((c) => Couleurs.proches(c, h)); }
  finir() {
    if (this.places.length === this.items.length || !this.items.length) return;
    for (const s of this.places.splice(this.items.length)) s.remove();
    this.mesurer(true);
  }
  jouer(it, retard = 110) {
    Titre.etirer(it.h1, retard);
    bouge(it.image, [{ transform: 'scale(1.07)' }, { transform: 'none' }], { duration: 850 });
    [...it.h1.parentNode.children].slice(1).forEach((e, k) => bouge(e, [{ transform: 'translateY(20px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 440, delay: retard + 80 + k * 50 }));
  }
  ouvrir(i, anime = true) {
    if (i === this.cur || i < 0 || !this.items[i]) return;
    this.cur = i;
    this.places.forEach((s, k) => s.classList.toggle('on', k === i));
    if (anime) this.jouer(this.items[i]);
  }
  couleurs() { return this.items.map((it) => it.s.style.getPropertyValue('--c')); }
  rafraichir() { for (const it of this.items) it.peindre(); }
}
