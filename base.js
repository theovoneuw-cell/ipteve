'use strict';
/* IPTeVe pour iPhone : outils communs.
   Tout texte venu du fournisseur passe par textContent, jamais par innerHTML. */

const VERSION = (/[?&]v=(\w+)/.exec(document.currentScript ? document.currentScript.src : '') || [])[1] || '0';
const APPLI = Boolean(navigator.standalone) || matchMedia('(display-mode: standalone)').matches; // posée sur l'écran d'accueil
const racine = document.documentElement;
racine.classList.toggle('appli', APPLI);
// iOS ouvre l'appli avec une page trop courte de la hauteur de la barre d'état, puis l'agrandit en moins d'une seconde parce que
// la racine mesure 100vh (style.css). S'il ne le fait pas (signalé sur des versions d'iOS 27), « rogne » range tout dans la partie visible.
const entier = () => innerHeight >= (matchMedia('(orientation: portrait)').matches ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height)) - 2;
let calage = 0;
function caler(delai) {
  clearTimeout(calage);
  const poser = () => { racine.classList.toggle('rogne', APPLI && !entier()); racine.classList.add('cale'); };
  if (!APPLI || entier()) poser(); else calage = setTimeout(poser, delai);
}
caler(1500);
addEventListener('resize', () => caler(600));
const $ = (s, r = document) => r.querySelector(s);

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(2)) if (kid != null && kid !== false && kid !== '') el.append(kid.nodeType ? kid : String(kid));
  return el;
}
const svg = (marque) => { const t = document.createElement('template'); t.innerHTML = marque.trim(); return t.content.firstChild; };
const trace = (boite, dedans, cls = 'ico') => `<svg class="${cls}" viewBox="${boite}" aria-hidden="true">${dedans}</svg>`;
const ICO = {
  lire: trace('0 0 16 16', '<path class="plein" d="M3.6 1.9v12.2c0 .5.6.8 1 .5l9-6.1c.4-.2.4-.8 0-1l-9-6.1c-.4-.3-1 0-1 .5z"/>'),
  pause: trace('0 0 16 16', '<path class="plein" d="M4 2h2.6v12H4zM9.4 2H12v12H9.4z"/>'),
  retour: trace('0 0 12 20', '<path d="M10 2 2 10l8 8"/>'),
  chevron: trace('0 0 9 14', '<path d="M1.5 1.5 7 7l-5.5 5.5"/>', 'ico chev'),
  bas: trace('0 0 16 10', '<path d="m2 2 6 6 6-6"/>'),
  croix: trace('0 0 16 16', '<path d="m3 3 10 10M13 3 3 13"/>'),
  plus: trace('0 0 18 18', '<path class="a" d="M9 2.5v13M2.5 9h13"/><path class="b" d="m3.5 9.5 3.7 3.7L14.5 5"/>', 'ico bascule'),
  etoile: trace('0 0 16 16', '<path d="m8 1.8 1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/>'),
  compte: trace('0 0 22 22', '<circle cx="11" cy="7.5" r="3.8"/><path d="M3.8 19.2c.7-3.7 3.6-5.7 7.2-5.7s6.5 2 7.2 5.7"/>'),
  pistes: trace('0 0 22 22', '<rect x="2" y="4" width="18" height="14" rx="3"/><path d="M6 10.5h4M6 14h7M13 10.5h3M16 14h0"/>'),
  moins10: trace('0 0 30 30', '<path d="M8.2 7.6A10.3 10.3 0 1 1 4.7 15"/><path d="M9.2 2.8 7.9 8l5.2 1.2"/><text x="15" y="18.6">10</text>'),
  plus10: trace('0 0 30 30', '<path d="M21.8 7.6A10.3 10.3 0 1 0 25.3 15"/><path d="M20.8 2.8 22.1 8l-5.2 1.2"/><text x="15" y="18.6">10</text>'),
  vignette: trace('0 0 22 22', '<rect x="2" y="4" width="18" height="14" rx="3"/><rect class="plein" x="11" y="11" width="7" height="5" rx="1"/>'),
  remplir: trace('0 0 22 22', '<path d="M8 3H4.5A1.5 1.5 0 0 0 3 4.5V8M14 3h3.5A1.5 1.5 0 0 1 19 4.5V8M8 19H4.5A1.5 1.5 0 0 1 3 17.5V14M14 19h3.5a1.5 1.5 0 0 0 1.5-1.5V14"/>'),
  tourner: trace('0 0 22 22', '<rect x="7" y="2.5" width="8" height="13" rx="2"/><path d="M3.2 14.5c.8 2.7 3.2 4.6 6.3 5M17.5 8.5c2 1.3 2.7 3.5 1.6 6"/>'),
  telecharger: trace('0 0 18 18', '<path d="M9 2.5v9M5.2 8.2 9 12l3.8-3.8M3 15.5h12"/>'),
  poubelle: trace('0 0 18 18', '<path d="M3 5h12M7 5V3h4v2M4.500 5l.8 10h7.400l.8-10M7.500 8v4.500M10.500 8v4.500"/>'),
  suivant: trace('0 0 16 16', '<path class="plein" d="M2.5 2.5v11l8-5.5zM11.5 2.5H14v11h-2.5z"/>'),
};

const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const norm = Titres.norm;
const borne = (v, a, z) => Math.max(a, Math.min(z, v));
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const safeImg = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : '');
const b64 = (s) => { if (!s) return ''; try { return new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))); } catch { return s; } };
const plain = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, '’').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const firsts = (s, n) => plain(s).split(/\s*[,/|]\s*/).filter(Boolean).slice(0, n).join(', ');
const oneImg = (x) => safeImg(Array.isArray(x) ? x[0] : x);

function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  sec = Math.floor(sec);
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = String(sec % 60).padStart(2, '0');
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}
function fmtDuration(sec) {
  const min = Math.round((Number(sec) || 0) / 60);
  if (!min) return '';
  return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`;
}
// Des fournisseurs écrivent des minutes à la place des secondes (140 pour 2 h 20) : aucun film ne dure deux minutes et demie.
function runtime(info, kind) {
  const secs = Number(info && info.duration_secs) || 0;
  const [, hh, mm, ss] = /^(\d+):(\d{2}):(\d{2})$/.exec(String((info && info.duration) || '').trim()) || [];
  const text = hh ? hh * 3600 + mm * 60 + Number(ss) : 0;
  if (text >= 600 && secs < 600) return text;
  const n = secs || text, [min, max] = kind === 'episode' ? [15, 100] : [40, 260];
  return n >= min && n <= max ? n * 60 : n;
}
function fmtAbout(sec) {
  let min = Math.max(1, Math.round(sec / 60));
  if (min >= 60) min = Math.round(min / 5) * 5;
  return min < 2 ? 'moins de 2 min' : min < 60 ? `${min} min` : min % 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min / 60} h`;
}
const fmtSize = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1).replace('.', ',')} Go` : `${Math.max(0, Math.round(b / 1e6))} Mo`);
const fmtNum = (n) => n.toLocaleString('fr-FR');
const plural = (n, un, des) => `${fmtNum(n)} ${n > 1 ? des || un + 's' : un}`;
const clock = (ts) => new Date(ts * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const yearOf = (...vals) => { for (const v of vals) { const m = String(v || '').match(/(19|20)\d{2}/); if (m) return m[0]; } return ''; };
const ratingOf = (r) => { const n = parseFloat(r); return n > 0 ? n.toFixed(1).replace('.', ',').replace(',0', '') : ''; };

// ---------- Mouvement : transform et opacity seulement ----------

const EASE = 'cubic-bezier(.23,1,.32,1)', GLISSE = 'cubic-bezier(.32,.72,0,1)';
const calme = matchMedia('(prefers-reduced-motion: reduce)');
function anime(el, images, opts) {
  if (calme.matches) { images = [{ opacity: images[0].opacity ?? 1 }, { opacity: images[images.length - 1].opacity ?? 1 }]; opts = { ...opts, delay: 0, duration: Math.min(opts.duration, 150) }; }
  return el.animate(images, { easing: EASE, ...opts });
}
const fini = (a) => (a ? a.finished.catch(() => {}) : Promise.resolve());
const apparait = (el, duration = 180) => anime(el, [{ opacity: 0 }, { opacity: 1 }], { duration });
const monte = (els, { delay = 0, step = 30, y = 12, duration = 320 } = {}) => [...els].map((el, i) => anime(el, [{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: 'none' }], { duration, delay: delay + i * step, fill: 'backwards' }));

let messageTimer;
function toast(texte, action) {
  const el = $('#message');
  el.replaceChildren(h('span', null, texte), action ? h('button', { onclick: () => { el.hidden = true; action.run(); } }, action.label) : '');
  const l = $('#lecteur');
  el.className = l.hidden ? '' : l.classList.contains('couche') ? 'tourne' : 'enhaut';
  const neuf = el.hidden;
  el.hidden = false;
  if (neuf) anime(el, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 240 });
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => { anime(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 160 }).onfinish = () => { el.hidden = true; }; }, action ? 8000 : 3400);
}

// ---------- Images ----------

// Les affiches de TMDB existent en plusieurs tailles : on demande la bonne plutôt qu'un original dix fois trop lourd.
const sized = (u, w) => u.replace(/(\/\/image\.tmdb\.org\/t\/p\/)(?:original|w\d+(?:_and_h\d+\w*)?)\//, `$1${w}/`);
// Image qui apparaît une fois prête. Si l'adresse est morte, on essaie les suivantes, puis le titre prend la place.
const nue = (box) => { box.classList.add('nue'); if (box.dataset.nom && !box.querySelector('.epele')) box.append(h('span', { class: 'epele' }, box.dataset.nom)); };
function picture(box, src, size, ...secours) {
  const essais = [...new Set([src && sized(src, size), src, ...secours].filter(Boolean))];
  if (!essais.length) { nue(box); return null; }
  const im = h('img', { alt: '', decoding: 'async', draggable: 'false', loading: 'lazy' });
  let k = 0;
  im.addEventListener('load', () => im.classList.add('la'));
  im.addEventListener('error', () => { if (++k < essais.length) im.src = essais[k]; else { im.remove(); nue(box); } });
  im.src = essais[0];
  if (im.complete && im.naturalWidth) im.classList.add('la', 'net');
  box.append(im);
  return im;
}

// Affiche d'un rayon ou d'une grille : décodée à l'avance, hors du fil de l'écran, elle n'entre dans la page qu'une fois prête.
// Six à la fois : pendant un lancer rapide, iOS en décoderait sinon des centaines, déjà dépassées. Rend de quoi abandonner.
const Affiches = {
  MAX: 6, file: new Set(), encours: 0, retenu: false, y: 0, t: -1e4, timer: 0,
  // Le fondu d'arrivée coûte un calque par affiche : il ne joue que page immobile. Pendant un défilement, elles arrivent hors de l'écran.
  get immobile() { return performance.now() - this.t > 200; },
  // Défilement lancé très vite : rien n'est lisible, on attend qu'il ralentisse pour charger ce qui restera à l'écran.
  defile(y) {
    const t = performance.now(), v = Math.abs(y - this.y) / Math.max(8, t - this.t);
    this.y = y; this.t = t;
    this.retenu = v > 3.2 && v < 60;
    clearTimeout(this.timer);
    if (this.retenu) this.timer = setTimeout(() => { this.retenu = false; this.suite(); }, 90); else this.suite();
  },
  suite() {
    while (!this.retenu && this.encours < this.MAX && this.file.size) {
      const [charger] = this.file;
      this.file.delete(charger);
      this.encours++;
      charger().finally(() => { this.encours--; this.suite(); });
    }
  },
};
function affiche(box, src, size) {
  const essais = [...new Set([src && sized(src, size), src].filter(Boolean))];
  if (!essais.length) { nue(box); return () => {}; }
  let im = null, lacher = null, fin = false;
  const charger = async () => {
    const laisse = new Promise((ok) => { lacher = ok; }); // abandon, ou serveur d'images muet : la place dans la file se libère
    for (const u of essais) {
      im = h('img', { alt: '', draggable: 'false' });
      im.src = u;
      const garde = setTimeout(lacher, 12000);
      const image = im, pret = image.decode().then(() => true, () => image.complete && image.naturalWidth > 0);
      pret.then((ok) => { if (ok && !fin) { fin = true; box.append(image); if (Affiches.immobile) anime(image, [{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' }); } });
      const ok = await Promise.race([pret, laisse]);
      clearTimeout(garde);
      if (fin || ok === undefined) return;
    }
    fin = true;
    nue(box);
  };
  Affiches.file.add(charger);
  Affiches.suite();
  return () => { if (fin) return; fin = true; Affiches.file.delete(charger); if (im) im.removeAttribute('src'); if (lacher) lacher(); };
}

// Couleur de nuit : une teinte franche prise dans l'affiche, assombrie juste assez pour que le texte blanc reste lisible.
const Teintes = {
  map: new Map(store.get('teintes', [])), busy: new Map(), timer: 0,
  known(u) { return (u && this.map.get(u)) || ''; },
  of(u) {
    if (!u) return Promise.resolve('');
    if (this.map.has(u)) return Promise.resolve(this.map.get(u));
    if (!this.busy.has(u)) this.busy.set(u, this.read(u).catch(() => '').then((c) => {
      this.busy.delete(u);
      if (!c) return '';
      this.map.set(u, c);
      clearTimeout(this.timer);
      this.timer = setTimeout(() => store.set('teintes', [...this.map].slice(-400)), 2000);
      return c;
    }));
    return this.busy.get(u);
  },
  async read(u) {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.src = sized(u, 'w154');
    await im.decode();
    if (!this.ctx) { const c = document.createElement('canvas'); c.width = 40; c.height = 60; this.ctx = c.getContext('2d', { willReadFrequently: true }); }
    this.ctx.drawImage(im, 0, 0, 40, 60);
    return this.night(this.ctx.getImageData(0, 0, 40, 60).data);
  },
  night(d) {
    const bins = Array.from({ length: 20 }, () => ({ w: 0, px: [] }));
    let total = 0;
    for (let i = 0; i < 2400; i++) {
      const r = d[4 * i] / 255, g = d[4 * i + 1] / 255, b = d[4 * i + 2] / 255;
      const max = Math.max(r, g, b), min = Math.min(r, g, b), c = max - min, l = (max + min) / 2;
      if (l < 0.1 || l > 0.9 || c < 0.13 || c / (1 - Math.abs(2 * l - 1)) < 0.22) continue;
      const x = i % 40, y = (i / 40) | 0;
      const w = c * (x < 4 || x > 35 || y < 5 || y > 54 ? 1.6 : 1);
      const bin = bins[Math.floor(this.hue(r, g, b, max, c) * 20 + 0.5) % 20];
      bin.w += w; total += w;
      bin.px.push([c, r, g, b]);
    }
    if (!total) return '#1c1c21';
    const order = bins.map((b, k) => [b.w, k]).sort((a, b) => b[0] - a[0]);
    // Un jaune assombri vire au moutarde : on lui préfère une autre couleur de l'affiche, sinon presque un gris.
    const good = order.find(([w, k]) => (k < 2 || k > 4) && w > total * 0.1);
    const px = bins[(good || order[0])[1]].px.sort((a, b) => b[0] - a[0]);
    const keep = px.slice(0, Math.max(6, px.length >> 1));
    const [r, g, b] = [1, 2, 3].map((i) => keep.reduce((a, p) => a + p[i], 0) / keep.length);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), c = max - min, l0 = (max + min) / 2;
    const hue = this.hue(r, g, b, max, c), s = good ? Math.min(0.6, c / (1 - Math.abs(2 * l0 - 1))) : 0.16;
    for (let l = 0.3; ; l -= 0.005) {
      const rgb = this.rgb(hue, s, l);
      const lum = rgb.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      if (0.2126 * lum[0] + 0.7152 * lum[1] + 0.0722 * lum[2] <= 0.05) return '#' + rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
    }
  },
  hue(r, g, b, max, c) { const h6 = max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4; return c ? h6 / 6 : 0; },
  rgb(hue, s, l) { const a = s * Math.min(l, 1 - l); return [0, 8, 4].map((n) => { const k = (n + hue * 12) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }); },
};
