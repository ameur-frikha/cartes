/*
 * barcode.js — mini générateur de codes-barres en SVG, sans dépendance.
 * Formats : EAN13, EAN8, CODE128 (jeu B, ou jeu C pour les nombres), QR.
 *
 * Usage :
 *   const r = Barcode.encode('3560070123456', 'EAN13');
 *   // r = { bits: '1010…', text: '3560070123456', format: 'EAN13' }
 *   Barcode.renderSVG(svgElement, r.bits);
 *   // QR : r = { matrix, text, format } => Barcode.renderQR(svgElement, r.matrix, 300);
 */
(function (global) {
  'use strict';

  // ---------- EAN ----------
  const EAN_L = ['0001101','0011001','0010011','0111101','0100011',
                 '0110001','0101111','0111011','0110111','0001011'];
  const EAN_G = ['0100111','0110011','0011011','0100001','0011101',
                 '0111001','0000101','0010001','0001001','0010111'];
  const EAN_R = ['1110010','1100110','1101100','1000010','1011100',
                 '1001110','1010000','1000100','1001000','1110100'];
  const EAN13_PARITY = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG',
                        'LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];

  /** Clé de contrôle EAN/GTIN : poids 3 sur le chiffre le plus à droite, puis alterné. */
  function eanCheckDigit(digits) {
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
      const d = +digits[digits.length - 1 - i];
      sum += (i % 2 === 0) ? d * 3 : d;
    }
    return String((10 - (sum % 10)) % 10);
  }

  function encodeEAN13(value) {
    if (!/^\d{12,13}$/.test(value)) throw new Error('EAN13 : 12 ou 13 chiffres attendus');
    const body = value.slice(0, 12);
    const check = eanCheckDigit(body);
    if (value.length === 13 && value[12] !== check) {
      throw new Error('EAN13 : clé de contrôle invalide');
    }
    const full = body + check;
    const parity = EAN13_PARITY[+full[0]];
    let bits = '101';
    for (let i = 1; i <= 6; i++) {
      bits += (parity[i - 1] === 'L' ? EAN_L : EAN_G)[+full[i]];
    }
    bits += '01010';
    for (let i = 7; i <= 12; i++) bits += EAN_R[+full[i]];
    bits += '101';
    return { bits: bits, text: full, format: 'EAN13' };
  }

  function encodeEAN8(value) {
    if (!/^\d{7,8}$/.test(value)) throw new Error('EAN8 : 7 ou 8 chiffres attendus');
    const body = value.slice(0, 7);
    const check = eanCheckDigit(body);
    if (value.length === 8 && value[7] !== check) {
      throw new Error('EAN8 : clé de contrôle invalide');
    }
    const full = body + check;
    let bits = '101';
    for (let i = 0; i < 4; i++) bits += EAN_L[+full[i]];
    bits += '01010';
    for (let i = 4; i < 8; i++) bits += EAN_R[+full[i]];
    bits += '101';
    return { bits: bits, text: full, format: 'EAN8' };
  }

  // ---------- CODE 128 ----------
  // Largeurs barre/espace des 107 symboles (0..105 + STOP)
  const C128 = [
    '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
    '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
    '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
    '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
    '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
    '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
    '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
    '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
    '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
    '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
    '114131','311141','411131','211412','211214','211232','2331112'
  ];
  const START_B = 104, START_C = 105, CODE_C = 99, STOP = 106;

  function widthsToBits(w) {
    let bits = '';
    for (let i = 0; i < w.length; i++) bits += (i % 2 === 0 ? '1' : '0').repeat(+w[i]);
    return bits;
  }

  function encodeCODE128(value) {
    if (!value) throw new Error('CODE128 : valeur vide');
    for (const ch of value) {
      const c = ch.charCodeAt(0);
      if (c < 32 || c > 126) throw new Error('CODE128 : caractère non supporté « ' + ch + ' »');
    }
    const codes = [];
    if (/^\d+$/.test(value) && value.length >= 2) {
      // Nombre : jeu C (2 chiffres par symbole) => code plus court, plus facile à scanner
      let rest = value;
      if (value.length % 2 === 1) {
        // longueur impaire : 1er chiffre en jeu B, puis bascule en jeu C
        codes.push(START_B, value.charCodeAt(0) - 32, CODE_C);
        rest = value.slice(1);
      } else {
        codes.push(START_C);
      }
      for (let i = 0; i < rest.length; i += 2) codes.push(+rest.substr(i, 2));
    } else {
      codes.push(START_B);
      for (const ch of value) codes.push(ch.charCodeAt(0) - 32);
    }
    let sum = codes[0];
    for (let i = 1; i < codes.length; i++) sum += codes[i] * i;
    codes.push(sum % 103, STOP);
    return { bits: codes.map(function (c) { return widthsToBits(C128[c]); }).join(''),
             text: value, format: 'CODE128' };
  }

  // ---------- QR code ----------
  // Correction M, versions 1 à 10 : [codes correcteurs par bloc, blocs, octets de données]
  const QR_M = [[10,1,16],[16,1,28],[26,1,44],[18,2,64],[24,2,86],
                [16,4,108],[18,4,124],[22,4,154],[22,5,182],[26,5,216]];
  const QR_ALIGN = [[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50]];
  const QR_MASKS = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => (r * c) % 2 + (r * c) % 3 === 0,
    (r, c) => ((r * c) % 2 + (r * c) % 3) % 2 === 0,
    (r, c) => ((r + c) % 2 + (r * c) % 3) % 2 === 0
  ];

  function gfMul(a, b) {
    let r = 0;
    for (; b; b >>= 1) {
      if (b & 1) r ^= a;
      a = (a << 1) ^ (a & 128 ? 0x11d : 0);
    }
    return r;
  }

  function rsRemainder(data, n) {
    let gen = [1];
    for (let i = 0, root = 1; i < n; i++, root = gfMul(root, 2)) {
      const next = gen.concat(0);
      gen.forEach((g, j) => { next[j + 1] ^= gfMul(g, root); });
      gen = next;
    }
    const rem = data.concat(new Array(n).fill(0));
    for (let i = 0; i < data.length; i++) {
      const f = rem[i];
      if (f) gen.forEach((g, j) => { rem[i + j] ^= gfMul(g, f); });
    }
    return rem.slice(data.length);
  }

  function bch(value, poly, n) {
    let v = value << n;
    for (let i = 31 - Math.clz32(v); i >= n; i--) if ((v >> i) & 1) v ^= poly << (i - n);
    return (value << n) | v;
  }

  function qrCodewords(value) {
    const numeric = /^\d+$/.test(value);
    const bytes = numeric ? null : Array.from(new TextEncoder().encode(value));
    const count = numeric ? value.length : bytes.length;
    const bin = (v, n) => v.toString(2).padStart(n, '0');
    let payload = '';
    if (numeric) {
      for (let i = 0; i < count; i += 3) {
        const part = value.substr(i, 3);
        payload += bin(+part, [0, 4, 7, 10][part.length]);
      }
    } else payload = bytes.map((b) => bin(b, 8)).join('');

    for (let version = 1; version <= QR_M.length; version++) {
      const [ecLen, blocks, dataLen] = QR_M[version - 1];
      const countLen = version < 10 ? (numeric ? 10 : 8) : (numeric ? 12 : 16);
      let bits = (numeric ? '0001' : '0100') + bin(count, countLen) + payload;
      if (bits.length > dataLen * 8) continue;
      bits += '0'.repeat(Math.min(4, dataLen * 8 - bits.length));
      bits += '0'.repeat((8 - bits.length % 8) % 8);
      const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
      for (let pad = 0xec; data.length < dataLen; pad ^= 0xec ^ 0x11) data.push(pad);

      const short = Math.floor(dataLen / blocks);
      const parts = [];
      for (let b = 0, pos = 0; b < blocks; b++) {
        const len = short + (b >= blocks - dataLen % blocks ? 1 : 0);
        parts.push(data.slice(pos, pos += len));
      }
      const ec = parts.map((p) => rsRemainder(p, ecLen));
      const out = [];
      for (let i = 0; i <= short; i++) parts.forEach((p) => { if (i < p.length) out.push(p[i]); });
      for (let i = 0; i < ecLen; i++) ec.forEach((e) => out.push(e[i]));
      return { version: version, codewords: out };
    }
    throw new Error('QR : contenu trop long');
  }

  function qrPenalty(m) {
    const n = m.length;
    let score = 0, dark = 0;
    const cols = m.map((_, c) => m.map((row) => row[c]));
    m.concat(cols).forEach((line) => {
      const s = line.join('');
      (s.match(/0{5,}|1{5,}/g) || []).forEach((run) => { score += run.length - 2; });
      for (let i = 0; i + 11 <= n; i++) {
        const w = s.substr(i, 11);
        if (w === '10111010000' || w === '00001011101') score += 40;
      }
    });
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        dark += m[r][c];
        if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) score += 3;
      }
    }
    return score + 10 * Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n));
  }

  function encodeQR(value) {
    if (/^[\d\s]+$/.test(value)) value = value.replace(/\s/g, '');
    if (!value) throw new Error('QR : valeur vide');
    const { version, codewords } = qrCodewords(value);
    const n = 17 + 4 * version;
    const base = Array.from({ length: n }, () => new Array(n).fill(null));
    const inside = (r, c) => r >= 0 && c >= 0 && r < n && c < n;

    [[3, 3], [3, n - 4], [n - 4, 3]].forEach(([y, x]) => {
      for (let r = -4; r <= 4; r++) for (let c = -4; c <= 4; c++) {
        const d = Math.max(Math.abs(r), Math.abs(c));
        if (inside(y + r, x + c)) base[y + r][x + c] = d === 2 || d === 4 ? 0 : 1;
      }
    });
    QR_ALIGN[version - 1].forEach((y) => QR_ALIGN[version - 1].forEach((x) => {
      if (base[y][x] !== null) return;
      for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) {
        base[y + r][x + c] = Math.max(Math.abs(r), Math.abs(c)) === 1 ? 0 : 1;
      }
    }));
    for (let i = 8; i < n - 8; i++) base[6][i] = base[i][6] = (i + 1) % 2;
    if (version >= 7) {
      const v = bch(version, 0x1f25, 12);
      for (let i = 0; i < 18; i++) {
        const a = Math.floor(i / 3), b = n - 11 + i % 3;
        base[a][b] = base[b][a] = (v >> i) & 1;
      }
    }

    const setFormat = (m, mask) => {
      const f = bch(mask, 0x537, 10) ^ 0x5412; // niveau M = 00
      for (let i = 0; i < 15; i++) {
        const bit = (f >> i) & 1;
        m[i < 6 ? i : i < 8 ? i + 1 : n - 15 + i][8] = bit;
        m[8][i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i] = bit;
      }
      m[n - 8][8] = 1;
    };
    setFormat(base, 0); // réserve les cases

    const stream = codewords.map((b) => b.toString(2).padStart(8, '0')).join('');
    const cells = [];
    for (let c = n - 1, up = true; c > 0; c -= 2, up = !up) {
      if (c === 6) c--;
      for (let i = 0; i < n; i++) {
        const r = up ? n - 1 - i : i;
        [c, c - 1].forEach((x) => { if (base[r][x] === null) cells.push([r, x]); });
      }
    }

    let best = null;
    QR_MASKS.forEach((test, mask) => {
      const m = base.map((row) => row.slice());
      cells.forEach(([r, c], i) => { m[r][c] = (+stream[i] || 0) ^ (test(r, c) ? 1 : 0); });
      setFormat(m, mask);
      const score = qrPenalty(m);
      if (!best || score < best.score) best = { score: score, matrix: m };
    });
    return { matrix: best.matrix, text: value, format: 'QR' };
  }

  // ---------- API ----------
  function encode(value, format) {
    value = String(value || '').trim();
    const f = String(format || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (f === 'EAN13' || f === 'EAN') return encodeEAN13(value.replace(/\s/g, ''));
    if (f === 'EAN8') return encodeEAN8(value.replace(/\s/g, ''));
    if (f === 'CODE128' || f === '128' || f === '') return encodeCODE128(value);
    if (f === 'QR' || f === 'QRCODE') return encodeQR(value);
    throw new Error('Format non supporté : ' + format);
  }

  /** Dessine les barres dans un <svg>. quiet = zone blanche (en modules) de chaque côté. */
  function renderSVG(svg, bits, opts) {
    opts = opts || {};
    const quiet = opts.quiet != null ? opts.quiet : 10;
    const height = opts.height || 60;
    const total = bits.length + quiet * 2;
    let d = '';
    let i = 0;
    while (i < bits.length) {
      if (bits[i] === '1') {
        let j = i;
        while (j < bits.length && bits[j] === '1') j++;
        d += 'M' + (quiet + i) + ' 0h' + (j - i) + 'v' + height + 'h-' + (j - i) + 'z';
        i = j;
      } else i++;
    }
    svg.setAttribute('viewBox', '0 0 ' + total + ' ' + height);
    svg.setAttribute('preserveAspectRatio', 'none');
    // Largeur exacte : chaque module = un nombre entier de pixels physiques
    // (des barres d'épaisseurs irrégulières gênent les lecteurs en caisse).
    if (opts.maxWidth) {
      const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      const devPerModule = Math.max(1, Math.floor(opts.maxWidth * dpr / total));
      svg.style.width = (devPerModule * total / dpr) + 'px';
      svg.style.height = (opts.cssHeight || 140) + 'px';
    }
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.innerHTML = '<rect width="' + total + '" height="' + height + '" fill="#fff"/>' +
                    '<path d="' + d + '" fill="#000"/>';
  }

  /** Dessine un QR code dans un <svg>, avec sa zone blanche de 4 modules. */
  function renderQR(svg, matrix, maxWidth) {
    const quiet = 4;
    const total = matrix.length + quiet * 2;
    let d = '';
    matrix.forEach((row, r) => row.forEach((v, c) => {
      if (v) d += 'M' + (quiet + c) + ' ' + (quiet + r) + 'h1v1h-1z';
    }));
    const dpr = window.devicePixelRatio || 1;
    const size = Math.max(1, Math.floor(maxWidth * dpr / total)) * total / dpr;
    svg.setAttribute('viewBox', '0 0 ' + total + ' ' + total);
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.style.width = svg.style.height = size + 'px';
    svg.innerHTML = '<rect width="' + total + '" height="' + total + '" fill="#fff"/>' +
                    '<path d="' + d + '" fill="#000"/>';
  }

  global.Barcode = {
    encode: encode, renderSVG: renderSVG, renderQR: renderQR, eanCheckDigit: eanCheckDigit
  };
})(typeof window !== 'undefined' ? window : globalThis);
