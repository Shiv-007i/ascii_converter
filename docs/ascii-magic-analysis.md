# How ASCII Magic makes its ASCII art look so good

This is a study of the **Characters** style on [ascii-magic.com](https://www.ascii-magic.com/app), the classic "image as letters" mode. I used the tool directly and read how its client-side renderer works. Then I compared it with our first version and listed what we changed to catch up.

> Everything below is described in my own words. It's a study of the technique, and no code was copied.

---

## 1. Overview

ASCII Magic is a browser-only image and video effects studio built with Next.js. The upload is never sent to a server: the image is drawn into a 2D `<canvas>`, its pixels are read with `getImageData`, and every effect is drawn back onto a canvas. Around 100 styles share one pipeline. The Characters style is one branch of it.

These are the default settings when you pick **Characters**:

| Setting | Default | What it does |
|---|---|---|
| Font size | **11 px** | Size of one character cell. This sets the resolution. |
| Character set | **`@#S08Xx+=-;:. `** | The ramp, from densest to emptiest. |
| Backdrop mode | **Blurred Image** | What's drawn underneath the characters. |
| Backdrop softness | **8 px** blur | How blurry the backdrop is. |
| Backdrop opacity | **100 %** | The backdrop is fully visible. |
| Char opacity | **100 %** | The characters are fully opaque. |
| Hide shadows | **42 %** | Cells darker than this get **no character at all**. |
| Contrast | **20** (range -100 to 100) | A contrast boost applied to each character's colour. |
| Brightness | **0** | |
| Coverage | **100 %** | Share of eligible cells that get a character. |
| Edge emphasis | **0** (off) | Optional: picks characters by edge direction. |
| Font | Courier New / monospace | |

The "magic" mostly comes from how these defaults work together, not from one clever trick.

---

## 2. The pipeline, step by step

### Step 1: Draw the source at output size

The image is scaled to the output canvas (the editor uses 1280 px on the long side) and its pixels are read once. That buffer drives everything after it.

### Step 2: Lay out a tight grid of cells

- The cell **height equals the font size** (11 px), with no extra line spacing. Rows touch, so the letters form a solid texture instead of separated lines of text.
- The cell **width is the width of one monospace character**, about 0.6 × the font size, so about 6.6 px.
- At 1280 px wide that gives about **190 columns** and a similar number of rows for a square image. That's a lot of detail. At our old 140 columns with 12 px characters and 1.2 line spacing, we had far fewer rows.

### Step 3: Measure each cell's brightness, adapted to the image

For each cell they take the pixel colour at the cell centre and compute perceived brightness (`0.299 R + 0.587 G + 0.114 B`).

That brightness is **normalised against the image's own histogram**:

1. They build a 256-bin brightness histogram from a sparse sample of cells.
2. `low` is the **1st percentile** and `high` is the **99th percentile**. `high` is also kept at least halfway between `low` and the brightest value, so a mostly dark image doesn't get over-stretched.
3. If `high - low` is under 20 levels (a nearly flat image), the range is widened to 20 around its middle, so noise doesn't get blown up.
4. `M = (brightness - low) / (high - low)`, clamped to 0..1.

So every image uses the full ramp, whether it's a dark night photo or a bright beach.

### Step 4: Hide the shadows (the most important step)

There's a **hard cut-off**. With the defaults, any cell where `M < 0.42` gets **no character**. The threshold comes from the "dark threshold" setting: `0.6 × (1 − 30/100) = 0.42`. The UI shows it as "Hide shadows 42 %".

This is why their images look clean. Dark areas aren't filled with weak `.` and `:` characters that turn into grey noise. They show only the soft backdrop, so the characters appear only where the image has light. This creates strong figure and ground: the subject sparkles and the shadows stay calm.

### Step 5: Pick a character

The characters only appear above the cut-off, so the ramp is indexed directly with `M`:

```
index = floor((1 − M) × ramp.length)     ramp = "@#S08Xx+=-;:. "
```

Bright cells get `@`, `#`, `S`, `0`, `8` and mid-bright cells get `X`, `x`, `+`, `=`. Because `M ≥ 0.42`, the sparse end of the ramp (`- ; : .`) almost never shows. In practice you see about **9 well-chosen shapes**.

The ramp itself matters too. `@ # S 0 8 X x + =` are round, blocky, even-looking shapes that read like **texture**. Ramps with letters like `i 1 t f L C G` read like **words**, so the eye tries to read them and the image looks noisy.

### Step 6: Colour each character

Each character uses the **source colour of its cell, with a contrast boost**:

```
factor  = 259 × (contrast + 255) / (255 × (259 − contrast))     // ≈ 1.17 at contrast 20
channel = clamp(factor × (channel − 128) + 128 + 255 × brightness)
```

This is the standard photo-editor contrast curve. It pushes colours away from mid-grey, so characters look a little more saturated and punchier than the backdrop under them. The difference between a character's colour and the blur behind it is what makes the letters readable.

### Step 7: Draw the backdrop first

Before any character is drawn:

1. The canvas is filled with **black**.
2. The **original image** is drawn over it, blurred with the canvas `filter = blur(8px)` and high-quality smoothing, at 100 % opacity.

The characters then go on top. This one decision does most of the work:

- No cell is ever a hard black hole. Hidden shadow cells still show the image's colour, just softly.
- The eye reads the **overall shapes and colours from the blur** and the **detail and texture from the characters**. The image is still recognisable even with large characters.
- The grid stops looking like "text on black" and looks like a **printed, textured photo**.

The backdrop has other modes: solid black, the original sharp image, or transparent. With **solid black** you get the classic terminal ASCII look, with letters only.

### Step 8: Optional extras (off by default)

- **Edge emphasis:** a Sobel filter finds edge strength and direction, then edge cells are brightened and may get a stronger character. This makes outlines crisper.
- **Post effects:** scan lines, bloom, film grain, vignette, CRT curvature and others. These are stacked on top and used by the "recipes" (Matrix, Film Noir and so on).
- **Blend modes:** characters can be composited with `screen`, `overlay`, `color-dodge` and so on, instead of normal.
- **Animation:** characters can shimmer or swap with neighbouring ramp characters over time.
- **Speed:** characters are drawn in batches from a pre-drawn glyph sheet instead of one `fillText` per cell, which keeps video real-time.

---

## 3. What our first version did

| | ascii-magic (Characters) | Our first version |
|---|---|---|
| Backdrop | **Blurred image** at 100 % | Flat near-black |
| Grid | 11 px cells, **rows touching**, about 190 columns | 12 px font, **1.2 line spacing**, 140 columns |
| Ramp | `@#S08Xx+=-;:. `: even, blocky, texture-like | ` .,:;i1tfLCG08@`: lots of letter shapes that read like words |
| Dark areas | **Hidden** below 42 % brightness | Filled with faint `.` `,` `:` `;` |
| Character colour | Source colour with a **contrast boost** | Plain averaged colour, usually dull |
| Normalisation | 1–99 % percentiles, with guards for dark and flat images | 1–99 % percentiles, no guards |

When I ran the same photo (a paper plane at sunset) through both, the difference was obvious. Theirs looked like a glowing, textured poster. Ours was a sparse grid of dim letters on black, the dark half of the image was grey noise, and the shapes were much harder to make out.

---

## 4. What we changed to catch up

1. **Blurred backdrop:** the image is drawn blurred under the characters, at the same default softness. If a browser lacks canvas filters, we fall back to a down-and-up scaling blur.
2. **Tight grid at true size:** row height now equals the font size, with no gaps. We also draw the picture at the **width it's shown on screen** (up to 1280 px). ASCII Magic draws at 1280 px and then shrinks it to fit, so its characters are only visible when you zoom in. Ours stay at 11 px, so you always see the letters.
3. **Better ramp:** we switched to an even, blocky ramp in the same style.
4. **Shadow cut-off:** cells below the threshold get no character, so shadows stay clean.
5. **Contrast-boosted colours:** each character uses the same contrast curve. We went a step further: the backdrop is dimmed to 75 % brightness and each character's colour is mixed 15 % toward white. Without this, an averaged character colour is almost the same as the blur behind it and the letters disappear. With it, they glow against the backdrop.
6. **Safer normalisation:** we added the guards for dark and flat images.

---

## 5. Going further: separating the subject from its background

Brightness-only ASCII, including ASCII Magic's default, has a blind spot. **When the subject and background have about the same brightness, they merge.** Our test case was an anime character with white hair (`240,240,240`) on an off-white background (`249,250,251`). The difference is only about 16 levels, so both got the same dense `@` and the hair vanished into the background.

There's one thing a human sees that brightness misses: **a darker outline around the hair** (`207,206,213`). We added three techniques that use it.

### 5.1 Automatic background removal

1. **Check the border.** Sort the border pixels into coarse colour bins. If at least 60 % of them are within a tolerance of the most common colour, the image has a **flat background**. The tolerance adapts to noise: tight (about 9) on a clean PNG, looser on a noisy JPEG.
2. **Flood-fill inward** from the border through pixels within that tolerance. The fill can't cross the subject's outline, because the outline is too far from the background colour. So the white hair stays, even though it's nearly the same colour as the background.
3. **Smooth gradient backgrounds** (like a studio wallpaper) are handled too. The border is split into runs where neighbouring pixels change only slightly, and the longest run is taken as the background. Other runs join it only if their colour is close, so a subject touching the edge of the picture isn't counted as background. The fill then grows in small colour steps and stays within the background's colour range.
4. **Sanity checks:** if almost nothing, or almost everything, would be removed, it wasn't a real background. Near-black backgrounds are left alone, because they're already what we draw on. Transparent PNGs count as cut-outs automatically.

When a background is found, it's drawn as **black**, and the blurred backdrop is masked to the subject, with a slightly soft edge.

### 5.2 Outlines with direction-matched characters

We run a **Sobel edge filter** on brightness at 4×4 samples per cell, with the removed background treated as black, so the silhouette itself becomes a strong edge. When enough samples in a cell are strong edges, the cell gets an outline character matched to the edge's direction:

| Edge runs | Character |
|---|---|
| horizontally | `-` |
| top-left to bottom-right | `\` |
| vertically | `\|` |
| bottom-left to top-right | `/` |

This is the same idea as ascii.rest's "logo" mode. Outlines are what make cartoon and line-art images readable. Photos use a much stricter threshold (Sobel strength 1.1 vs 0.45, and 5 vs 3 samples per cell). Otherwise soft gradients like skin or sky turn into rows of dashes.

### 5.3 Keeping dark parts of the subject visible

Once the background is black, a dark subject (like a black outfit) would vanish. In cut-out mode:

- **No shadow cut-off:** every part of the subject gets a character, and the darkest still get light ones like `;` and `:`.
- **Brightness is normalised over the subject only**, not the removed background, so the subject uses the full ramp.
- **Brightness floor:** any character darker than 80/255 is brightened while keeping its hue. Dark purple stays purple, just visible.

### 5.4 Two modes, chosen automatically

| | Photo mode | Cut-out mode |
|---|---|---|
| When | No plain background found | Flat or gradient background removed, or transparent PNG |
| Backdrop | Blurred image, 75 % brightness | Blurred subject only, 55 % brightness, on black |
| Shadow cut-off | 42 % | none |
| Edges | Only hard edges | Every clear outline |

### 5.5 Background showing through gaps

The outer flood fill only reaches background connected to the image border. Background visible **through gaps inside the subject**, between the legs or between an arm and the body, stayed white and was drawn as solid `@` blocks.

After the outer fill, we look for any remaining patch that matches the background colour within the same tight tolerance and is at least 0.1 % of the image. Each such patch is removed too. Small specks, like a highlight in an eye, stay. Near-white parts of the subject, like the white hair, stay as well, because they're outside the tolerance.

---

## 6. Dark and moody photos

ASCII Magic hides every cell below 42 % brightness. That works for a bright subject on a dark background, but it **destroys low-key photos**. Our test was a dark figure on a dark green hill under a grey sky: only the sky kept any characters, and the hill and the person disappeared.

Photo mode now blends **three brightness measures** to choose each character:

| Measure | Weight | What it captures |
|---|---|---|
| Linear stretch (1st to 99th percentile) | 30 % | Overall brightness: light stays light, dark stays dark |
| **Clipped histogram equalisation** | 40 % | Spreads the tones the image actually uses across the whole ramp. Each brightness bin is capped at 3× the average, with the excess spread evenly, so one big flat area (a black sky) can't take over the ramp. |
| **Local contrast** | 30 % | How bright each cell is compared with its neighbourhood (about 1/16 of the picture): `0.5 + 0.25 × (brightness − local mean) / (local spread + 8)`. This brings out texture like grass and fabric inside areas that are dark overall. |

Only **truly black** cells (below 3 % linear brightness) are left empty. So a flat black sky stays clean, while a dark hill keeps its detail.

Two more changes:

- **Adaptive character size:** narrow pictures use smaller characters, down to 8 px, to reach about 150 columns. A small photo used to get only about 105 columns.
- **More vivid colour:** character colours are pushed 25 % further from grey, so green grass stays green instead of turning grey after the lift toward white.

Cut-out mode keeps the plain linear mapping. Flat cartoon colours don't need local contrast, which would only add noise.

Still open, as possible next steps: a backdrop switch (blurred, black, or sharp), a detail slider, post effects (scan lines, bloom, vignette), and PNG export.

## 7. A second reference: grainrad.com and the Classic style

[grainrad.com](https://grainrad.com/) is an image-effects studio with an ASCII effect, among many others. To study it, we ran two portrait references from Pinterest (one black and white, one neon colour) through it at its default settings. Then we read how its renderer works, from the WebGPU shaders it ships to the browser.

### 7.1 What its output looks like

- **No backdrop, no blur.** Only characters on a flat background colour (black by default).
- **The character colour is the source colour**, after the image adjustments. Black areas get the empty character, so they stay black.
- **Characters tile the cell.** Each glyph is stretched to fill its cell, so dense areas read as solid texture rather than spaced-out letters.
- The result looks sharp and graphic, closer to a print than to a glow.

### 7.2 How it works

1. **Grid:** a cell is `scale × 8` px tall and 0.6 times as wide. The default scale is 2, so cells are 16 × 9.6 px.
2. **Brightness:** the shader takes 2 to 4 samples per axis in each cell, converts them to luma (0.299 R + 0.587 G + 0.114 B), then applies gamma, brightness (`+b/200`), contrast (`(v − 0.5) × (c + 100)/100 + 0.5`), an optional mapping curve and invert.
3. **Character:** `index = floor(brightness × charset length)`, with the charset ordered from empty to dense (default `" .:-=+*#%@"`). An optional mode also compares each cell's pattern against the glyph shapes, but it's off by default.
4. **Colour:** the same adjustments are applied to the cell colour, followed by saturation, hue rotation and a colour mode (original, grayscale, black and white, sepia, or a single custom colour).
5. **Draw:** the glyph is drawn as a mask over the background colour. A spacing setting shrinks every glyph and leaves a gap around it.

### 7.3 What we built from it

- **The Classic style** ([`src/classic.js`](../src/classic.js)) follows those same steps in Canvas 2D.
  - Each cell's colour is averaged from 3 × 3 samples. That's computed once per picture, scale and output width.
  - Every other slider only re-runs the cheap per-cell colour maths and redraws.
  - Small pictures are drawn at least 1200 px wide, so even a 474 px Pinterest image gets about 125 columns at scale 2.
- **Character sets:** standard, detailed (70 characters), blocks, minimal, binary, letters, numbers, dots, math and custom.
- **Settings:** scale, spacing, output width, brightness, contrast, saturation, hue, gamma, sharpness, invert, colour mode, character colour and background.
- **Glow** is the previous style (sections 1–6). It's kept as a second style, because its automatic background removal still suits cut-out subjects better.
- **UI:** a three-column studio.
  - Left column: input and style.
  - Middle: the canvas, with fit, 1:1 and zoom controls.
  - Right column: settings and export (PNG, TXT, copy text).
  - Presets give a quick starting point. Settings are saved in the browser.
