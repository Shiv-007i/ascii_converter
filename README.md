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
2. **Background removal:** if the border is a flat colour or a smooth gradient, it's flood-filled from the edges and removed. The fill stops at the subject's outline, so a white subject on a white background survives.
3. **Outlines:** a Sobel edge filter finds edges, and cells on an edge get direction-matched characters (`- \ | /`).
4. **Brightness:** each cell's colour is averaged from 4×4 samples. In photos, brightness is a blend of a linear stretch, clipped histogram equalisation and local contrast, so dark, moody photos keep their detail. Cut-outs use the linear stretch over the subject.
5. **Character:** brighter cells get denser characters from the ramp `@#S08Xx+=-;:. `. Only truly black areas of photos are left empty. Cut-outs show the whole subject, and background seen through gaps inside it is removed too.
6. **Backdrop:** a blurred, dimmed copy of the image (or just the subject, when the background was removed) is drawn first. Each character is then drawn on top in its cell's colour, with extra contrast and a minimum brightness so it stands out.
