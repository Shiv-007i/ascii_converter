// Image -> ASCII conversion. Plain JavaScript, no React, so it can be reused anywhere.
// See docs/ascii-magic-analysis.md for why each step is here.

// Densest to emptiest. Even, blocky shapes read as texture rather than words.
export const RAMP = '@#S08Xx+=-;:. ';

// Characters for outlines, by direction: horizontal, falling (\), vertical, rising (/).
const EDGE_CHARS = ['-', '\\', '|', '/'];

export const SETTINGS = {
  maxWidth: 1280, // the picture is drawn at its on-screen size, so characters stay readable
  maxHeight: 1400,
  fontSize: 11, // cell height; rows touch, no extra line spacing
  minFontSize: 8, // narrow pictures use smaller characters, down to this...
  targetCols: 150, // ...to get about this many columns
  saturation: 1.25, // character colours are made a little more vivid than the source
  backdropBlur: 8, // px of blur on the image drawn under the characters
  contrast: 20, // -100..100, applied to each character's colour
  charLift: 0.15, // mix each character's colour this far toward white
  minCharLum: 80, // dark characters are brightened to at least this (0..255) so they show on black

  // Photos (no plain background): hide shadows and keep a soft blurred backdrop.
  // `floor` is the lowest ramp position a visible cell can get.
  // Edges: Sobel strength (on 0..1 brightness) that counts as an outline, and how many
  // strong samples (of 16) a cell needs. Photos only outline hard edges, since soft
  // gradients would otherwise turn into rows of dashes.
  // `tone` blends three brightness measures: linear, equalised, local contrast.
  // Only truly black areas are hidden, so dark, moody photos keep their detail.
  photo: { shadowCut: 0.03, floor: 0, tone: [0.3, 0.4, 0.3], backdropDim: 0.75, edgeThreshold: 0.8, edgeMinPixels: 5 },
  // Plain background removed: every part of the subject gets a character, even
  // the darkest, because there are no shadows around it to hide.
  cutout: { shadowCut: 0, floor: 0.22, tone: [1, 0, 0], backdropDim: 0.55, edgeThreshold: 0.45, edgeMinPixels: 3 },
};

const FONT_FAMILY = '"Courier New", Courier, ui-monospace, Consolas, monospace';
const font = (size) => `${size}px ${FONT_FAMILY}`;

// Turn a File into a loaded <img>.
export function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That file could not be read as an image.'));
    };
    img.src = url;
  });
}

// Work out the output size and character grid for an image.
function layout(img, s) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const scale = Math.min(s.maxWidth / iw, s.maxHeight / ih);
  const width = Math.max(1, Math.round(iw * scale));
  const height = Math.max(1, Math.round(ih * scale));

  // Smaller characters on narrow pictures, so there are always enough columns for detail.
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = font(100);
  const widthPerPx = ctx.measureText('M').width / 100;
  const fontSize = Math.max(s.minFontSize, Math.min(s.fontSize, Math.floor(width / s.targetCols / widthPerPx)));
  const cellW = widthPerPx * fontSize;
  const cellH = fontSize;

  return {
    width,
    height,
    fontSize,
    cellW,
    cellH,
    cols: Math.max(1, Math.floor(width / cellW)),
    rows: Math.max(1, Math.floor(height / cellH)),
  };
}

const dist2 = (d, i, c) => {
  const dr = d[i] - c[0], dg = d[i + 1] - c[1], db = d[i + 2] - c[2];
  return dr * dr + dg * dg + db * db;
};

// Grow a region from the border. `accept(p, q)` says whether neighbour q joins from p.
function floodFromBorder(d, w, h, border, bg, startOk, accept) {
  const n = w * h;
  const queue = new Int32Array(n);
  const seen = new Uint8Array(n);
  let head = 0, tail = 0;
  for (const p of border) {
    if (!seen[p] && startOk(p)) { seen[p] = 1; queue[tail++] = p; }
  }
  while (head < tail) {
    const p = queue[head++];
    bg[p] = 1;
    const x = p % w;
    const next = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w];
    for (const q of next) {
      if (q < 0 || q >= n || seen[q]) continue;
      seen[q] = 1;
      if (d[q * 4 + 3] < 26 || accept(p, q)) queue[tail++] = q;
    }
  }
}

// Background showing through gaps inside the subject (between an arm and the body,
// between legs) can't be reached from the border. Remove any patch that matches the
// background colour and is big enough not to be a small detail like a highlight.
function removePockets(d, w, h, bg, isBgColor) {
  const n = w * h;
  const minSize = Math.max(24, Math.round(n * 0.001));
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const patch = [];
  for (let start = 0; start < n; start++) {
    if (seen[start] || bg[start] || !isBgColor(start)) continue;
    let top = 0;
    patch.length = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top) {
      const p = stack[--top];
      patch.push(p);
      const x = p % w;
      const next = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w];
      for (const q of next) {
        if (q < 0 || q >= n || seen[q] || bg[q] || !isBgColor(q)) continue;
        seen[q] = 1;
        stack[top++] = q;
      }
    }
    if (patch.length >= minSize) for (const p of patch) bg[p] = 1;
  }
}

// Find a plain background and mark it.
// 1. Look at the image border. If it's one flat colour, or a smooth gradient made of
//    only a narrow range of colours, that's the background.
// 2. Grow inward from the border through matching pixels. The fill stops at the
//    subject's outline, so a white subject on a white background is still kept.
// Transparent pixels always count as background.
// Returns a mask (1 = background) and whether a plain background was found.
function findBackground(d, w, h) {
  const n = w * h;
  const bg = new Uint8Array(n);
  let transparent = 0;
  for (let p = 0; p < n; p++) if (d[p * 4 + 3] < 26) { bg[p] = 1; transparent++; }

  // Border pixels in order around the edge, so neighbours in the list are neighbours in the image.
  const border = [];
  for (let x = 0; x < w; x++) border.push(x);
  for (let y = 1; y < h; y++) border.push(y * w + w - 1);
  for (let x = w - 2; x >= 0; x--) border.push((h - 1) * w + x);
  for (let y = h - 2; y > 0; y--) border.push(y * w);
  const bins = new Map();
  let opaqueBorder = 0;
  for (const p of border) {
    const i = p * 4;
    if (d[i + 3] < 26) continue;
    opaqueBorder++;
    const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
    bins.set(key, (bins.get(key) || 0) + 1);
  }

  let plain = false;
  if (opaqueBorder > 0) {
    let bestKey = 0, bestCount = 0;
    for (const [k, v] of bins) if (v > bestCount) { bestKey = k; bestCount = v; }
    // Average colour and spread of the border pixels in that bin.
    const sum = [0, 0, 0], members = [];
    for (const p of border) {
      const i = p * 4;
      if (d[i + 3] < 26) continue;
      const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
      if (key !== bestKey) continue;
      members.push(i);
      sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2];
    }
    const color = sum.map((v) => v / members.length);
    let spread = 0;
    for (const i of members) spread += Math.sqrt(dist2(d, i, color));
    spread /= members.length;

    // Tight tolerance on a clean background, looser on a noisy (e.g. JPEG) one.
    const tol = Math.min(40, Math.max(9, spread * 3 + 6));
    const tol2 = tol * tol;
    let near = 0;
    for (const p of border) if (d[p * 4 + 3] >= 26 && dist2(d, p * 4, color) <= tol2) near++;
    const near2 = (p) => dist2(d, p * 4, color) <= tol2;

    if (near / opaqueBorder >= 0.6) {
      // Flat background: everything close to its one colour.
      plain = true;
      floodFromBorder(d, w, h, border, bg, near2, (p, q) => near2(q));
      removePockets(d, w, h, bg, near2);
    } else {
      // Smooth gradient background. Split the border into runs where neighbouring pixels
      // change only a little. The longest run is the background; other runs join it only
      // if their colour is close, so a subject touching the edge is left out.
      const STEP = 10, MARGIN = 12;
      const step2 = STEP * STEP;
      const runs = [];
      let run = null;
      for (let j = 0; j < border.length; j++) {
        const i = border[j] * 4;
        if (d[i + 3] < 26) { run = null; continue; }
        const prev = j > 0 ? border[j - 1] * 4 : -1;
        if (!run || prev < 0 || dist2(d, i, [d[prev], d[prev + 1], d[prev + 2]]) > step2) {
          run = { px: [], sum: [0, 0, 0] };
          runs.push(run);
        }
        run.px.push(border[j]);
        run.sum[0] += d[i]; run.sum[1] += d[i + 1]; run.sum[2] += d[i + 2];
      }
      const mean = (rn) => rn.sum.map((v) => v / rn.px.length);
      const main = runs.reduce((best, rn) => (!best || rn.px.length > best.px.length ? rn : best), null);
      const ref = main ? mean(main) : [0, 0, 0];
      const seeds = [];
      for (const rn of runs) {
        const m = mean(rn);
        const dd = Math.hypot(m[0] - ref[0], m[1] - ref[1], m[2] - ref[2]);
        if (dd <= 70) seeds.push(...rn.px);
      }
      const chan = [[], [], []];
      for (const p of seeds) {
        const i = p * 4;
        chan[0].push(d[i]); chan[1].push(d[i + 1]); chan[2].push(d[i + 2]);
      }
      const range = chan.map((vals) => {
        vals.sort((x, y) => x - y);
        return [vals[Math.floor(vals.length * 0.02)] - MARGIN, vals[Math.floor(vals.length * 0.98)] + MARGIN];
      });
      const narrow = range.every(([lo, hi]) => hi - lo - 2 * MARGIN <= 100);
      const refLum = 0.299 * ref[0] + 0.587 * ref[1] + 0.114 * ref[2];
      // Needs to cover most of the border. A near-black background is already what we
      // draw on, so treating that as a cut-out would only lose the photo's soft glow.
      if (seeds.length >= opaqueBorder * 0.5 && narrow && refLum >= 35) {
        const inRange = (q) => {
          const i = q * 4;
          return range.every(([lo, hi], ch) => d[i + ch] >= lo && d[i + ch] <= hi);
        };
        const smoothStep = (p, q) => {
          const i = p * 4;
          return dist2(d, q * 4, [d[i], d[i + 1], d[i + 2]]) <= step2;
        };
        const seedSet = new Set(seeds);
        floodFromBorder(d, w, h, border, bg, (p) => seedSet.has(p) && inRange(p), (p, q) => inRange(q) && smoothStep(p, q));
        plain = true;
      }
    }

    // If almost nothing, or almost everything, was removed, it wasn't really a background.
    if (plain) {
      let removed = 0;
      for (let p = 0; p < n; p++) removed += bg[p];
      const frac = (removed - transparent) / n;
      if (frac < 0.05 || removed / n > 0.97) {
        plain = false;
        for (let p = 0; p < n; p++) bg[p] = d[p * 4 + 3] < 26 ? 1 : 0;
      }
    }
  }

  // A transparent PNG counts as a cut-out too.
  if (!plain && transparent > n * 0.05) plain = true;
  return { bg, plain };
}

// Sobel edge detection on brightness. Returns strength and direction bin (0..3) per sample.
function findEdges(lum, w, h) {
  const mag = new Float32Array(w * h);
  const dir = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const tl = lum[p - w - 1], t = lum[p - w], tr = lum[p - w + 1];
      const l = lum[p - 1], r = lum[p + 1];
      const bl = lum[p + w - 1], b = lum[p + w], br = lum[p + w + 1];
      const gx = tr + 2 * r + br - tl - 2 * l - bl;
      const gy = bl + 2 * b + br - tl - 2 * t - tr;
      mag[p] = Math.sqrt(gx * gx + gy * gy);
      // The outline runs at right angles to the gradient. Screen y points down.
      let ang = (Math.atan2(gx, -gy) * 180) / Math.PI;
      if (ang < 0) ang += 180;
      dir[p] = ang < 22.5 || ang >= 157.5 ? 0 : ang < 67.5 ? 1 : ang < 112.5 ? 2 : 3;
    }
  }
  return { mag, dir };
}

// Convert an image into a grid of coloured characters.
export function imageToAscii(img, settings = {}) {
  const s = { ...SETTINGS, ...settings };
  const L = layout(img, s);
  const { cols, rows } = L;

  // Work on a 4x4 block of samples per cell: enough detail to follow outlines.
  const S = 4;
  const w = cols * S, h = rows * S;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  // The grid covers the picture to within one cell, so map the whole image onto it.
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;

  const { bg, plain } = findBackground(d, w, h);
  const mode = plain ? s.cutout : s.photo;

  // Brightness per sample. Removed background counts as black, so the
  // subject's silhouette becomes a strong edge.
  const sampleLum = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    sampleLum[p] = bg[p] ? 0 : (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
  }
  const edges = findEdges(sampleLum, w, h);

  const n = cols * rows;
  const r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  const fg = new Float32Array(n), lum = new Float32Array(n);
  const edgeDir = new Int8Array(n).fill(-1);
  const hist = new Uint32Array(256);
  let counted = 0, brightest = 0;

  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      let sr = 0, sg = 0, sb = 0, sa = 0, keep = 0, strong = 0;
      const dirWeight = [0, 0, 0, 0];
      for (let y = 0; y < S; y++) {
        const p0 = (cy * S + y) * w + cx * S;
        for (let x = 0; x < S; x++) {
          const p = p0 + x;
          const m = edges.mag[p];
          if (m > mode.edgeThreshold) {
            strong++;
            dirWeight[edges.dir[p]] += m;
          }
          if (bg[p]) continue;
          const i = p * 4, alpha = d[i + 3];
          sr += d[i] * alpha;
          sg += d[i + 1] * alpha;
          sb += d[i + 2] * alpha;
          sa += alpha;
          keep++;
        }
      }
      const k = cy * cols + cx;
      fg[k] = keep / (S * S);
      if (sa > 0) {
        r[k] = sr / sa;
        g[k] = sg / sa;
        b[k] = sb / sa;
      }
      // Perceived brightness: the eye is most sensitive to green.
      lum[k] = 0.299 * r[k] + 0.587 * g[k] + 0.114 * b[k];
      if (strong >= mode.edgeMinPixels && fg[k] > 0.15) {
        let best = 0;
        for (let i = 1; i < 4; i++) if (dirWeight[i] > dirWeight[best]) best = i;
        edgeDir[k] = best;
      }
      if (fg[k] >= 0.5) {
        hist[Math.min(255, lum[k] | 0)]++;
        counted++;
        if (lum[k] > brightest) brightest = lum[k];
      }
    }
  }

  // Normalise brightness to the subject: 1st..99th percentile, guarded so that
  // dark images aren't over-stretched and flat images don't amplify noise.
  const percentile = (p) => {
    const target = p * counted;
    let sum = 0;
    for (let v = 0; v < 256; v++) if ((sum += hist[v]) >= target) return v;
    return 255;
  };
  let lo = counted ? percentile(0.01) : 0;
  let hi = counted ? Math.max(percentile(0.99), lo + 0.5 * (brightest - lo)) : 255;
  if (hi - lo < 20) {
    const mid = (hi + lo) / 2;
    lo = Math.max(0, mid - 10);
    hi = Math.min(255, mid + 10);
  }
  const span = hi - lo || 1;

  // Clipped histogram equalisation: spreads the tones the image actually uses across
  // the ramp. Clipping each bin stops one big flat area (a dark sky) from taking over.
  const eqTable = new Float32Array(256);
  if (counted) {
    const clip = Math.max(1, (3 * counted) / 256);
    let excess = 0;
    const clipped = new Float32Array(256);
    for (let v = 0; v < 256; v++) {
      clipped[v] = Math.min(hist[v], clip);
      excess += hist[v] - clipped[v];
    }
    let sum = 0;
    for (let v = 0; v < 256; v++) {
      const binCount = clipped[v] + excess / 256;
      eqTable[v] = (sum + binCount / 2) / counted;
      sum += binCount;
    }
  }

  // Local contrast: how bright each cell is compared with its neighbourhood.
  // This brings out texture (grass, fabric) inside areas that are dark overall.
  const R = Math.max(3, Math.round(Math.min(cols, rows) / 16));
  const W1 = cols + 1;
  const sumL = new Float64Array(W1 * (rows + 1));
  const sumL2 = new Float64Array(W1 * (rows + 1));
  const sumN = new Float64Array(W1 * (rows + 1));
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const k = y * cols + x;
      const use = fg[k] >= 0.5 ? 1 : 0;
      const at = (y + 1) * W1 + (x + 1);
      sumL[at] = lum[k] * use + sumL[at - 1] + sumL[at - W1] - sumL[at - W1 - 1];
      sumL2[at] = lum[k] * lum[k] * use + sumL2[at - 1] + sumL2[at - W1] - sumL2[at - W1 - 1];
      sumN[at] = use + sumN[at - 1] + sumN[at - W1] - sumN[at - W1 - 1];
    }
  }
  const localContrast = (x, y, l) => {
    const x0 = Math.max(0, x - R), x1 = Math.min(cols, x + R + 1);
    const y0 = Math.max(0, y - R), y1 = Math.min(rows, y + R + 1);
    const box = (t) => t[y1 * W1 + x1] - t[y0 * W1 + x1] - t[y1 * W1 + x0] + t[y0 * W1 + x0];
    const cnt = box(sumN) || 1;
    const mean = box(sumL) / cnt;
    const sd = Math.sqrt(Math.max(0, box(sumL2) / cnt - mean * mean));
    return Math.max(0, Math.min(1, 0.5 + (0.25 * (l - mean)) / (sd + 8)));
  };

  // Character colour: photo-editor contrast curve, a lift toward white, and a
  // brightness floor so dark areas still show against a black background.
  const c = s.contrast;
  const factor = (259 * (c + 255)) / (255 * (259 - c));
  const colorOf = (k, extraLift = 0) => {
    const lift = s.charLift + extraLift;
    // Push each channel away from the grey of the same brightness: more vivid colour.
    const grey = 0.299 * r[k] + 0.587 * g[k] + 0.114 * b[k];
    let rgb = [r[k], g[k], b[k]].map((v) => {
      v = grey + (v - grey) * s.saturation;
      const cv = Math.max(0, Math.min(255, factor * (v - 128) + 128));
      return cv + (255 - cv) * lift;
    });
    const l = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
    if (l < s.minCharLum) {
      if (l < 1) rgb = [s.minCharLum, s.minCharLum, s.minCharLum];
      else rgb = rgb.map((v) => Math.min(255, v * (s.minCharLum / l)));
    }
    return `rgb(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0})`;
  };

  const chars = new Array(n);
  const colors = new Array(n);
  for (let k = 0; k < n; k++) {
    if (edgeDir[k] >= 0) {
      // Outlines win: they're what separates the subject from what's around it.
      chars[k] = EDGE_CHARS[edgeDir[k]];
      colors[k] = colorOf(k, 0.25);
      continue;
    }
    const linear = Math.max(0, Math.min(1, (lum[k] - lo) / span));
    // Background, or truly dark: leave it to the backdrop.
    if (fg[k] < 0.5 || linear < mode.shadowCut) {
      chars[k] = ' ';
      continue;
    }
    const [wl, we, wc] = mode.tone;
    let m = wl * linear;
    if (we) m += we * eqTable[Math.min(255, lum[k] | 0)];
    if (wc) m += wc * localContrast(k % cols, (k / cols) | 0, lum[k]);
    const t = mode.floor + (1 - mode.floor) * m;
    chars[k] = RAMP[Math.min(RAMP.length - 1, Math.floor((1 - t) * RAMP.length))];
    colors[k] = colorOf(k);
  }

  // Background mask at sample resolution, used to cut the backdrop to the subject.
  let mask = null;
  if (plain) {
    mask = document.createElement('canvas');
    mask.width = w;
    mask.height = h;
    const mctx = mask.getContext('2d');
    const md = mctx.createImageData(w, h);
    for (let p = 0; p < w * h; p++) md.data[p * 4 + 3] = bg[p] ? 0 : 255;
    mctx.putImageData(md, 0, 0);
  }

  return { ...L, chars, colors, image: img, mask, plain, mode, settings: s };
}

// Draw the blurred image as a soft backdrop, cut to the subject when there's a mask.
function drawBackdrop(ctx, art) {
  const { width, height, image, mask, mode, settings: s } = art;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);

  const layer = document.createElement('canvas');
  layer.width = Math.round(width);
  layer.height = Math.round(height);
  const lctx = layer.getContext('2d');
  lctx.imageSmoothingEnabled = true;
  lctx.imageSmoothingQuality = 'high';
  if ('filter' in lctx) {
    lctx.filter = `blur(${s.backdropBlur}px) brightness(${mode.backdropDim})`;
    lctx.drawImage(image, 0, 0, width, height);
    lctx.filter = 'none';
  } else {
    // Older browsers: shrink then enlarge, which blurs it.
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.round(width / s.backdropBlur));
    small.height = Math.max(1, Math.round(height / s.backdropBlur));
    small.getContext('2d').drawImage(image, 0, 0, small.width, small.height);
    lctx.drawImage(small, 0, 0, width, height);
    lctx.fillStyle = `rgba(0,0,0,${1 - mode.backdropDim})`;
    lctx.fillRect(0, 0, width, height);
  }
  if (mask) {
    // Keep the backdrop only inside the subject, with a slightly soft edge.
    lctx.globalCompositeOperation = 'destination-in';
    if ('filter' in lctx) lctx.filter = 'blur(1.5px)';
    lctx.drawImage(mask, 0, 0, width, height);
    lctx.filter = 'none';
    lctx.globalCompositeOperation = 'source-over';
  }
  ctx.drawImage(layer, 0, 0, width, height);
}

// Draw the backdrop and then every character in its own colour.
export function renderAscii(canvas, art) {
  const { width, height, cellW, cellH, cols, rows } = art;
  const dpr = window.devicePixelRatio || 1;

  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawBackdrop(ctx, art);

  ctx.font = font(art.fontSize);
  ctx.textBaseline = 'top';
  // Centre the grid if it doesn't divide the picture exactly.
  const ox = (width - cols * cellW) / 2;
  const oy = (height - rows * cellH) / 2;

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const k = y * cols + x;
      const ch = art.chars[k];
      if (ch === ' ') continue;
      ctx.fillStyle = art.colors[k];
      ctx.fillText(ch, ox + x * cellW, oy + y * cellH);
    }
  }

  const text = () => {
    const lines = [];
    for (let y = 0; y < rows; y++) lines.push(art.chars.slice(y * cols, (y + 1) * cols).join('').replace(/\s+$/, ''));
    return lines.join('\n');
  };
  return { cols, rows, width, height, text };
}
