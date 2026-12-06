# ascii/converter

Drop an image in and get it back as coloured ASCII art. Everything runs in the browser, and the image is never uploaded.

## Run it

```
npm install
npm run dev
```

## Using it

Drop, pick or paste an image. Then choose a style on the left, adjust it on the right, and export it as PNG or TXT, or copy the text.

- **Classic** draws crisp characters in the image's own colours on a flat background. Every setting can be changed: scale, spacing, character set, brightness, contrast, saturation, hue, gamma, sharpness, invert, colour mode and background. Presets give quick starting points.
- **Glow** is automatic. It removes plain backgrounds, outlines the subject and draws a soft blurred copy of the image behind the characters.

## How it works

Classic lives in [`src/classic.js`](src/classic.js) and Glow in [`src/ascii.js`](src/ascii.js). For the in-depth reasoning, see [docs/ascii-magic-analysis.md](docs/ascii-magic-analysis.md). Sections 1–6 cover Glow and its comparison with ascii-magic.com. Section 7 covers Classic and what we learned from grainrad.com.

**Classic**
1. The picture is split into cells `scale × 8` px tall and 0.6 times as wide. Small pictures are enlarged to at least 1200 px wide first.
2. Each cell's colour is averaged, then gamma, brightness and contrast are applied.
3. The cell's brightness picks a character from the set, from empty to dense. Black cells stay empty.
4. Each character is drawn in its cell's colour, after saturation, hue and colour mode, filling its cell like a tile.

**Glow**
1. If the border is a flat colour or a smooth gradient, the background is flood-filled from the edges and removed. The fill stops at the subject's outline.
2. A Sobel edge filter finds outlines, and cells on an edge get direction-matched characters (`- \ | /`).
3. Brightness blends a linear stretch, histogram equalisation and local contrast, so dark photos keep their detail.
4. A blurred, dimmed copy of the image is drawn first. Each character is drawn on top in its cell's colour.
