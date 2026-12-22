'use strict';
/* Réserve : le film arrive à pleine vitesse et se range dans le téléphone ; la lecture pioche dedans, jamais directement au serveur.
   Un ralentissement ou une coupure ne se voit pas tant qu'il reste de l'avance.
   Une seule connexion à la fois (abonnements à un écran), reprise par plage d'octets.
   « garder » : film téléchargé. Il reste en entier dans le téléphone et se lit ensuite sans toucher à l'abonnement. */

const BLOC = 512 << 10;
const PRES = 4 << 20;             // en dessous, on attend la connexion en cours au lieu d'en rouvrir une
const AVANCE_DISQUE = 1600e6;     // avance maximale quand le téléphone peut la ranger
const PLACE = 1900e6;             // tout ce qu'un film en cours peut occuper : au-delà, le plus loin de la tête s'efface
const DERRIERE = 250e6;           // déjà vu, gardé en dernier ressort
const A_RANGER = 40;              // blocs reçus pas encore rangés : au-delà, on laisse le téléphone souffler
const MUET = 12000;               // serveur silencieux : on rouvre la connexion

function ouvrirBase() {
  return new Promise((ok, non) => {
    const r = indexedDB.open('ipteve-films', 1);
    r.onupgradeneeded = () => { for (const n of ['blocs', 'films', 'entetes']) r.result.createObjectStore(n); };
    r.onsuccess = () => ok(r.result);
    r.onerror = r.onblocked = () => non(r.error);
  });
}
const effacerFilm = (base, cle) => new Promise((ok, non) => {
  const t = base.transaction(['blocs', 'films'], 'readwrite');
  t.objectStore('blocs').delete(IDBKeyRange.bound([cle], [cle, []]));
  t.objectStore('films').delete(cle);
  t.oncomplete = () => ok();
  t.onerror = t.onabort = () => non(t.error);
});

// Tout ce que le téléphone gardait d'un film, en-tête compris.
const oublierFilm = async (cle) => {
  const base = await ouvrirBase();
  try {
    await effacerFilm(base, cle);
    await new Promise((ok, non) => { const t = base.transaction(['entetes'], 'readwrite'); t.objectStore('entetes').delete(cle); t.oncomplete = ok; t.onerror = t.onabort = () => non(t.error); });
  } finally { base.close(); }
};

class Reserve {
  constructor({ url, cle, dire = () => {}, memoire = 96, garder = false }) {
    Object.assign(this, { url, cle, dire, memoire, garder });
    this.mem = new Map();         // numéro de bloc → { buf, plein, garde (rangé sur le disque), n (dernier usage) }
    this.disque = new Set();
    this.extras = [];             // en-tête et index gardés d'une lecture précédente : { pos, buf }
    this.base = null;
    this.total = 0;
    this.plages = null;           // le serveur sait-il reprendre au milieu ? (inconnu au départ)
    this.net = null; this.rappel = null; this.essais = 0; this.souci = null; this.echec = null;
    this.tete = -1;               // bloc en cours de lecture (aucun tant que la lecture n'a pas choisi sa place)
    this.voulu = null;            // bloc que la lecture attend
    this.ecart = null;            // bloc lu à part (l'index, au bout du fichier) : il ne déplace pas la tête
    this.rassasie = false;        // avance pleine : on laisse redescendre avant de rouvrir une connexion
    this.generation = 0;          // change à chaque saut : ce que la lecture attendait avant ne compte plus
    this.reveils = []; this.ferme = false; this.repos = false; this.recuA = 0;
    this.usage = 0; this.recus = []; this.ecrits = []; this.ecrit = false;
    this.tic = setInterval(() => this.battre(), 1000);
  }

  // ----- Rangement dans le téléphone -----

  async preparer() {
    if (typeof indexedDB === 'undefined') return;
    try {
      this.base = await ouvrirBase();
      const [film, entete, tous, noms] = await this.transaction(['films', 'entetes'], 'readonly', (f, e) => [f.get(this.cle), e.get(this.cle), f.getAll(), f.getAllKeys()]);
      if (entete) { this.extras = entete.morceaux; this.total = entete.total || 0; }
      // Un seul film en réserve à la fois ; les films téléchargés, eux, restent.
      for (let i = 0; i < noms.length; i++) if (noms[i] !== this.cle && !tous[i].garder) await effacerFilm(this.base, noms[i]);
      if (film) {
        this.garder = this.garder || film.garder;
        this.total = film.total || this.total;
        if (film.plages) this.plages = true;
        const [cles] = await this.transaction(['blocs'], 'readonly', (b) => [b.getAllKeys(IDBKeyRange.bound([this.cle], [this.cle, []]))]);
        for (const k of cles) this.disque.add(k[1]);
      }
      this.ancien = this.extras.length > 0 || this.disque.size > 0;
      this.noterFilm();
    } catch { this.base = null; }
  }
  transaction(noms, mode, f) {
    return new Promise((ok, non) => {
      const t = this.base.transaction(noms, mode), r = f(...noms.map((n) => t.objectStore(n)));
      t.oncomplete = () => ok(Array.isArray(r) ? r.map((x) => x && x.result) : undefined);
      t.onerror = t.onabort = () => non(t.error || new Error('base'));
    });
  }
  // En-tête et index d'un film : gardés à part, pour reprendre plus tard avec une seule connexion.
  memoriser(morceaux) {
    if (!this.base) return;
    this.transaction(['entetes'], 'readwrite', (e) => {
      e.put({ morceaux: morceaux.map((m) => ({ pos: m.pos, buf: m.buf.slice() })), total: this.total, le: Date.now() }, this.cle);
      const r = e.getAllKeys();
      r.onsuccess = () => { if (r.result.length > 40) for (const k of r.result.slice(0, r.result.length - 40)) if (k !== this.cle) e.delete(k); };
    }).catch(() => {});
  }
  noterFilm() { if (this.base) this.transaction(['films'], 'readwrite', (m) => { m.put({ total: this.total, plages: this.plages, garder: this.garder }, this.cle); }).catch(() => {}); }

  async ranger() {
    if (this.ecrit || !this.base) return;
    this.ecrit = true;
    while (this.ecrits.length && this.base && !this.ferme) {
      const lot = this.ecrits.splice(0, 8);
      try {
        await this.transaction(['blocs'], 'readwrite', (b) => { for (const i of lot) { const m = this.mem.get(i); if (m) b.put(m.buf, [this.cle, i]); } });
        for (const i of lot) { const m = this.mem.get(i); if (m) { m.garde = true; this.disque.add(i); } }
        await this.elaguer();
      } catch {
        // Plus de place : on libère ce qui est déjà vu ; si ça ne suffit pas, la réserve reste en mémoire vive.
        const avant = this.disque.size;
        await this.elaguer(true).catch(() => {});
        if (this.disque.size >= avant) { this.plein = true; if (this.garder) { this.ecrits.unshift(...lot); this.raccrocher(); break; } this.base = null; break; }
        this.ecrits.unshift(...lot);
      }
      this.alleger();
    }
    this.ecrit = false;
  }
  // Ce qui est déjà là reste tant qu'il y a de la place : un saut en arrière ne redemande rien. Sinon, le plus loin derrière la tête part d'abord.
  async elaguer(urgent) {
    if (this.garder) return;
    const t = this.tete, pres = Math.ceil((urgent ? 20e6 : DERRIERE) / BLOC), trop = urgent ? Infinity : this.disque.size - Math.floor(PLACE / BLOC);
    if (trop <= 0) return;
    const loin = [...this.disque].filter((i) => i < t - pres).sort((a, b) => a - b);
    let bout = t; while (urgent && this.complet(bout)) bout++;
    if (urgent || loin.length < trop) loin.push(...[...this.disque].filter((i) => i > (urgent ? bout : t + AVANCE_DISQUE / BLOC)).sort((a, b) => b - a));
    const vieux = urgent ? loin : loin.slice(0, trop);
    if (!vieux.length) return;
    await this.transaction(['blocs'], 'readwrite', (b) => { for (const i of vieux) b.delete([this.cle, i]); });
    for (const i of vieux) this.disque.delete(i);
  }
  // Mémoire vive : on garde les blocs récents et ceux qui ne sont pas encore rangés.
  // Blocs d'une recherche en cours (image clé lue à part) : ils vont servir tout de suite.
  recherche(i) { const e = this.ecart ? this.ecart.i : Date.now() - (this.ecartA || 0) < 3000 ? this.ecartI : -99; return i >= e - 1 && i <= e + 8; }
  alleger() {
    const max = this.base ? this.memoire : this.memoire * 2;
    if (this.mem.size <= max) return;
    const sortables = [...this.mem].filter(([i, m]) => (m.orphelin || ((this.base ? m.garde : i < this.tete - 4 || i > this.tete + max) && !m.encours)) && Math.abs(i - this.tete) > 1 && !this.recherche(i)).sort((a, b) => a[1].n - b[1].n);
    for (const [i] of sortables.slice(0, this.mem.size - max)) this.mem.delete(i);
  }

  // ----- Lecture -----

  // Immédiat : les octets demandés s'ils sont déjà en mémoire d'un seul tenant, sinon null.
  // « apart » : lecture qui ne suit pas le film (index, repérage) ; la tête ne bouge pas.
  vue(pos, n, apart) {
    for (const x of this.extras) if (pos >= x.pos && pos + n <= x.pos + x.buf.length) return x.buf.subarray(pos - x.pos, pos - x.pos + n);
    const i = Math.floor(pos / BLOC), o = pos - i * BLOC, m = this.mem.get(i);
    if (!m || o + n > m.plein) return null;
    m.n = ++this.usage;
    if (!apart) this.avancer(i);
    return m.buf.subarray(o, o + n);
  }
  // Cet endroit du fichier est-il déjà dans le téléphone ?
  present(pos, n = 1) {
    if (this.extras.some((x) => pos >= x.pos && pos + n <= x.pos + x.buf.length)) return true;
    for (let i = Math.floor(pos / BLOC); i <= Math.floor((pos + n - 1) / BLOC); i++) { const m = this.mem.get(i); if (!this.disque.has(i) && !(m && m.plein >= Math.min(BLOC, pos + n - i * BLOC))) return false; }
    return true;
  }
  // Jusqu'où le fichier est là d'un seul tenant, à partir de cet endroit.
  bout(pos) { let i = Math.floor(pos / BLOC); if (!this.present(pos)) return pos; while (this.complet(i)) i++; return Math.min(this.total || Infinity, i * BLOC); }
  // Jusqu'à n octets ; moins seulement à la fin du fichier.
  async lire(pos, n, apart) {
    const v = this.vue(pos, n, apart);
    if (v) return v;
    const out = new Uint8Array(n);
    let p = 0;
    while (p < n) {
      const x = this.extras.find((e) => pos + p >= e.pos && pos + p < e.pos + e.buf.length);
      if (x) { const d = pos + p - x.pos, k = Math.min(n - p, x.buf.length - d); out.set(x.buf.subarray(d, d + k), p); p += k; continue; }
      const i = Math.floor((pos + p) / BLOC), o = pos + p - i * BLOC, m = await this.bloc(i, o, apart);
      if (!m) return out.subarray(0, p);
      const k = Math.min(n - p, m.plein - o);
      out.set(m.buf.subarray(o, o + k), p);
      p += k;
    }
    return out;
  }
  avancer(i) { if (i !== this.tete) { this.tete = i; if (!this.net && !this.rappel) this.planifier(); } }
  // La lecture part ailleurs : on n'attend plus l'ancien endroit.
  changer() { this.generation++; this.voulu = null; this.reveiller(); }
  async bloc(i, o, apart) {
    const g = this.generation;
    if (!apart) this.tete = i;
    for (;;) {
      if (this.ferme) throw new Error('fermé');
      if (!apart && g !== this.generation) throw Object.assign(new Error('changé'), { change: true });
      if (this.echec) throw this.echec;
      if (this.total && i * BLOC + o >= this.total) return null;
      let m = this.mem.get(i);
      if (m && m.plein > o) { m.n = ++this.usage; if (apart) { this.ecart = null; this.ecartA = Date.now(); this.ecartI = i; } else { this.voulu = null; this.avancer(i); } return m; }
      if (this.disque.has(i) && this.base) {
        const [buf] = await this.transaction(['blocs'], 'readonly', (b) => [b.get([this.cle, i])]).catch(() => []);
        if (buf) { m = { buf, plein: buf.length, garde: true, n: ++this.usage }; this.mem.set(i, m); this.alleger(); continue; }
        this.disque.delete(i);
        continue;
      }
      const attendu = apart ? 'ecart' : 'voulu';
      if (!this[attendu] || this[attendu].i !== i) this[attendu] = { i, depuis: Date.now() };
      this.planifier();
      await new Promise((ok) => this.reveils.push(ok));
    }
  }
  // Attend qu'un morceau soit arrivé, sans dépasser un délai.
  async amorcer(pos, n, limite) {
    const fin = Date.now() + limite;
    while (!this.present(pos, n) && this.net && !this.ferme && Date.now() < fin) await new Promise((ok) => { this.reveils.push(ok); setTimeout(ok, 250); });
  }
  // Octets par seconde reçus ces dernières secondes.
  vitesse() { const s = Math.floor(Date.now() / 1000), l = this.recus.filter((x) => x[0] < s); return l.length ? l.reduce((a, x) => a + x[1], 0) / Math.max(1, s - l[0][0]) : 0; }
  reveiller() { const r = this.reveils; this.reveils = []; for (const f of r) f(); }

  // ----- Réseau -----

  complet(i) { const m = this.mem.get(i); return this.disque.has(i) || Boolean(m && !m.encours); }
  get avanceMax() { return this.base ? Math.floor(AVANCE_DISQUE / BLOC) : this.memoire; }
  manquant(de) {
    const max = this.garder && this.base ? (this.total ? Math.ceil(this.total / BLOC) : 1e6) : this.avanceMax;
    for (let i = de; i < de + max; i++) { if (this.total && i * BLOC >= this.total) return null; if (!this.complet(i)) return i; }
    return null;
  }
  // Film gardé : après la fin, on revient chercher les trous laissés par les sauts.
  prochain() { const i = this.manquant(this.tete); return i == null && this.garder && this.total ? this.manquant(0) : i; }
  entier() { return this.total > 0 && this.manquant(0) == null && !this.ecrits.length; }
  planifier() {
    const presse = this.voulu || this.ecart;
    if (this.ferme || this.echec || this.plein || this.repos === 'dormir' || (!presse && (this.repos || this.tete < 0))) return;
    const cible = presse ? presse.i : this.prochain();
    if (cible == null) return;
    // Chaque nouvelle connexion peut être refusée un moment : avance pleine, on la laisse fondre d'un bon tiers avant d'en rouvrir une.
    if (!presse && this.rassasie) { if (cible - this.tete > this.avanceMax * 0.6) return; this.rassasie = false; }
    const r = this.net;
    if (r) {
      if (!presse || this.plages === false) return;
      if (r.i <= cible && (cible - r.i) * BLOC <= PRES) return;
      // Presque au bout du fichier : une réponse finie proprement libère la place plus vite qu'une réponse coupée.
      if (r.ou && this.total - r.ou < 1 << 20) return;
      this.raccrocher();
    } else if (this.rappel) return;
    this.appeler(this.plages === false ? 0 : cible);
  }
  raccrocher() {
    clearTimeout(this.rappel);
    this.rappel = null;
    const r = this.net;
    this.net = null;
    if (!r) return;
    r.mort = true;
    r.ctl.abort();
    // Bloc entamé : gardé en mémoire tel quel (une lecture à part s'en sert), la suite sera reprise depuis son début.
    const m = this.mem.get(r.i);
    if (m && m.encours) m.orphelin = true;
  }

  async appeler(i) {
    const r = this.net = { i, ctl: new AbortController(), dernier: Date.now(), mort: false }, de = i * BLOC;
    let rep;
    try { rep = await fetch(this.url, { headers: { Range: `bytes=${de}-` }, signal: r.ctl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch { if (!r.mort) this.perdu(r, 0); return; }
    if (r.mort) return;
    if (rep.status === 416) { this.total = this.total || de; r.mort = true; this.net = null; r.ctl.abort(); this.reveiller(); return; }
    if (!rep.ok || !rep.body) { this.perdu(r, rep.status || 1); return; }
    if (rep.status === 200 && de > 0) { this.plages = false; r.i = 0; } else if (rep.status === 206) this.plages = true;
    const long = Number(rep.headers.get('content-length')) || 0, debut = r.i * BLOC, entier_ = /\/(\d+)\s*$/.exec(rep.headers.get('content-range') || '');
    if (!this.total && (entier_ || long)) { this.total = entier_ ? Number(entier_[1]) : debut + long; this.noterFilm(); }
    const lecteur = rep.body.getReader();
    let ou = debut;
    try {
      for (;;) {
        const { done, value } = await lecteur.read();
        if (r.mort) return;
        if (done) break;
        r.dernier = this.recuA = Date.now();
        this.essais = 0;
        this.souci = null;
        this.compter(value.length);
        for (let p = 0; p < value.length;) {
          const o = ou - r.i * BLOC, k = Math.min(BLOC - o, value.length - p);
          if (!this.complet(r.i)) {
            let m = this.mem.get(r.i);
            if (!m) { m = { buf: new Uint8Array(BLOC), plein: 0, encours: true, n: ++this.usage }; this.mem.set(r.i, m); }
            m.orphelin = false;
            m.buf.set(value.subarray(p, p + k), o);
            m.plein = o + k;
          }
          p += k; r.ou = ou += k;
          if (o + k === BLOC) { this.finir(r.i); r.i++; }
        }
        this.reveiller();
        // Le réseau va plus vite que le rangement : sans cette attente, la mémoire déborderait et la lecture passerait après.
        while (this.ecrits.length > A_RANGER && this.base && !this.voulu && !this.ecart && !r.mort && !this.ferme) { r.dernier = Date.now(); await new Promise((ok) => setTimeout(ok, 20)); }
        if (r.mort) return;
        // La suite est déjà là, ou l'avance suffit : on rend la connexion.
        if (this.plages && this.complet(r.i) && ou === r.i * BLOC) { this.raccrocher(); this.planifier(); return; }
        // Une recherche (image clé lue à part) vient de servir : elle va sûrement lire la suite, on ne coupe pas encore.
        const cherche = Date.now() - (this.ecartA || 0) < 2000;
        if (this.plages && this.repos && !this.voulu && !this.ecart && !cherche) { this.raccrocher(); return; }
        if (this.plages && !this.voulu && !this.ecart && !cherche && !this.garder && r.i - this.tete > this.avanceMax) { this.rassasie = true; this.raccrocher(); return; }
      }
    } catch { if (!r.mort) this.perdu(r, 0); return; }
    if (this.total && ou < this.total) { this.perdu(r, 0); return; } // coupé en route
    this.total = this.total || ou;
    const m = this.mem.get(r.i);
    if (m && m.encours) { m.buf = m.buf.slice(0, m.plein); this.finir(r.i); }
    r.mort = true;
    this.net = null;
    this.noterFilm();
    this.reveiller();
    this.planifier();
  }
  finir(i) {
    const m = this.mem.get(i);
    if (!m || !m.encours) return;
    m.encours = false;
    if (this.base) { this.ecrits.push(i); this.ranger(); } else this.alleger();
  }
  perdu(r, code) {
    if (this.net !== r) return;
    this.raccrocher();
    this.essais++;
    this.souci = { code, depuis: this.souci ? this.souci.depuis : Date.now(), essais: this.essais };
    if (code === 404 || code === 410) { this.echec = Object.assign(new Error('absent'), { code }); this.reveiller(); return; }
    this.rappel = setTimeout(() => { this.rappel = null; this.planifier(); }, Math.min(3000, 400 + this.essais * 350));
    this.battre();
  }
  compter(n) {
    const s = Math.floor(Date.now() / 1000), d = this.recus[this.recus.length - 1];
    if (d && d[0] === s) d[1] += n; else this.recus.push([s, n]);
    while (this.recus.length && this.recus[0][0] < s - 8) this.recus.shift();
  }
  battre() {
    if (this.ferme) return;
    if (this.net && Date.now() - this.net.dernier > MUET) { this.perdu(this.net, 0); return; }
    this.planifier();
    let i = this.tete; while (this.complet(i)) i++;
    this.dire({ avance: Math.max(0, i - this.tete) * BLOC, vitesse: this.vitesse(), total: this.total, recuA: this.recuA,
      souci: this.souci && !this.repos && { code: this.souci.code, duree: Date.now() - this.souci.depuis }, attend: this.voulu ? Date.now() - this.voulu.depuis : 0, recu: this.disque.size * BLOC, entier: this.entier(), aRanger: this.ecrits.length, plein: Boolean(this.plein) });
  }
  reessayer() { this.echec = null; this.essais = 0; clearTimeout(this.rappel); this.rappel = null; this.planifier(); }

  // Pause longue : la connexion est rendue, sauf si la lecture attend encore quelque chose. « dormir » (appli quittée) : elle est rendue quoi qu'il arrive.
  reposer(oui) {
    this.repos = oui;
    if (!oui) { this.planifier(); return; }
    if (oui !== 'dormir' && this.voulu) return;
    this.raccrocher();
    this.essais = 0; this.souci = null;
  }

  fermer() {
    if (this.ferme) return;
    this.raccrocher();
    this.ferme = true;
    clearInterval(this.tic);
    this.reveiller();
    this.noterFilm();
    const b = this.base;
    if (b) setTimeout(() => b.close(), 500);
    this.mem.clear();
  }
}

if (typeof module !== 'undefined') module.exports = { Reserve, BLOC };
