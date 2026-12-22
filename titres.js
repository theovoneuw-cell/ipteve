'use strict';
/* Noms du fournisseur → noms lisibles.
   « FR - Gone to Ground (2026) VOST » → titre « Gone to Ground », année 2026, version VOST.
   « |FR| ✪ FILMS 2026 » → « Films 2026 ».
   Fonctions pures, sans accès à la page : ce fichier sert aussi dans catalogue.js, qui tourne sur un autre fil. */

const Titres = (() => {
  const LANGUES = {
    FR: 'VF', VF: 'VF', VFF: 'VF', VFI: 'VF', VF2: 'VF', FRENCH: 'VF', TRUEFRENCH: 'VF', VFQ: 'VFQ', QC: 'VFQ',
    MULTI: 'Multi', MULTISUB: 'Multi', MULTISUBS: 'Multi', MULTILANG: 'Multi', MULTIAUDIO: 'Multi',
    VOST: 'VOST', VOSTFR: 'VOST', VOSTFRENCH: 'VOST', SUBFRENCH: 'VOST', STFR: 'VOST', VO: 'VO',
    EN: 'Anglais', ENG: 'Anglais', UK: 'Anglais', US: 'Anglais', USA: 'Anglais', DE: 'Allemand', GER: 'Allemand',
    ES: 'Espagnol', ESP: 'Espagnol', SP: 'Espagnol', LAT: 'Espagnol', IT: 'Italien', ITA: 'Italien',
    PT: 'Portugais', POR: 'Portugais', BR: 'Portugais', NL: 'Néerlandais', AR: 'Arabe', ARA: 'Arabe', ARAB: 'Arabe',
    TR: 'Turc', TUR: 'Turc', PL: 'Polonais', RU: 'Russe', IN: 'Hindi', HI: 'Hindi', HINDI: 'Hindi', JP: 'Japonais', KR: 'Coréen',
    CN: 'Chinois', SE: 'Suédois', SW: 'Suédois', NO: 'Norvégien', DK: 'Danois', FI: 'Finnois', GR: 'Grec', RO: 'Roumain',
    HU: 'Hongrois', CZ: 'Tchèque', AL: 'Albanais', BG: 'Bulgare', HR: 'Croate', RS: 'Serbe', IL: 'Hébreu', IR: 'Persan',
  };
  const PAYS = new Set(['BE', 'CH', 'CA', 'LU', 'MA', 'DZ', 'TN', 'AF', 'AFR', 'EU', 'AU', 'IE', 'AT', 'EXYU', 'YU', 'MK', 'BA', 'SI', 'SK', 'UA', 'GE', 'AM', 'AZ', 'KU', 'PK', 'ID', 'TH', 'VN', 'PH', 'MX']);
  const QUALITES = {
    '4K': '4K', UHD: '4K', '2160P': '4K', '4KL': '4K Light', '4KLIGHT': '4K Light', HDR: '', HDR10: '', DV: '', HEVC: '', H265: '', X265: '', X264: '',
    FHD: '', '1080P': '', HD: '', HDL: '', HDLIGHT: '', '720P': '', SD: '', HQ: '', LQ: '', '3D': '3D', IMAX: 'IMAX',
    CAM: 'CAM', HDCAM: 'CAM', HQCAM: 'CAM', CAMRIP: 'CAM', HDCAMRIP: 'CAM', TS: 'CAM', HDTS: 'CAM', TELESYNC: 'CAM', TC: 'CAM', HDTC: 'CAM', WEB: '', WEBRIP: '', WEBDL: '', BLURAY: '', BDRIP: '', DVDRIP: '', HDRIP: '',
  };
  const PLATEFORMES = new Set(['NF', 'AMZ', 'DSNP', 'D+', 'A+', 'P+', 'HMAX', 'OCS', 'TOP', 'NEW', 'VIP']);
  // Après un deux-points, seuls ces codes sont sûrs : « IT: Chapter Two » est un titre.
  const SURS = new Set(['FR', 'VF', 'VFF', 'VFQ', 'VOST', 'VOSTFR', 'EN', 'MULTI', '4K', 'UHD', 'FHD', 'HD']);

  const cle = (t) => t.toUpperCase().replace(/[^A-Z0-9+]/g, '');
  const estQualite = (k) => Object.prototype.hasOwnProperty.call(QUALITES, k);
  const estLangue = (k) => Object.prototype.hasOwnProperty.call(LANGUES, k);
  const estCode = (k) => estLangue(k) || PAYS.has(k) || estQualite(k) || PLATEFORMES.has(k);
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[^\p{L}\p{N}]+/gu, (m) => (/\s/.test(m) ? ' ' : '')).trim();

  // Codes collés devant le nom : « FR - », « |FR| », « [VOSTFR] », « 4K-FR - », « FR -4KL ».
  function enleverPrefixes(s, note) {
    let vu = false;
    for (let i = 0; i < 5; i++) {
      let m = /^[|[(]\s*([\p{L}\p{N}+ _/-]{1,14}?)\s*[|\])]\s*(?:[-–:|]\s*)?/u.exec(s);
      if (!m) m = /^([A-Za-z0-9+]{2,10}(?:[-_/ ][A-Za-z0-9+]{2,10}){0,2})\s*(?:\|\s*|[-–]\s*(?=\S)|:\s+)/.exec(s);
      if (m) {
        const sep = m[0].slice(m[0].indexOf(m[1]) + m[1].length).trim();
        const bouts = m[1].split(/[-_/ ]+/).filter(Boolean);
        const codes = bouts.map(cle);
        const majuscules = m[1] === m[1].toUpperCase();
        // Un tiret collé (« X-Men », « WALL-E ») n'est pas un séparateur.
        const colle = /^[-–]$/.test(sep) && !/\s[-–]|[-–]\s/.test(m[0]);
        const sur = !sep.startsWith(':') || codes.every((c) => SURS.has(c));
        const dejaLangue = vu && codes.some((c) => estLangue(c) && !['VOST', 'VOSTFR', 'MULTI', 'VF', 'VO'].includes(c));
        if (majuscules && !colle && sur && !dejaLangue && codes.length && codes.every(estCode) && s.length > m[0].length) {
          codes.forEach(note);
          s = s.slice(m[0].length);
          vu = true;
          continue;
        }
      }
      // « FR -4KL Le Labyrinthe » : la qualité suit le premier code, sans séparateur.
      const q = vu && /^([0-9A-Z]{2,8})\s+(?=\S)/.exec(s);
      if (q && estQualite(cle(q[1])) && cle(q[1]) !== 'TS' && cle(q[1]) !== 'WEB' && cle(q[1]) !== 'CAM') { note(cle(q[1])); s = s.slice(q[0].length); continue; }
      break;
    }
    return s;
  }

  const PETITS = new Set('de du des la le les et à a au aux en un une sur dans par pour ou of the and in on to at for or an'.split(' '));
  const ROMAINS = /^(?:i{1,3}|iv|vi{0,3}|ix|xi{0,3})$/i;
  // Titres tout en capitales : « LE SEIGNEUR DES ANNEAUX » → « Le Seigneur des Anneaux ».
  function casseTitre(s) {
    const lettres = s.replace(/[^\p{L}]/gu, '');
    if (lettres.length < 7 || lettres !== lettres.toUpperCase() || !/\s/.test(s)) return s;
    let debut = true;
    return s.toLowerCase().replace(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu, (mot, pos) => {
      const premier = debut || /[:–-]\s*$/.test(s.slice(0, pos));
      debut = false;
      if (ROMAINS.test(mot) && !premier) return mot.toUpperCase();
      if (PETITS.has(mot) && !premier) return mot;
      const el = /^([ldjmnstcq]|qu)(['’])(.+)$/.exec(mot);
      if (el) return (premier ? el[1][0].toUpperCase() + el[1].slice(1) : el[1]) + el[2] + el[3][0].toUpperCase() + el[3].slice(1);
      return mot[0].toUpperCase() + mot.slice(1);
    });
  }

  const propre = (s) => s.replace(/\s+/g, ' ').replace(/\(\s*\)|\[\s*\]/g, '').replace(/^[\s\-–|:,._]+|[\s\-–|:,_]+$/g, '').trim();

  // Nom de fichier brut : « The.Cat.In.The.Hat.2026.MULTi.VF2.1080p.WEB.H264-SUPPLY » → « The Cat In The Hat », 2026, et ses mentions.
  const FICHIER = '(?:MULTi|TRUEFRENCH|FRENCH|VOSTFR|SUBFRENCH|VFF|VFQ|VF2|VFI|VF|VOST|2160p|1080p|720p|480p|UHD|4K|4KLIGHT|HDLIGHT|HDR(?:10)?|WEB(?:[ -]?(?:DL|RIP))?|BLU-?RAY|BDRIP|BRRIP|DVDRIP|HDRIP|HDTV|REMUX|PROPER|REPACK|CUSTOM|EXTENDED|[xh][ .]?26[45]|HEVC|HDCAM|CAM|HDTS|TS|TELESYNC)';
  const SURS_FICHIER = '(?:TRUEFRENCH|2160p|1080p|720p|480p|WEB[ -]?(?:DL|RIP)|BLU-?RAY|BDRIP|BRRIP|DVDRIP|HDRIP|HDTV|[xh][ .]?26[45])';
  const APRES_ANNEE = new RegExp(`^(\\S.*?)[ ([]+((?:19|20)\\d{2})[)\\]]?[ ]+(?:(?!(?:19|20)\\d{2} )[A-Za-z0-9-]+[ ]+){0,2}?(?=${FICHIER}(?:[ -]|$))`, 'i');
  const SANS_ANNEE = new RegExp(`^(\\S.*?)[ ]+(?=(?:(?:MULTi|FRENCH|VOSTFR|VFF|VFQ|VF2|VFI|VF)[ ]+)*${SURS_FICHIER}(?:[ -]|$))`, 'i');
  function nomDeFichier(s, note) {
    const points = !/\s/.test(s) && (s.match(/[._]/g) || []).length > 1 && /\p{L}{3}/u.test(s);
    if (points) s = s.replace(/\.(?:mkv|mp4|avi|m4v)$/i, '').replace(/[._]+/g, ' ').trim();
    const a = APRES_ANNEE.exec(s), b = a || SANS_ANNEE.exec(s);
    // Dans un nom écrit normalement, il faut une mention franchement technique : « Titre (2024) VF » suit son chemin habituel.
    if (!b || (!points && !new RegExp(`(?:^|[ -])${SURS_FICHIER}(?:[ -]|$)`, 'i').test(s.slice(b[0].length)))) return points ? { s, annee: '' } : null;
    for (const mot of s.slice(b[0].length).replace(/-[A-Za-z0-9]+$/, '').split(/[ -]+/)) { const k = cle(mot); if (/^MULTI/.test(k)) note('MULTI'); else if (k && estCode(k)) note(k); }
    return { s: b[1], annee: a ? a[2] : '' };
  }

  // Film ou série : titre, année, version (langue et qualité).
  function analyser(brut, anneeConnue) {
    let s = String(brut || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
    const codes = [];
    const note = (c) => { if (!codes.includes(c)) codes.push(c); };
    s = enleverPrefixes(s, note);
    let annee = String(anneeConnue || '');
    let queue = '';
    const fichier = nomDeFichier(s, note);
    if (fichier) { s = fichier.s; annee = fichier.annee || annee; }
    const a = [...s.matchAll(/[([]\s*((?:19|20)\d{2})\s*[)\]]/g)].pop();
    if (a) { annee = a[1]; queue = s.slice(a.index + a[0].length); s = s.slice(0, a.index); }
    else {
      const b = /\s[-–]\s*((?:19|20)\d{2})\s*$/.exec(s);
      if (b) { annee = b[1]; s = s.slice(0, b.index); }
      else if (annee && new RegExp(`\\s${annee}$`).test(s) && s.length > 6) s = s.slice(0, -5);
      else if (!annee) { // « Oeil pour oeil 2026 » : une année toute récente en fin de nom est celle du film ; « Blade Runner 2049 » reste un titre
        const c = /\s((?:20)\d{2})$/.exec(s), an = new Date().getFullYear();
        if (c && Number(c[1]) >= an - 3 && Number(c[1]) <= an + 1 && c.index > 1) { annee = c[1]; s = s.slice(0, c.index); }
      }
    }
    // Après l'année ne restent que des mentions ; avant, on ne retire que ce qui est entre crochets ou franchement technique.
    const reste = [];
    for (const mot of queue.split(/[\s[\]()|,]+/).filter(Boolean)) {
      const k = cle(mot);
      if (k && estCode(k)) note(k);
      else if (/^MULTI/.test(k)) note('MULTI');
      else if (k && k !== 'SUB' && k !== 'SUBS' && k !== 'AUDIO') reste.push(mot);
    }
    s = s.replace(/\s*[[(|]\s*([\p{L}\p{N}+ _/-]{2,18}?)\s*[\])|]/gu, (tout, dedans) => {
      const k = dedans.split(/[-_/ ]+/).filter(Boolean).map(cle);
      if (!k.length || dedans !== dedans.toUpperCase() || !k.every((c) => estCode(c) || c === 'SUB' || c === 'SUBS')) return tout;
      k.filter(estCode).forEach(note);
      return ' ';
    });
    for (let i = 0; i < 3; i++) {
      const m = /\s+(VOSTFR|VOST|TRUEFRENCH|FRENCH|MULTI(?:[- ]?SUBS?)?|VFF|VFQ|VF|4KL(?:IGHT)?|4K|UHD|FHD|CAMRIP|HDCAM|CAM|HDTS|TELESYNC|1080p|2160p|720p)\s*$/.exec(s);
      if (!m || m.index < 1) break;
      note(/^MULTI/.test(m[1]) ? 'MULTI' : cle(m[1]));
      s = s.slice(0, m.index);
    }
    let titre = propre(s + (reste.length ? ' ' + reste.join(' ') : '')) || propre(String(brut || ''));
    titre = casseTitre(titre).replace(/\s+([,.])/g, '$1').replace(/(\p{L}|\p{N})-\s+(?=\S)/gu, '$1 : ').replace(/(\S)\s*:\s+/g, '$1 : ');
    const langues = codes.filter(estLangue).map((c) => LANGUES[c]);
    // « FR - … VOST » : le code de tête dit seulement que le rayon est français.
    const langue = langues.includes('VOST') ? 'VOST' : langues.includes('Multi') ? 'Multi' : langues.includes('VFQ') ? 'VFQ' : langues[0] || '';
    const qualite = codes.filter(estQualite).map((c) => QUALITES[c]).find(Boolean) || '';
    return { titre, annee, langue, version: [langue, qualite].filter(Boolean).join(' '), cam: codes.some((c) => QUALITES[c] === 'CAM') };
  }

  const SIGLES = new Set('TV HD UHD FHD SD 4K 8K 3D VF VO VOST VOSTFR SF USA UK US UFC NBA NFL NHL MLB MMA WWE DC HBO BBC RMC M6 TF1 OCS PPV VIP RTL CNN F1 XXX ABC NBC CBS FOX ESPN TNT AMC'.split(' '));
  const MARQUES = { netflix: 'Netflix', amazon: 'Amazon', prime: 'Prime', disney: 'Disney', apple: 'Apple', canal: 'Canal', paramount: 'Paramount', hulu: 'Hulu',
    marvel: 'Marvel', pixar: 'Pixar', bein: 'beIN', eurosport: 'Eurosport', dazn: 'DAZN', france: 'France', noel: 'Noël', bollywood: 'Bollywood', hollywood: 'Hollywood' };
  const ACCENTS = { series: 'séries', serie: 'série', comedie: 'comédie', comedies: 'comédies', epouvante: 'épouvante', animes: 'animés', theatre: 'théâtre', cinema: 'cinéma',
    emissions: 'émissions', recemment: 'récemment', ajoutes: 'ajoutés', ajoutees: 'ajoutées', nouveautes: 'nouveautés', annees: 'années', general: 'général', generaliste: 'généraliste',
    generalistes: 'généralistes', regionales: 'régionales', regional: 'régional', francais: 'français', francaise: 'française', francaises: 'françaises', telerealite: 'téléréalité',
    etranger: 'étranger', etrangers: 'étrangers', decouverte: 'découverte', enquetes: 'enquêtes', medical: 'médical', biopic: 'biopic', evenements: 'événements', evenement: 'événement' };

  function cassePhrase(s) {
    const lettres = s.replace(/[^\p{L}]/gu, '');
    const crie = lettres && [...lettres].filter((c) => c === c.toUpperCase() && c !== c.toLowerCase()).length / lettres.length > 0.75;
    if (!crie) return s;
    const t = s.replace(/[\p{L}\p{N}+]+/gu, (mot) => {
      if (SIGLES.has(mot.toUpperCase())) return mot.toUpperCase();
      const m = mot.toLowerCase();
      const plus = m.endsWith('+') ? m.slice(0, -1) : m;
      if (MARQUES[plus]) return MARQUES[plus] + (plus === m ? '' : '+');
      return ACCENTS[m] || m;
    });
    return t.replace(/^(\P{L}*)(\p{Ll})/u, (_, d, c) => d + c.toUpperCase()).replace(/Science fiction/i, 'Science-fiction');
  }

  function categorie(brut) {
    let s = String(brut || '').normalize('NFKC').replace(/[^\p{L}\p{N}\p{M}\s&+'’.,()/:!|[\]-]/gu, ' ').replace(/\s+/g, ' ').trim();
    let code = '', qualite = '';
    s = enleverPrefixes(s, (c) => { if (!code && (estLangue(c) || PAYS.has(c))) code = c; else if (!qualite && /^(?:4K|8K|UHD|3D)$/.test(c)) qualite = c; });
    const debut = /^([A-Z]{2,3})\s+(?=\S)/.exec(s);
    if (!code && debut && (debut[1] === 'FR' || debut[1] === 'EN')) { code = debut[1]; s = s.slice(debut[0].length); }
    s = propre(s.replace(/\|/g, ' '));
    const nom = cassePhrase(s) || String(brut || '').trim();
    const adulte = /\bxxx\b|\badultes?\b|\badults?\b|\bporn|18\s*\+|\+\s*18|\b18 ans/i.test(String(brut || ''));
    const suite = [qualite, !['FR', 'VF'].includes(code) && code].filter((c) => c && !new RegExp(`\\b${c}\\b`, 'i').test(nom));
    return { nom: [nom, ...suite].join(' '), adulte };
  }

  // Chaîne : on n'enlève que le code français ; « UK », « BE » restent utiles. Les lignes « #### FRANCE #### » sont des titres de rubrique.
  function chaine(brut) {
    const s = String(brut || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
    const r = /^[^\p{L}\p{N}]{2,}\s*(.+?)\s*[^\p{L}\p{N}]{2,}$/u.exec(s);
    if (r && !/^[|[(]/.test(s)) return { nom: categorie(r[1]).nom || s, rubrique: true };
    const m = /^(?:[|[(]\s*(?:FR|FRANCE)\s*[|\])]\s*[-–:|]?|(?:FR|FRANCE)\s*(?:\||:|[-–]\s))\s*(?=\S)/i.exec(s);
    return { nom: m ? s.slice(m[0].length) : s, rubrique: false };
  }

  // ---------- En français, ou pas ----------
  // Rend 'fr', 'autre', ou '' quand le nom ne dit rien. Un code en tête (« |FR| », « UK| », « AR - ») l'emporte ; sinon, les mots.
  const EN_FRANCAIS = new Set(['VF', 'VFQ', 'Multi', 'VOST']);
  const MOTS_FR = /\b(?:france|french|francaise?s?|vf|vff|vfq|vostfr|truefrench|quebec)\b/;
  const MOTS_AUTRES = new RegExp('\\b(?:english|anglaise?s?|united kingdom|great britain|british|ireland|irish|america|american|usa|canada|australia|german|germany|deutsch|deutschland|allemande?s?|allemagne|austria|'
    + 'spain|spanish|espagne|espagnole?s?|espana|latino|latin america|mexico|ital(?:y|ia|ian|iano|ien|ienne|iens|ie)|portugal|portugues|portugaise?s?|bra[sz]il|brasileiro|netherlands|nederland|holland|dutch|'
    + 'turk|turks|turkish|turkey|turkiye|turquie|turcs?|turques?|arab|arabe?s?|arabic|arabia|maghreb|maroc|morocco|algerie|algeria|tunisie|tunisia|egypt|egypte|liban|lebanon|syria|iraq|kuwait|qatar|saudi|emirates|yemen|'
    + 'poland|polish|polska|pologne|polonaise?s?|russia|russian|russie|russes?|romania|romanian|roumanie|greece|greek|grece|albania|albanian|albanie|india|indian|hindi|pakistan|urdu|punjabi|tamil|telugu|malayalam|bangla|bangladesh|'
    + 'iran|persian|farsi|kurd|kurdish|kurdistan|afghan|afghanistan|china|chinese|sweden|swedish|suede|norway|norwegian|danish|denmark|finland|finnish|nordic|scandinavia|bulgaria|bulgarian|croatia|serbia|bosnia|slovenia|slovakia|'
    + 'czech|hungary|hungarian|ukraine|macedonia|montenegro|ex ?yu|balkans?|israel|hebrew|somalia|philippines|thailand|vietnam|indonesia|malaysia|suisse|switzerland|belgium|belgique|belgie)\\b');
  const CODES_NUS = /^(?:(?:4K|UHD|FHD|HD)[-_ ]+)?(FR|EN|UK|US|USA|DE|AR|TR|PL|PT|NL|RO|GR|RU|BR|ES|BE|CH)\s+(?=\S)/; // « UK SPORTS », sans séparateur
  const codeLangue = (c) => (EN_FRANCAIS.has(LANGUES[c]) ? 'fr' : c === 'VO' ? '' : estLangue(c) || PAYS.has(c) ? 'autre' : '');
  function codeDeTete(brut) {
    const s = String(brut || '').normalize('NFKC').replace(/^[^\p{L}\p{N}|[(]+/u, '').replace(/\s+/g, ' ').trim(), vus = [];
    enleverPrefixes(s, (c) => { const l = codeLangue(c); if (l) vus.push(l); });
    if (!vus.length) { const m = CODES_NUS.exec(s); if (m) vus.push(codeLangue(m[1])); }
    return vus.includes('fr') ? 'fr' : vus[0] || '';
  }
  function motsLangue(brut) {
    const s = norm(String(brut || '').normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' '));
    return MOTS_FR.test(s) ? 'fr' : MOTS_AUTRES.test(s) ? 'autre' : '';
  }
  // Rubrique. Pour la télé, « FR| CHAINES ARABES » n'est pas en français ; pour un film, « FR - FILMS TURCS » l'est (doublé).
  function langueRubrique(brut, tele) {
    const c = codeDeTete(brut), m = motsLangue(brut);
    return tele && c === 'fr' && m === 'autre' ? 'autre' : c || m;
  }

  return { analyser, categorie, chaine, norm, codeDeTete, langueRubrique, EN_FRANCAIS };
})();

if (typeof module !== 'undefined') module.exports = Titres;
