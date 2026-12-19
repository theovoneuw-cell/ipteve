'use strict';
/* Ouvre les fichiers MKV et MP4 et en sort, dans l'ordre, les images, le son et les sous-titres, sans rien décoder.
   « src » fournit les octets : vue(pos, n) tout de suite ou null, lire(pos, n) en attendant s'il le faut. */

const LATIN = (b) => String.fromCharCode(...b);
const UTF8 = new TextDecoder();
const texte = (b) => UTF8.decode(b).replace(/\0+$/, '');
const entier = (b) => { let v = 0; for (const x of b) v = v * 256 + x; return v; };
const flottant = (b) => { const d = new DataView(b.buffer, b.byteOffset, b.byteLength); return b.length === 4 ? d.getFloat32(0) : b.length === 8 ? d.getFloat64(0) : 0; };

// Ce que l'iPhone ne sait pas lire garde un nom, pour pouvoir le dire.
const NOMS_CODECS = { A_DTS: 'DTS', A_TRUEHD: 'Dolby TrueHD', A_MLP: 'Dolby TrueHD', 'A_MPEG/L2': 'MP2', A_VORBIS: 'Vorbis', V_MPEG2: 'MPEG-2', 'V_MPEG4/ISO/ASP': 'MPEG-4 (DivX)', 'V_MS/VFW/FOURCC': 'un ancien format vidéo', V_VP8: 'VP8', V_VP9: 'VP9', V_AV1: 'AV1',
  'dts-': 'DTS', dtsc: 'DTS', dtse: 'DTS', dtsh: 'DTS', dtsl: 'DTS', mlpa: 'Dolby TrueHD', mp4v: 'MPEG-4 (DivX)' };

// ---------- MKV ----------

const vint = (x) => (x ? Math.clz32(x) - 23 : 0); // longueur d'un nombre EBML d'après son premier octet
function* enfants(b) {
  let p = 0;
  while (p < b.length) {
    const li = vint(b[p]);
    if (!li || li > 4 || p + li >= b.length) return;
    const id = entier(b.subarray(p, p + li)), ls = vint(b[p + li]);
    if (!ls || p + li + ls > b.length) return;
    let t = b[p + li] & (0xff >> ls);
    for (let k = 1; k < ls; k++) t = t * 256 + b[p + li + k];
    const d = p + li + ls;
    yield [id, b.subarray(d, Math.min(b.length, d + t))];
    p = d + t;
  }
}

class Mkv {
  constructor(src) { this.src = src; this.echelle = 1e6; this.duree = 0; this.pistes = []; this.cues = null; this.posCues = 0; this.file = []; this.tc = 0; this.pos = 0; this.choix = new Map(); this.morceaux = []; }

  async tete(p) {
    const e = this.src.vue(p, 12) || await this.src.lire(p, 12);
    if (e.length < 2) return null;
    const li = vint(e[0]);
    if (!li || li > 4 || e.length < li + 1) return { mauvais: true };
    const ls = vint(e[li]);
    if (!ls || e.length < li + ls) return { mauvais: true };
    let t = e[li] & (0xff >> ls), uns = t === (0xff >> ls);
    for (let k = 1; k < ls; k++) { t = t * 256 + e[li + k]; uns = uns && e[li + k] === 0xff; }
    return { id: entier(e.subarray(0, li)), d: p + li + ls, t: uns ? -1 : t };
  }

  async ouvrir() {
    let e = await this.tete(0);
    if (!e || e.id !== 0x1a45dfa3) throw Object.assign(new Error('format'), { format: 'inconnu' });
    e = await this.tete(e.d + e.t);
    while (e && e.id !== 0x18538067) { if (e.mauvais || e.t < 0) throw new Error('format'); e = await this.tete(e.d + e.t); }
    if (!e) throw new Error('format');
    this.racine = e.d;
    if (e.t > 0) { this.fin = e.d + e.t; if (!this.src.total) this.src.total = this.fin; }
    const ou = {};
    for (let p = e.d; ;) {
      const x = await this.tete(p);
      if (!x || x.mauvais) throw new Error('format');
      if (x.id === 0x1f43b675) { this.premier = p; break; }
      if (x.id === 0x114d9b74) { for (const [k, b] of enfants(await this.src.lire(x.d, x.t))) if (k === 0x4dbb) { let id = 0, q = -1; for (const [c, v] of enfants(b)) { if (c === 0x53ab) id = entier(v); if (c === 0x53ac) q = entier(v); } if (q >= 0 && !(id in ou)) ou[id] = e.d + q; } }
      else if (x.id === 0x1549a966) this.lireInfos(await this.src.lire(x.d, x.t));
      else if (x.id === 0x1654ae6b) this.lirePistes(await this.src.lire(x.d, x.t));
      else if (x.id === 0x1c53bb6b) { this.lireCues(await this.src.lire(x.d, x.t)); }
      if (x.t < 0) throw new Error('format');
      p = x.d + x.t;
    }
    this.posCues = ou[0x1c53bb6b] || 0;
    if (!this.pistes.length && ou[0x1654ae6b]) { const x = await this.tete(ou[0x1654ae6b]); this.lirePistes(await this.src.lire(x.d, x.t)); }
    if (!this.duree && ou[0x1549a966]) { const x = await this.tete(ou[0x1549a966]); this.lireInfos(await this.src.lire(x.d, x.t)); }
    if (this.premier < 3e6) this.morceaux.push({ pos: 0, buf: await this.src.lire(0, this.premier + 16) });
    this.pos = this.premier;
    return { duree: this.duree, pistes: this.pistes };
  }
  lireInfos(b) {
    let d = 0;
    for (const [id, v] of enfants(b)) { if (id === 0x2ad7b1) this.echelle = entier(v) || 1e6; if (id === 0x4489) d = flottant(v); }
    this.duree = d * this.echelle / 1e9;
  }
  lirePistes(b) {
    for (const [id, e] of enfants(b)) {
      if (id !== 0xae) continue;
      const p = { id: 0, type: '', langue: 'eng', nom: '', defaut: true, force: false, config: null, codecId: '' };
      let type = 0, bcp = '';
      for (const [k, v] of enfants(e)) {
        if (k === 0xd7) p.id = entier(v); else if (k === 0x83) type = entier(v); else if (k === 0x86) p.codecId = texte(v); else if (k === 0x63a2) p.config = v.slice();
        else if (k === 0x22b59c) p.langue = texte(v); else if (k === 0x22b59d) bcp = texte(v); else if (k === 0x536e) p.nom = texte(v);
        else if (k === 0x88) p.defaut = entier(v) === 1; else if (k === 0x55aa) p.force = entier(v) === 1; else if (k === 0x23e383) p.dureeImage = entier(v) / 1e9; else if (k === 0x56aa) p.retard = entier(v) / 1e9;
        else if (k === 0xe0) { for (const [c, w] of enfants(v)) { if (c === 0xb0) p.l = entier(w); if (c === 0xba) p.h = entier(w); if (c === 0x54b0) p.dl = entier(w); if (c === 0x54ba) p.dh = entier(w); if (c === 0x54b2) p.du = entier(w); if (c === 0x55b0) { p.couleur = { matrice: 2, transfert: 2, primaires: 2, plage: 0 }; for (const [f, g] of enfants(w)) { if (f === 0x55b1) p.couleur.matrice = entier(g); if (f === 0x55b9) p.couleur.plage = entier(g); if (f === 0x55ba) p.couleur.transfert = entier(g); if (f === 0x55bb) p.couleur.primaires = entier(g); } } } }
        else if (k === 0xe1) { for (const [c, w] of enfants(v)) { if (c === 0xb5) p.freq = Math.round(flottant(w)); if (c === 0x9f) p.canaux = entier(w); } }
        else if (k === 0x6d80) { for (const [, enc] of enfants(v)) for (const [c, w] of enfants(enc)) { if (c === 0x5034) { p.zip = 0; for (const [f, g] of enfants(w)) { if (f === 0x4254) p.zip = entier(g); if (f === 0x4255) p.entete = g.slice(); } } if (c === 0x5035) p.chiffre = true; } }
      }
      if (bcp) p.langue = bcp;
      p.type = type === 1 ? 'video' : type === 2 ? 'audio' : type === 0x11 ? 'texte' : '';
      const c = p.codecId;
      p.codec = c === 'V_MPEG4/ISO/AVC' ? 'avc1' : c === 'V_MPEGH/ISO/HEVC' ? 'hvc1' : c === 'V_AV1' ? 'av01' : c.startsWith('A_AAC') ? 'mp4a' : c.startsWith('A_AC3') ? 'ac-3' : c === 'A_EAC3' ? 'ec-3' : c === 'A_MPEG/L3' ? 'mp3' : c === 'A_OPUS' ? 'Opus' : c === 'A_FLAC' ? 'fLaC'
        : c === 'S_TEXT/UTF8' || c === 'S_TEXT/ASCII' ? 'srt' : c === 'S_TEXT/ASS' || c === 'S_TEXT/SSA' || c === 'S_ASS' || c === 'S_SSA' ? 'ass' : c === 'S_TEXT/WEBVTT' || c.startsWith('D_WEBVTT') ? 'vtt' : '';
      p.nomCodec = NOMS_CODECS[c] || NOMS_CODECS[c.split('/')[0]] || c.replace(/^[AVS]_/, '');
      if ((p.codec === 'avc1' || p.codec === 'hvc1') && !p.config) p.codec = '';
      p.freq = p.freq || 48000; p.canaux = p.canaux || 2; p.dureeImage = p.dureeImage || 0;
      if (p.type) this.pistes.push(p);
    }
  }
  lireCues(b) {
    const video = this.pistes.find((p) => p.type === 'video'), t = [], o = [], t2 = [], o2 = [];
    for (const [id, c] of enfants(b)) {
      if (id !== 0xbb) continue;
      let temps = 0;
      for (const [k, v] of enfants(c)) {
        if (k === 0xb3) temps = entier(v);
        if (k === 0xb7) { let piste = 0, pos = -1; for (const [f, g] of enfants(v)) { if (f === 0xf7) piste = entier(g); if (f === 0xf1) pos = entier(g); } if (pos >= 0) { if (!video || piste === video.id) { t.push(temps); o.push(pos); } else { t2.push(temps); o2.push(pos); } } }
      }
    }
    const [tt, oo] = t.length ? [t, o] : [t2, o2];
    if (tt.length) this.cues = { t: Float64Array.from(tt), o: Float64Array.from(oo) };
  }
  async index() {
    if (this.cues || !this.posCues) return this.cues;
    const x = await this.tete(this.posCues);
    if (x && x.id === 0x1c53bb6b && x.t > 0 && x.t < 4e7) {
      const b = await this.src.lire(x.d, x.t);
      if (b.length === x.t) { this.lireCues(b); if (x.t < 4e6) this.morceaux.push({ pos: this.posCues, buf: await this.src.lire(this.posCues, x.d - this.posCues + x.t) }); }
    }
    this.posCues = 0;
    return this.cues;
  }

  choisir(ids) { this.choix = new Map(this.pistes.filter((p) => ids.has(p.id)).map((p) => [p.id, p])); }

  async placer(t) {
    this.file = []; this.tc = 0;
    const cible = t * 1e9 / this.echelle, c = t > 0.5 ? await this.index() : null;
    if (t <= 0.5) { this.pos = this.premier; return; }
    if (c) {
      let a = 0, z = c.t.length;
      while (a < z) { const m = (a + z) >> 1; if (c.t[m] <= cible) a = m + 1; else z = m; }
      this.pos = a ? this.racine + c.o[a - 1] : this.premier;
      return;
    }
    await this.chercher(cible);
  }
  // Fichier sans index : on vise au débit moyen, puis on corrige d'après l'heure trouvée.
  async chercher(cible) {
    const fin = this.src.total, duree = this.duree * 1e9 / this.echelle;
    this.pos = this.premier;
    if (!fin || !duree) return;
    let a = this.premier, ta = 0, z = fin, tz = duree, p = a;
    for (let k = 0; k < 7; k++) {
      const marge = 8 * 1e9 / this.echelle;
      p = Math.max(this.premier, Math.floor(a + (z - a) * Math.max(0, cible - marge - ta) / Math.max(1, tz - ta)));
      const q = await this.grappe(p, Math.min(z, p + 6e7));
      if (q < 0) { z = p; tz = Math.max(ta, cible - marge); continue; }
      const x = await this.tete(q), y = await this.tete(x.d), tc = y && y.id === 0xe7 ? entier(await this.src.lire(y.d, y.t)) : 0;
      if (tc <= cible) { a = q; ta = tc; this.pos = q; if (cible - tc < 15 * 1e9 / this.echelle) return; } else { z = p; tz = tc; }
      if (z - a < 4e6) return;
    }
  }
  async grappe(p, fin) {
    while (p < fin) {
      const b = await this.src.lire(p, 1 << 18);
      for (let i = 0; i + 4 <= b.length; i++) if (b[i] === 0x1f && b[i + 1] === 0x43 && b[i + 2] === 0xb6 && b[i + 3] === 0x75) return p + i;
      if (b.length < 1 << 18) return -1;
      p += b.length - 3;
    }
    return -1;
  }

  async suivant() {
    for (;;) {
      if (this.file.length) return this.file.shift();
      if (this.fin && this.pos >= this.fin) return null;
      const e = await this.tete(this.pos);
      if (!e) return null;
      if (e.mauvais || (e.t < 0 && e.id !== 0x1f43b675 && e.id !== 0x18538067) || e.t > 2e9) { const q = await this.grappe(this.pos + 1, this.pos + 3e8); if (q < 0) return null; this.pos = q; continue; }
      if (e.id === 0x1f43b675 || e.id === 0x18538067) { this.pos = e.d; continue; }
      if (e.id === 0xe7) { this.tc = entier(this.src.vue(e.d, e.t) || await this.src.lire(e.d, e.t)); this.pos = e.d + e.t; continue; }
      if (e.id === 0xa3 || e.id === 0xa0) {
        this.pos = e.d + e.t;
        if (e.id === 0xa3) {
          const n = this.src.vue(e.d, 4) || await this.src.lire(e.d, 4);
          if (n.length < 4) return null;
          const ln = vint(n[0]), piste = ln === 1 ? n[0] & 0x7f : ((n[0] & 0x3f) << 8) | n[1];
          if (!this.choix.has(piste)) continue;
        }
        const b = this.src.vue(e.d, e.t) || await this.src.lire(e.d, e.t);
        if (b.length < e.t) return null; // fichier coupé
        if (e.id === 0xa3) await this.bloc(b, (b[vint(b[0]) + 2] & 0x80) !== 0, 0);
        else {
          let bloc = null, duree = 0, ref = false;
          for (const [k, v] of enfants(b)) { if (k === 0xa1) bloc = v; if (k === 0x9b) duree = entier(v); if (k === 0xfb) ref = true; }
          if (bloc) await this.bloc(bloc, !ref, duree * this.echelle / 1e9);
        }
        continue;
      }
      this.pos = e.d + e.t;
    }
  }
  async bloc(b, cle, duree) {
    const ln = vint(b[0]);
    if (!ln || ln > 2) return;
    const piste = this.choix.get(ln === 1 ? b[0] & 0x7f : ((b[0] & 0x3f) << 8) | b[1]);
    if (!piste) return;
    const rel = ((b[ln] << 8) | b[ln + 1]) << 16 >> 16, lacet = (b[ln + 2] >> 1) & 3, t = (this.tc + rel) * this.echelle / 1e9 - (piste.retard || 0);
    let p = ln + 3, morceaux = [];
    if (!lacet) morceaux = [b.subarray(p)];
    else {
      const n = b[p++] + 1, tailles = [];
      if (lacet === 2) { const k = (b.length - p) / n; for (let i = 0; i < n; i++) tailles.push(k); }
      else if (lacet === 1) { let reste = 0; for (let i = 0; i < n - 1; i++) { let s = 0, x; do { x = b[p++]; s += x; } while (x === 255); tailles.push(s); reste += s; } tailles.push(b.length - p - reste); }
      else {
        let s = 0, reste = 0;
        for (let i = 0; i < n - 1; i++) { const l = vint(b[p]); let v = b[p] & (0xff >> l); for (let k = 1; k < l; k++) v = v * 256 + b[p + k]; s = i ? s + v - (2 ** (7 * l - 1) - 1) : v; p += l; tailles.push(s); reste += s; }
        tailles.push(b.length - p - reste);
      }
      for (const s of tailles) { morceaux.push(b.subarray(p, p + s)); p += s; }
    }
    for (let i = 0; i < morceaux.length; i++) {
      let d = morceaux[i];
      if (piste.zip === 3 && piste.entete) { const x = new Uint8Array(piste.entete.length + d.length); x.set(piste.entete); x.set(d, piste.entete.length); d = x; }
      else if (piste.zip === 0) d = new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
      this.file.push({ piste, t, cle, data: d, duree, suite: i > 0 });
    }
  }
}

// ---------- MP4 ----------

function* boites(b, p = 0) {
  while (p + 8 <= b.length) {
    const d = new DataView(b.buffer, b.byteOffset + p);
    let t = d.getUint32(0), k = 8;
    const nom = LATIN(b.subarray(p + 4, p + 8));
    if (t === 1) { t = d.getUint32(8) * 2 ** 32 + d.getUint32(12); k = 16; } else if (t === 0) t = b.length - p;
    if (t < k) return;
    yield [nom, b.subarray(p + k, Math.min(b.length, p + t)), b.subarray(p, Math.min(b.length, p + t))];
    p += t;
  }
}
const trouver = (b, ...chemin) => { for (const n of chemin) { let x = null; for (const [nom, d] of boites(b)) if (nom === n) { x = d; break; } if (!x) return null; b = x; } return b; };
const u32 = (b, p) => (b[p] * 2 ** 24) + ((b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]);

class Mp4 {
  constructor(src) { this.src = src; this.pistes = []; this.duree = 0; this.choix = []; this.morceaux = []; }
  async ouvrir() {
    let p = 0, moov = null, fin = 0;
    for (let k = 0; k < 64 && !moov; k++) {
      const e = await this.src.lire(p, 16);
      if (e.length < 8) break;
      let t = u32(e, 0);
      const nom = LATIN(e.subarray(4, 8));
      if (!k && !/^(ftyp|moov|free|skip|wide|mdat|styp)$/.test(nom)) throw Object.assign(new Error('format'), { format: 'inconnu' });
      if (t === 1) t = u32(e, 8) * 2 ** 32 + u32(e, 12);
      if (nom === 'moov') { const tout = await this.src.lire(p, t); if (tout.length < t) break; moov = tout.subarray(8); if (t < 4e6) this.morceaux.push({ pos: 0, buf: await this.src.lire(0, 32) }, { pos: p, buf: tout }); }
      if (t < 8) break;
      p += t; fin = p;
    }
    if (!moov) throw new Error('format');
    if (trouver(moov, 'mvex')) throw Object.assign(new Error('format'), { format: 'fragments' });
    const mvhd = trouver(moov, 'mvhd'), v1 = mvhd[0] === 1, ech = u32(mvhd, v1 ? 20 : 12);
    this.duree = (v1 ? u32(mvhd, 24) * 2 ** 32 + u32(mvhd, 28) : u32(mvhd, 16)) / ech;
    for (const [nom, trak] of boites(moov)) if (nom === 'trak') this.lirePiste(trak, ech);
    if (!this.duree) this.duree = Math.max(0, ...this.pistes.map((x) => x.fin));
    if (!this.src.total) this.src.total = Math.max(fin, ...this.pistes.map((x) => (x.n ? x.ou[x.n - 1] + x.taille[x.n - 1] : 0)));
    return { duree: this.duree, pistes: this.pistes };
  }
  lirePiste(trak, echMvhd) {
    const mdia = trouver(trak, 'mdia'), stbl = mdia && trouver(mdia, 'minf', 'stbl');
    if (!stbl) return;
    const genre = LATIN(trouver(mdia, 'hdlr').subarray(8, 12)), mdhd = trouver(mdia, 'mdhd'), tkhd = trouver(trak, 'tkhd'), stsd = trouver(stbl, 'stsd');
    const type = genre === 'vide' ? 'video' : genre === 'soun' ? 'audio' : /^(sbtl|text|subt)$/.test(genre) ? 'texte' : '';
    if (!type || !stsd) return;
    const v = mdhd[0] === 1, ech = u32(mdhd, v ? 20 : 12), lg = (mdhd[v ? 32 : 20] << 8) | mdhd[v ? 33 : 21];
    const [entree] = [...boites(stsd.subarray(8))].map(([nom, , tout]) => ({ nom, tout }));
    if (!entree) return;
    const p = { id: u32(tkhd, tkhd[0] === 1 ? 20 : 12), type, ech, nom: '', defaut: (tkhd[3] & 1) === 1, force: false, codecId: entree.nom, entree: entree.tout.slice(),
      langue: lg ? String.fromCharCode(((lg >> 10) & 31) + 96, ((lg >> 5) & 31) + 96, (lg & 31) + 96) : 'und', nomCodec: NOMS_CODECS[entree.nom] || entree.nom };
    if (type === 'video') {
      p.l = (entree.tout[32] << 8) | entree.tout[33]; p.h = (entree.tout[34] << 8) | entree.tout[35];
      for (const [nom, d] of boites(entree.tout, 86)) { if (nom === 'avcC') { p.codec = 'avc1'; p.config = d.slice(); } if (nom === 'hvcC') { p.codec = 'hvc1'; p.config = d.slice(); } if (nom === 'av1C') { p.codec = 'av01'; p.config = d.slice(); } }
      if (p.codec === 'hvc1') p.entree.set([0x68, 0x76, 0x63, 0x31], 4); // « hev1 » → « hvc1 », le seul nom sûr chez Apple
    } else if (type === 'audio') {
      p.canaux = (entree.tout[24] << 8) | entree.tout[25]; p.freq = (entree.tout[32] << 8) | entree.tout[33];
      p.codec = entree.nom === 'mp4a' ? 'mp4a' : entree.nom === 'ac-3' ? 'ac-3' : entree.nom === 'ec-3' ? 'ec-3' : entree.nom === 'Opus' || entree.nom === 'fLaC' ? entree.nom : '';
      const v1s = (entree.tout[16] << 8) | entree.tout[17];
      if (p.codec === 'mp4a' && !v1s) { const es = [...boites(entree.tout, 36)].find(([n]) => n === 'esds'); p.objet = es ? this.objet(es[1]) : null; if (p.objet && (p.objet.type === 0x6b || p.objet.type === 0x69)) p.codec = 'mp3'; if (p.objet) p.config = p.objet.asc; }
    } else p.codec = entree.nom === 'tx3g' ? 'tx3g' : '';

    // Décalage de montage : un départ différé ou un début coupé.
    let decal = 0;
    const elst = trouver(trak, 'edts', 'elst');
    if (elst) { const n = u32(elst, 4), w = elst[0] === 1; for (let i = 0, q = 8; i < n; i++, q += w ? 20 : 12) { const dur = w ? u32(elst, q) * 2 ** 32 + u32(elst, q + 4) : u32(elst, q), m = w ? u32(elst, q + 12) : u32(elst, q + 4); if (m === 0xffffffff) decal += dur / echMvhd; else { decal -= m / ech; break; } } }
    p.decal = decal;

    const stts = trouver(stbl, 'stts'), ctts = trouver(stbl, 'ctts'), stsc = trouver(stbl, 'stsc'), stsz = trouver(stbl, 'stsz'), stco = trouver(stbl, 'stco'), co64 = trouver(stbl, 'co64'), stss = trouver(stbl, 'stss');
    const fixe = u32(stsz, 4), n = u32(stsz, 8);
    const taille = new Uint32Array(n), ou = new Float64Array(n), dts = new Float64Array(n), cto = ctts ? new Int32Array(n) : null;
    for (let i = 0; i < n; i++) taille[i] = fixe || u32(stsz, 12 + 4 * i);
    for (let i = 0, k = 0, t = 0, m = u32(stts, 4); i < m; i++) { const c = u32(stts, 8 + 8 * i), d = u32(stts, 12 + 8 * i); for (let j = 0; j < c && k < n; j++) { dts[k++] = t; t += d; } p.fin = t / ech; }
    if (cto) for (let i = 0, k = 0, m = u32(ctts, 4); i < m; i++) { const c = u32(ctts, 8 + 8 * i), d = u32(ctts, 12 + 8 * i) | 0; for (let j = 0; j < c && k < n; j++) cto[k++] = d; }
    const blocs = u32(stco || co64, 4), m = u32(stsc, 4);
    for (let i = 0, k = 0; i < m; i++) {
      const de = u32(stsc, 8 + 12 * i), par = u32(stsc, 12 + 12 * i), a = i + 1 < m ? u32(stsc, 20 + 12 * i) : blocs + 1;
      for (let c = de; c < a && k < n; c++) { let o = stco ? u32(stco, 4 + 4 * c) : u32(co64, 8 * c) * 2 ** 32 + u32(co64, 8 * c + 4); for (let j = 0; j < par && k < n; j++) { ou[k] = o; o += taille[k++]; } }
    }
    let cles = null;
    if (stss) { cles = new Uint8Array(n); for (let i = 0, c = u32(stss, 4); i < c; i++) cles[u32(stss, 8 + 4 * i) - 1] = 1; }
    Object.assign(p, { n, taille, ou, dts, cto, cles, k: 0 });
    if (n) this.pistes.push(p);
  }
  objet(b) {
    let p = 4;
    const lire = () => { const tag = b[p++]; let l = 0, x; do { x = b[p++]; l = (l << 7) | (x & 127); } while (x & 128); return [tag, l]; };
    const [t3] = lire(); if (t3 !== 3) return null;
    p += 2; const f = b[p++]; if (f & 128) p += 2; if (f & 64) p += 1 + b[p]; if (f & 32) p += 2;
    const [t4] = lire(); if (t4 !== 4) return null;
    const type = b[p]; p += 13;
    const [t5, l5] = lire();
    return { type, asc: t5 === 5 ? b.slice(p, p + l5) : null };
  }
  index() { return Promise.resolve(true); }
  choisir(ids) { this.choix = this.pistes.filter((p) => ids.has(p.id)); }
  temps(p, k) { return (p.dts[k] + (p.cto ? p.cto[k] : 0)) / p.ech + p.decal; }
  async placer(t) {
    const video = this.choix.find((p) => p.type === 'video');
    let debut = t;
    for (const p of [video, ...this.choix.filter((x) => x !== video)]) {
      if (!p) continue;
      let a = 0, z = p.n;
      while (a < z) { const m = (a + z) >> 1; if (p.dts[m] / p.ech + p.decal <= (p === video ? t : debut)) a = m + 1; else z = m; }
      let k = Math.max(0, a - 1);
      if (p === video) { while (k > 0 && p.cles && !(p.cles[k] && this.temps(p, k) <= t + 0.001)) k--; debut = this.temps(p, k); }
      p.k = k;
    }
  }
  async suivant() {
    let p = null;
    for (const x of this.choix) if (x.k < x.n && (!p || x.ou[x.k] < p.ou[p.k])) p = x;
    if (!p) return null;
    const k = p.k++, data = this.src.vue(p.ou[k], p.taille[k]) || await this.src.lire(p.ou[k], p.taille[k]);
    if (data.length < p.taille[k]) return null;
    const suite = k + 1 < p.n ? (p.dts[k + 1] - p.dts[k]) / p.ech : 0;
    return { piste: p, t: this.temps(p, k), dts: p.dts[k] / p.ech + p.decal, cle: !p.cles || p.cles[k] === 1, data, duree: suite };
  }
}

// ---------- Sous-titres ----------

const nettoyer = (s) => s.replace(/\{[^}]*\}/g, '').replace(/<\/?(?:font|c|v|lang|ruby|rt|b|u|i|s)[^>]*>/gi, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').trim();
function sousTitre(codec, data) {
  if (codec === 'tx3g') { const n = (data[0] << 8) | data[1]; return nettoyer(UTF8.decode(data.subarray(2, 2 + n))); }
  let s = UTF8.decode(data);
  if (codec === 'ass') s = s.split(',').slice(8).join(',').replace(/\\N|\\n/g, '\n').replace(/\\h/g, ' ');
  return nettoyer(s);
}

async function ouvrirFichier(src) {
  const e = await src.lire(0, 12);
  if (e.length < 12) throw Object.assign(new Error('vide'), { format: 'vide' });
  if (entier(e.subarray(0, 4)) === 0x1a45dfa3) return new Mkv(src);
  const nom = LATIN(e.subarray(4, 8));
  if (/^(ftyp|moov|free|skip|wide|mdat|styp)$/.test(nom)) return new Mp4(src);
  const riff = LATIN(e.subarray(0, 4)) === 'RIFF';
  throw Object.assign(new Error('format'), { format: riff ? 'AVI' : e[0] === 0x47 ? 'ts' : e[0] === 0x3c || e[0] === 0x7b ? 'page' : 'inconnu' });
}

if (typeof module !== 'undefined') module.exports = { Mkv, Mp4, ouvrirFichier, sousTitre };
