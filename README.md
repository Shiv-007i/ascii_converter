# ascii/converter

Drop an image in and get it back as coloured ASCII art. Everything runs in the browser, and the image is never uploaded.

## Run it

```
npm install
npm run dev
```

## How it works

The conversion lives in [`src/ascii.js`](src/ascii.js). For the in-depth reasoning and a comparison with ascii-magic.com, see [docs/ascii-magic-analysis.md](docs/ascii-magic-analysis.md).

1. **Grid:** the picture is drawn at its on-screen width, up to 1280 px, and split into 11 px character cells. Rows touch, with no line gaps.
2. **Brightness:** each cell's colour is averaged from 3×3 samples. Its brightness is then normalised to the image's own range (1st to 99th percentile).
3. **Shadow cut:** cells below 42 % brightness get no character, which keeps dark areas clean.
4. **Character:** brighter cells get denser characters from the ramp `@#S08Xx+=-;:. `.
5. **Backdrop:** a blurred, slightly dimmed copy of the image is drawn first. Each character is then drawn on top in its cell's colour, with extra contrast and lifted slightly toward white so it stands out.
