// "Classic" style: crisp characters in the picture's own colour on a flat background.
// Each cell gets one character, picked by brightness from a ramp, and nothing else is
// drawn: no blur, no backdrop. Every adjustment is a simple per-cell colour operation,
// so sliders update live. See docs/ascii-magic-analysis.md, section 7.

// Character sets, emptiest to densest. Index 0 is drawn as nothing.
export const CHARSETS = {
  standard: { label: 'Standard', chars: ' .:-=+*#%@' },
  detailed: {
    label: 'Detailed',
    chars: " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
  },
  blocks: { label: 'Blocks', chars: ' ░▒▓█' },
  minimal: { label: 'Minimal', chars: ' .:#' },
  binary: { label: 'Binary', chars: ' 01' },
  letters: { label: 'Letters', chars: ' .icotCOXWM' },
  numbers: { label: 'Numbers', chars: ' 1234567890' },
  dots: { label: 'Dots', chars: ' ·•○◎●' },
  math: { label: 'Math', chars: ' .-+×÷=≠<>≤≥∞∑√' },
  custom: { label: 'Custom', chars: null },
};

export const COLOR_MODES = {
  original: 'Original',
  grayscale: 'Grayscale',
  mono: 'Black & white',
  sepia: 'Sepia',
  custom: 'Single colour',
};

export const CLASSIC_DEFAULTS = {
  scale: 2, // cell height is scale × 8 px of output
  spacing: 0, // 0..1, gap around each character
  charset: 'standard',
  customChars: ' .:+*#@',
  outputWidth: 0, // px; 0 picks a size from the picture
  brightness: 0, // -100..100
  contrast: 0, // -100..100
  saturation: 0, // -100..100
  hue: 0, // 0..360 degrees
  gamma: 1, // 0.1..3
  sharpness: 0, // 0..100
  invert: false,
  colorMode: 'original',
  customColor: '#7cf29a',
  background: '#000000',
};

const FONT_FAMILY = '"Cascadia Mono", Consolas, "DejaVu Sans Mono", ui-monospace, monospace';
const SUB = 3; // samples per cell, per axis
const MAX_HEIGHT = 2600;

export function charsetChars(s) {
  const chars = s.charset === 'custom' ? s.customChars : CHARSETS[s.charset]?.chars;
  // Split by code point, so characters outside the basic plane stay whole.
  const list = [...(chars || CHARSETS.standard.chars)];
  return list.length >= 2 ? list : [' ', ...list];
}

// Output size: small pictures are enlarged so there are enough cells for detail,
// and huge ones are capped to keep drawing fast.
function outputSize(img, outputWidth) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  let w = outputWidth > 0 ? outputWidth : Math.min(1920, Math.max(1200, iw));
  let h = Math.round((ih * w) / iw);
  if (h > MAX_HEIGHT) {
    w = Math.round((w * MAX_HEIGHT) / h);
    h = MAX_HEIGHT;
  }
  return { width: Math.max(1, w), height: Math.max(1, h) };
}

// Average colour of every cell. Only depends on the picture, scale and output width,
// so it's computed once and reused while the other sliders move.
export function sampleCells(img, scale, outputWidth) {
  const { width, height } = outputSize(img, outputWidth);
  const cellH = scale * 8;
  const cellW = cellH * 0.6;
  const cols = Math.max(1, Math.floor(width / cellW));
  const rows = Math.max(1, Math.floor(height / cellH));

  const c = document.createElement('canvas');
  c.width = cols * SUB;
  c.height = rows * SUB;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;

  const rgb = new Float32Array(cols * rows * 3);
  const n = SUB * SUB * 255;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < SUB; sy++) {
        let p = ((y * SUB + sy) * c.width + x * SUB) * 4;
        for (let sx = 0; sx < SUB; sx++, p += 4) {
          // Transparent pixels count as the background (black).
          const a = d[p + 3] / 255;
          r += d[p] * a;
          g += d[p + 1] * a;
          b += d[p + 2] * a;
        }
      }
      const k = (y * cols + x) * 3;
      rgb[k] = r / n;
      rgb[k + 1] = g / n;
      rgb[k + 2] = b / n;
    }
  }
  return { width, height, cols, rows, cellW, cellH, rgb };
}

const luma = (r, g, b) => r * 0.299 + g * 0.587 + b * 0.114;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const v = m ? parseInt(m[1], 16) : 0xffffff;
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

// Rotate hue by `deg` degrees, keeping brightness (YIQ rotation).
function hueRotate(r, g, b, deg) {
  const a = (deg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const i = 0.596 * r - 0.274 * g - 0.322 * b;
  const q = 0.211 * r - 0.523 * g + 0.312 * b;
  const i2 = i * cos - q * sin;
  const q2 = i * sin + q * cos;
  return [y + 0.956 * i2 + 0.621 * q2, y - 0.272 * i2 - 0.647 * q2, y - 1.106 * i2 + 1.703 * q2];
}

// Pick a character and a colour for every cell.
export function classicCells(sample, s) {
  const { cols, rows, rgb } = sample;
  const chars = charsetChars(s);
  const n = cols * rows;
  const index = new Uint16Array(n);
  const colors = new Array(n);

  const invGamma = 1 / s.gamma;
  const bright = s.brightness / 200;
  const contrast = (s.contrast + 100) / 100;
  const sat = (s.saturation + 100) / 100;
  const sharp = s.sharpness / 100;
  const custom = hexToRgb(s.customColor);
  const hex = (v) => Math.round(clamp01(v) * 255);

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const k = y * cols + x;
      let r = rgb[k * 3];
      let g = rgb[k * 3 + 1];
      let b = rgb[k * 3 + 2];

      // Unsharp mask against the four neighbouring cells.
      if (sharp > 0) {
        const nb = (dx, dy, c) => {
          const xx = Math.min(cols - 1, Math.max(0, x + dx));
          const yy = Math.min(rows - 1, Math.max(0, y + dy));
          return rgb[(yy * cols + xx) * 3 + c];
        };
        const blur = (c) => (nb(-1, 0, c) + nb(1, 0, c) + nb(0, -1, c) + nb(0, 1, c)) / 4;
        r += (r - blur(0)) * sharp;
        g += (g - blur(1)) * sharp;
        b += (b - blur(2)) * sharp;
      }

      // Gamma, brightness and contrast decide both the character and the colour.
      const tone = (v) => (Math.pow(clamp01(v), invGamma) + bright - 0.5) * contrast + 0.5;
      r = tone(r);
      g = tone(g);
      b = tone(b);

      let t = clamp01(luma(r, g, b));
      if (s.invert) t = 1 - t;
      index[k] = Math.min(chars.length - 1, Math.floor(t * chars.length));

      // Colour only: saturation, hue, colour mode.
      const gray = luma(r, g, b);
      r = gray + (r - gray) * sat;
      g = gray + (g - gray) * sat;
      b = gray + (b - gray) * sat;
      if (s.hue) [r, g, b] = hueRotate(r, g, b, s.hue);

      if (s.colorMode === 'custom') {
        [r, g, b] = custom;
      } else if (s.colorMode !== 'original') {
        const l = luma(r, g, b);
        if (s.colorMode === 'grayscale') r = g = b = l;
        else if (s.colorMode === 'mono') r = g = b = l > 0.5 ? 1 : 0;
        else if (s.colorMode === 'sepia') [r, g, b] = [l * 1.2, l, l * 0.8];
      }
      colors[k] = `rgb(${hex(r)},${hex(g)},${hex(b)})`;
    }
  }
  return { chars, index, colors };
}

// Draw the grid. The canvas is the output size; the page scales it for display.
export function renderClassic(canvas, sample, s) {
  const { width, height, cols, rows, cellW, cellH } = sample;
  const { chars, index, colors } = classicCells(sample, s);

  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = s.background;
  ctx.fillRect(0, 0, width, height);

  // Characters fill their cell like tiles. Spacing shrinks them and leaves a gap.
  const area = 1 - s.spacing * 0.5;
  const size = cellH * area * 1.12;
  ctx.font = `${size}px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const advance = ctx.measureText('M').width || size * 0.6;
  const sx = Math.min(1, (cellW * area) / advance); // squeeze wide fonts into the cell
  ctx.scale(sx, 1);

  const ox = (width - cols * cellW) / 2 + cellW / 2;
  const oy = (height - rows * cellH) / 2 + cellH / 2;
  let last = '';
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const k = y * cols + x;
      if (index[k] === 0) continue;
      // Setting fillStyle is slow, so skip it when the colour hasn't changed.
      if (colors[k] !== last) ctx.fillStyle = last = colors[k];
      ctx.fillText(chars[index[k]], (ox + x * cellW) / sx, oy + y * cellH);
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  return { cols, rows, width, height, text: () => gridText(chars, index, cols, rows) };
}

function gridText(chars, index, cols, rows) {
  const lines = [];
  for (let y = 0; y < rows; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) line += chars[index[y * cols + x]];
    lines.push(line.replace(/\s+$/, ''));
  }
  return lines.join('\n');
}
