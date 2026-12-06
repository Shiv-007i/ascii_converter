# ascii/converter

Drop an image in and get it back as coloured ASCII art. Everything runs in the browser, and the image is never uploaded.

## Run it

```
npm install
npm run dev
```

## How it works

The conversion lives in [`src/ascii.js`](src/ascii.js):

1. The image is split into a grid of character cells (140 columns). Fewer rows are used than columns, because characters are taller than they are wide.
2. Each cell's colour is averaged over a 4×4 block of samples.
3. The cell's brightness picks a character from a ramp, ` .,:;i1tfLCG08@`, so bright areas get dense characters. Brightness is stretched first so the full ramp gets used.
4. Each character is drawn on a `<canvas>` in its cell's original colour. Transparent areas are left blank.
