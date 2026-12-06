import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { imageToAscii, loadImage, renderAscii } from './ascii.js';
import { CHARSETS, CLASSIC_DEFAULTS, COLOR_MODES, renderClassic, sampleCells } from './classic.js';

const STYLES = [
  { id: 'classic', name: 'Classic', note: 'crisp characters in the image colours, every setting adjustable' },
  { id: 'glow', name: 'Glow', note: 'automatic: removes plain backgrounds, outlines, soft blurred backdrop' },
];

const PRESETS = [
  { name: 'Default', set: {} },
  { name: 'Fine detail', set: { charset: 'detailed', scale: 1.25 } },
  { name: 'Blocks', set: { charset: 'blocks', scale: 1.5 } },
  { name: 'Terminal', set: { colorMode: 'custom', customColor: '#4dff88', contrast: 15 } },
  { name: 'Binary', set: { charset: 'binary', colorMode: 'custom', customColor: '#39d0ff', scale: 1.5 } },
  { name: 'Neon', set: { charset: 'letters', saturation: 70, contrast: 20, brightness: 10 } },
  { name: 'Newsprint', set: { charset: 'detailed', invert: true, contrast: 25, colorMode: 'custom', customColor: '#1b1b1b', background: '#efebe1', scale: 1.25 } },
  { name: 'Sepia', set: { colorMode: 'sepia', gamma: 1.2, spacing: 0.2 } },
];

const STORE_KEY = 'ascii-converter:v2';

function loadStored() {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY));
    return { style: v?.style === 'glow' ? 'glow' : 'classic', settings: { ...CLASSIC_DEFAULTS, ...v?.settings } };
  } catch {
    return { style: 'classic', settings: { ...CLASSIC_DEFAULTS } };
  }
}

function Section({ title, children, aside }) {
  return (
    <section className="section">
      <h2 className="section-title">
        <span>{title}</span>
        {aside}
      </h2>
      {children}
    </section>
  );
}

function Slider({ label, value, min, max, step, onChange, reset, format = (v) => v }) {
  return (
    <label className="control" onDoubleClick={() => onChange(reset)} title="double-click to reset">
      <span className="control-row">
        <span>{label}</span>
        <span className={`value${value !== reset ? ' changed' : ''}`}>{format(value)}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function Select({ label, value, options, onChange }) {
  return (
    <label className="control">
      <span className="control-row">
        <span>{label}</span>
      </span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  );
}

function Swatch({ label, value, onChange }) {
  return (
    <label className="control swatch">
      <span>{label}</span>
      <span className="swatch-input">
        <span className="hex">{value}</span>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      </span>
    </label>
  );
}

const signed = (v) => (v > 0 ? `+${v}` : `${v}`);

export default function App() {
  const [style, setStyle] = useState(() => loadStored().style);
  const [settings, setSettings] = useState(() => loadStored().settings);
  const [image, setImage] = useState(null); // { img, name, thumb }
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [zoom, setZoom] = useState('fit');
  const [result, setResult] = useState(null); // { cols, rows, width, height, text, ms }
  const [stage, setStage] = useState({ w: 800, h: 600 });
  const [copied, setCopied] = useState(false);
  const inputRef = useRef(null);
  const canvasRef = useRef(null);
  const stageRef = useRef(null);

  const set = (patch) => setSettings((s) => ({ ...s, ...patch }));

  useEffect(() => {
    localStorage.setItem(STORE_KEY, JSON.stringify({ style, settings }));
  }, [style, settings]);

  const handleFile = useCallback(async (file) => {
    setError('');
    if (!file || !file.type.startsWith('image/')) {
      setError('That is not an image. Try PNG, JPG, WebP, GIF or SVG.');
      return;
    }
    try {
      const img = await loadImage(file);
      setImage((prev) => {
        if (prev) URL.revokeObjectURL(prev.thumb);
        return { img, name: file.name, thumb: URL.createObjectURL(file) };
      });
      setZoom('fit');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  // Cell colours only change with the picture, scale and output width.
  const sample = useMemo(
    () => (image && style === 'classic' ? sampleCells(image.img, settings.scale, settings.outputWidth) : null),
    [image, style, settings.scale, settings.outputWidth],
  );
  const glowArt = useMemo(() => (image && style === 'glow' ? imageToAscii(image.img) : null), [image, style]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const t0 = performance.now();
    let info = null;
    if (sample) info = renderClassic(canvas, sample, settings);
    else if (glowArt) info = renderAscii(canvas, glowArt);
    if (info) setResult({ ...info, ms: Math.round(performance.now() - t0) });
  }, [sample, glowArt, settings]);

  // Keep track of the space in the middle column, for "fit".
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setStage({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Paste (Ctrl+V) and drop work anywhere on the page.
  useEffect(() => {
    const onPaste = (e) => {
      const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
      if (item) handleFile(item.getAsFile());
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleFile]);

  const dropHandlers = {
    onDragOver: (e) => {
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
    },
    onDrop: (e) => {
      e.preventDefault();
      setDragging(false);
      handleFile(e.dataTransfer.files[0]);
    },
  };

  const pick = () => inputRef.current?.click();
  const baseName = (image?.name || 'image').replace(/\.[^.]+$/, '');

  const download = (blob, ext) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${baseName}-ascii.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const exportPng = () => canvasRef.current?.toBlob((b) => b && download(b, 'png'), 'image/png');
  const exportTxt = () => result && download(new Blob([result.text()], { type: 'text/plain' }), 'txt');
  const copyText = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result.text());
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  // Display size of the canvas.
  let displayW = 0;
  if (result) {
    const pad = 48;
    displayW =
      zoom === 'fit'
        ? Math.min(result.width, stage.w - pad, ((stage.h - pad) * result.width) / result.height)
        : result.width * zoom;
    displayW = Math.max(40, displayW);
  }
  const zoomPct = result ? Math.round((displayW / result.width) * 100) : 100;
  const stepZoom = (dir) => {
    const levels = [0.25, 0.5, 0.75, 1, 1.5, 2, 3];
    const cur = zoomPct / 100;
    const next = dir > 0 ? levels.find((l) => l > cur + 0.01) : [...levels].reverse().find((l) => l < cur - 0.01);
    if (next) setZoom(next);
  };

  const s = settings;
  const classic = style === 'classic';

  return (
    <div className={`studio${dragging ? ' dragging' : ''}`} {...dropHandlers}>
      <header className="topbar">
        <div className="brand">
          ascii<span className="accent">/</span>converter
        </div>
        <span className="topbar-note">image → text art · runs on your device, nothing is uploaded</span>
      </header>

      {/* Left: input and style */}
      <aside className="panel panel-left">
        <Section title="Input">
          <button type="button" className={`input-drop${image ? ' has-image' : ''}`} onClick={pick}>
            {image ? (
              <>
                <img src={image.thumb} alt="" className="thumb" />
                <span className="input-name" title={image.name}>
                  {image.name}
                </span>
                <span className="input-hint">click, drop or paste to replace</span>
              </>
            ) : (
              <>
                <span className="input-plus">+</span>
                <span className="input-hint">drop · click · Ctrl+V</span>
              </>
            )}
          </button>
          {image && (
            <div className="input-meta">
              {image.img.naturalWidth} × {image.img.naturalHeight} px
            </div>
          )}
        </Section>

        <Section title="Style">
          <div className="list">
            {STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                className={`list-item${style === st.id ? ' active' : ''}`}
                onClick={() => setStyle(st.id)}
              >
                <span className="list-name">{st.name}</span>
                <span className="list-note">{st.note}</span>
              </button>
            ))}
          </div>
        </Section>

        {classic && (
          <Section title="Presets">
            <div className="chips">
              {PRESETS.map((p) => (
                <button key={p.name} type="button" className="chip" onClick={() => setSettings({ ...CLASSIC_DEFAULTS, ...p.set })}>
                  {p.name}
                </button>
              ))}
            </div>
          </Section>
        )}
      </aside>

      {/* Centre: the picture */}
      <main className="stage-wrap">
        <div className="stage-bar">
          <span className={`status-dot${result ? ' on' : ''}`} />
          <span className="status">
            {error ? (
              <span className="error">{error}</span>
            ) : result && image ? (
              <>
                {result.cols} × {result.rows} chars · {result.width} × {result.height} px · {result.ms} ms
              </>
            ) : (
              'waiting for an image'
            )}
          </span>
          {result && image && (
            <span className="zoom">
              <button type="button" onClick={() => stepZoom(-1)} aria-label="zoom out">
                −
              </button>
              <span className="zoom-pct">{zoomPct}%</span>
              <button type="button" onClick={() => stepZoom(1)} aria-label="zoom in">
                +
              </button>
              <button type="button" className={zoom === 'fit' ? 'active' : ''} onClick={() => setZoom('fit')}>
                fit
              </button>
              <button type="button" className={zoom === 1 ? 'active' : ''} onClick={() => setZoom(1)}>
                1:1
              </button>
            </span>
          )}
        </div>

        <div className="stage" ref={stageRef}>
          {image ? (
            <div className="canvas-holder">
              <canvas ref={canvasRef} className="art" style={{ width: displayW }} aria-label={`ASCII version of ${image.name}`} />
            </div>
          ) : (
            <button type="button" className="empty" onClick={pick}>
              <pre className="empty-art" aria-hidden="true">{`      .:-=+*#%@@%#*+=-:.
   .-+#@@@@@@@@@@@@@@@#+-.
  :*@@@%*=-:.    .:-=*%@@@*:
 =@@@*-     drop       -*@@@=
 =@@@*-   an image     -*@@@=
  :*@@@%*=-:.    .:-=*%@@@*:
   .-+#@@@@@@@@@@@@@@@#+-.
      .:-=+*#%@@%#*+=-:.`}</pre>
              <span className="empty-title">drop an image anywhere</span>
              <span className="empty-hint">
                or <span className="link">pick a file</span> · paste with Ctrl+V
              </span>
            </button>
          )}
          {dragging && <div className="drop-overlay">release to convert</div>}
        </div>
      </main>

      {/* Right: settings and export */}
      <aside className="panel panel-right">
        {classic ? (
          <>
            <Section
              title="Characters"
              aside={
                <button type="button" className="reset" onClick={() => setSettings({ ...CLASSIC_DEFAULTS })}>
                  reset all
                </button>
              }
            >
              <Slider label="Scale" value={s.scale} min={0.5} max={6} step={0.25} reset={2} onChange={(v) => set({ scale: v })} />
              <Slider label="Spacing" value={s.spacing} min={0} max={1} step={0.05} reset={0} onChange={(v) => set({ spacing: v })} format={(v) => v.toFixed(2)} />
              <Select
                label="Character set"
                value={s.charset}
                options={Object.fromEntries(Object.entries(CHARSETS).map(([k, v]) => [k, v.label]))}
                onChange={(v) => set({ charset: v })}
              />
              {s.charset === 'custom' ? (
                <label className="control">
                  <span className="control-row">
                    <span>Custom characters</span>
                    <span className="value">light → dense</span>
                  </span>
                  <input type="text" className="text" value={s.customChars} onChange={(e) => set({ customChars: e.target.value })} />
                </label>
              ) : (
                <div className="ramp" title="light → dense">
                  {CHARSETS[s.charset].chars}
                </div>
              )}
              <Slider
                label="Output width"
                value={s.outputWidth}
                min={0}
                max={3200}
                step={80}
                reset={0}
                onChange={(v) => set({ outputWidth: v })}
                format={(v) => (v === 0 ? 'auto' : `${v}px`)}
              />
            </Section>

            <Section title="Image">
              <Slider label="Brightness" value={s.brightness} min={-100} max={100} step={1} reset={0} onChange={(v) => set({ brightness: v })} format={signed} />
              <Slider label="Contrast" value={s.contrast} min={-100} max={100} step={1} reset={0} onChange={(v) => set({ contrast: v })} format={signed} />
              <Slider label="Saturation" value={s.saturation} min={-100} max={100} step={1} reset={0} onChange={(v) => set({ saturation: v })} format={signed} />
              <Slider label="Hue" value={s.hue} min={0} max={360} step={1} reset={0} onChange={(v) => set({ hue: v })} format={(v) => `${v}°`} />
              <Slider label="Gamma" value={s.gamma} min={0.1} max={3} step={0.05} reset={1} onChange={(v) => set({ gamma: v })} format={(v) => v.toFixed(2)} />
              <Slider label="Sharpness" value={s.sharpness} min={0} max={100} step={1} reset={0} onChange={(v) => set({ sharpness: v })} />
              <label className="control toggle">
                <span>Invert</span>
                <input type="checkbox" checked={s.invert} onChange={(e) => set({ invert: e.target.checked })} />
              </label>
            </Section>

            <Section title="Colour">
              <Select label="Mode" value={s.colorMode} options={COLOR_MODES} onChange={(v) => set({ colorMode: v })} />
              {s.colorMode === 'custom' && <Swatch label="Character colour" value={s.customColor} onChange={(v) => set({ customColor: v })} />}
              <Swatch label="Background" value={s.background} onChange={(v) => set({ background: v })} />
            </Section>
          </>
        ) : (
          <Section title="Glow">
            <p className="note">
              Glow picks its own settings for each picture: it removes flat or gradient backgrounds, outlines the subject,
              balances dark photos and draws a blurred copy of the image behind the characters.
            </p>
            <p className="note">Switch to Classic to adjust everything by hand.</p>
          </Section>
        )}

        <Section title="Export">
          <div className="export">
            <button type="button" disabled={!result || !image} onClick={exportPng}>
              PNG
            </button>
            <button type="button" disabled={!result || !image} onClick={exportTxt}>
              TXT
            </button>
            <button type="button" disabled={!result || !image} onClick={copyText}>
              {copied ? 'copied' : 'copy text'}
            </button>
          </div>
        </Section>
      </aside>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          handleFile(e.target.files[0]);
          e.target.value = '';
        }}
      />
    </div>
  );
}
