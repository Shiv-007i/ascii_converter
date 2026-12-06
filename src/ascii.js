// Image -> ASCII conversion. Plain JavaScript, no React, so it can be reused anywhere.

// Characters ordered from emptiest to densest. On a dark background a dense
// character looks bright, so bright pixels get characters near the end.
export const RAMP = ' .,:;i1tfLCG08@';

export const FONT_SIZE = 12;
export const FONT = `${FONT_SIZE}px ui-monospace, "Cascadia Mono", Consolas, Menlo, monospace`;

// Size of one character cell. Characters are taller than they are wide,
// so we measure them to keep the picture from looking stretched.
export function cellSize() {
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = FONT;
  const width = ctx.measureText('M').width;
  const height = Math.round(FONT_SIZE * 1.2);
  return { width, height };
}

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

// Convert an image into a grid of characters, each with its own colour.
// Returns { cols, rows, chars: string[], colors: string[] } in row-major order.
export function imageToAscii(img, columns = 120) {
  const cell = cellSize();
  const cols = Math.min(columns, img.naturalWidth);
  // Fewer rows than columns, scaled by the cell shape, so proportions stay right.
  const rows = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * cols * (cell.width / cell.height)));

  // Draw the image at 4x4 samples per cell, then average each block ourselves.
  // This keeps fine detail instead of the aliasing a single big downscale gives.
  const S = 4;
  const canvas = document.createElement('canvas');
  canvas.width = cols * S;
  canvas.height = rows * S;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

  const n = cols * rows;
  const r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  const a = new Float32Array(n), lum = new Float32Array(n);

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
      lum[k] = (0.299 * r[k] + 0.587 * g[k] + 0.114 * b[k]) / 255;
    }
  }

  // Stretch brightness to use the full ramp, ignoring the darkest and
  // brightest 1% so a few stray pixels don't flatten the whole picture.
  const visible = [];
  for (let k = 0; k < n; k++) if (a[k] > 0.1) visible.push(lum[k]);
  visible.sort((x, y) => x - y);
  const lo = visible.length ? visible[Math.floor(visible.length * 0.01)] : 0;
  const hi = visible.length ? visible[Math.floor(visible.length * 0.99)] : 1;
  const span = Math.max(hi - lo, 1e-3);

  const chars = new Array(n);
  const colors = new Array(n);
  const last = RAMP.length - 1;
  for (let k = 0; k < n; k++) {
    if (a[k] < 0.1) {
      chars[k] = ' ';
      colors[k] = '';
      continue;
    }
    const t = Math.min(1, Math.max(0, (lum[k] - lo) / span));
    chars[k] = RAMP[Math.round(t * last)];
    colors[k] = `rgb(${r[k] | 0},${g[k] | 0},${b[k] | 0})`;
  }

  return { cols, rows, chars, colors };
}

// Draw the character grid onto a canvas, each character in its own colour.
export function renderAscii(canvas, art, background = '#0b0b0c') {
  const cell = cellSize();
  const dpr = window.devicePixelRatio || 1;
  const width = Math.ceil(art.cols * cell.width);
  const height = art.rows * cell.height;

  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.aspectRatio = `${width} / ${height}`;

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.font = FONT;
  ctx.textBaseline = 'top';

  for (let y = 0; y < art.rows; y++) {
    for (let x = 0; x < art.cols; x++) {
      const k = y * art.cols + x;
      const ch = art.chars[k];
      if (ch === ' ') continue;
      ctx.fillStyle = art.colors[k];
      ctx.fillText(ch, x * cell.width, y * cell.height + 1);
    }
  }
}
