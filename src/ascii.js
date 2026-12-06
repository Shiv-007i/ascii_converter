// Image -> ASCII conversion. Plain JavaScript, no React, so it can be reused anywhere.
// See docs/ascii-magic-analysis.md for why each step is here.

// Densest to emptiest. Even, blocky shapes read as texture rather than words.
export const RAMP = '@#S08Xx+=-;:. ';

export const SETTINGS = {
  maxWidth: 1280, // the picture is drawn at its on-screen size, so characters stay readable
  maxHeight: 1400,
  fontSize: 11, // cell height; rows touch, no extra line spacing
  backdropBlur: 8, // px of blur on the image drawn under the characters
  shadowCut: 0.42, // cells darker than this (0..1, after normalising) get no character
  contrast: 20, // -100..100, applied to each character's colour
  backdropDim: 0.75, // backdrop brightness, so characters stand out against it
  charLift: 0.15, // mix each character's colour this far toward white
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

  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = font(s.fontSize);
  const cellW = ctx.measureText('M').width;
  const cellH = s.fontSize;

  return {
    width,
    height,
    cellW,
    cellH,
    cols: Math.max(1, Math.floor(width / cellW)),
    rows: Math.max(1, Math.floor(height / cellH)),
  };
}

// Convert an image into a grid of coloured characters.
export function imageToAscii(img, settings = {}) {
  const s = { ...SETTINGS, ...settings };
  const L = layout(img, s);
  const { cols, rows } = L;

  // Sample at 3x3 points per cell and average them, which keeps detail
  // without the noise of reading a single pixel.
  const S = 3;
  const canvas = document.createElement('canvas');
  canvas.width = cols * S;
  canvas.height = rows * S;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  // The grid covers the picture to within one cell, so map the whole image onto it.
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

  const n = cols * rows;
  const r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  const a = new Float32Array(n), lum = new Float32Array(n);
  const hist = new Uint32Array(256);
  let counted = 0, brightest = 0;

  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      let sr = 0, sg = 0, sb = 0, sa = 0;
      for (let y = 0; y < S; y++) {
        let i = ((cy * S + y) * canvas.width + cx * S) * 4;
        for (let x = 0; x < S; x++, i += 4) {
          const alpha = data[i + 3];
          sr += data[i] * alpha;
          sg += data[i + 1] * alpha;
          sb += data[i + 2] * alpha;
          sa += alpha;
        }
      }
      const k = cy * cols + cx;
      a[k] = sa / (S * S * 255);
      if (sa > 0) {
        r[k] = sr / sa;
        g[k] = sg / sa;
        b[k] = sb / sa;
      }
      // Perceived brightness: the eye is most sensitive to green.
      lum[k] = 0.299 * r[k] + 0.587 * g[k] + 0.114 * b[k];
      if (a[k] > 0.1) {
        hist[Math.min(255, lum[k] | 0)]++;
        counted++;
        if (lum[k] > brightest) brightest = lum[k];
      }
    }
  }

  // Normalise brightness to this image: 1st..99th percentile, guarded so that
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

  // Standard photo-editor contrast curve, pushes colours away from mid-grey.
  const c = s.contrast;
  const factor = (259 * (c + 255)) / (255 * (259 - c));
  const lift = s.charLift;
  const boost = (v) => {
    const cv = Math.max(0, Math.min(255, factor * (v - 128) + 128));
    return (cv + (255 - cv) * lift) | 0;
  };

  const chars = new Array(n);
  const colors = new Array(n);
  for (let k = 0; k < n; k++) {
    const m = Math.max(0, Math.min(1, (lum[k] - lo) / span));
    // Transparent or too dark: leave it to the backdrop.
    if (a[k] < 0.1 || m < s.shadowCut) {
      chars[k] = ' ';
      continue;
    }
    chars[k] = RAMP[Math.min(RAMP.length - 1, Math.floor((1 - m) * RAMP.length))];
    colors[k] = `rgb(${boost(r[k])},${boost(g[k])},${boost(b[k])})`;
  }

  return { ...L, chars, colors, image: img, settings: s };
}

// Draw the blurred image as a soft backdrop.
function drawBackdrop(ctx, img, width, height, blur, dim) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if ('filter' in ctx) {
    ctx.filter = `blur(${blur}px) brightness(${dim})`;
    ctx.drawImage(img, 0, 0, width, height);
    ctx.filter = 'none';
  } else {
    // Older browsers: shrink then enlarge, which blurs it.
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.round(width / blur));
    small.height = Math.max(1, Math.round(height / blur));
    const sctx = small.getContext('2d');
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(img, 0, 0, small.width, small.height);
    ctx.drawImage(small, 0, 0, width, height);
    ctx.fillStyle = `rgba(0,0,0,${1 - dim})`;
    ctx.fillRect(0, 0, width, height);
  }
}

// Draw the backdrop and then every character in its own colour.
export function renderAscii(canvas, art) {
  const { width, height, cellW, cellH, cols, rows, settings: s } = art;
  const dpr = window.devicePixelRatio || 1;

  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = `${width}px`;

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawBackdrop(ctx, art.image, width, height, s.backdropBlur, s.backdropDim);

  ctx.font = font(s.fontSize);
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
}
