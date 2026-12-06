import { useCallback, useEffect, useRef, useState } from 'react';
import { imageToAscii, loadImage, renderAscii } from './ascii.js';

export default function App() {
  const [art, setArt] = useState(null);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef(null);
  const canvasRef = useRef(null);
  const mainRef = useRef(null);

  const handleFile = useCallback(async (file) => {
    setError('');
    if (!file || !file.type.startsWith('image/')) {
      setError('Please drop an image file (PNG, JPG, WebP, GIF or SVG).');
      return;
    }
    try {
      const img = await loadImage(file);
      // Draw at the width it will be shown, so characters stay at their real size.
      const maxWidth = Math.min(1280, mainRef.current?.clientWidth || 1280);
      setArt(imageToAscii(img, { maxWidth }));
      setFileName(file.name);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  // Draw once the canvas for the result is on the page.
  useEffect(() => {
    if (art && canvasRef.current) renderAscii(canvasRef.current, art);
  }, [art]);

  // Pasting an image (Ctrl+V) works anywhere on the page.
  useEffect(() => {
    const onPaste = (e) => {
      const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
      if (item) handleFile(item.getAsFile());
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleFile]);

  const onDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    handleFile(e.dataTransfer.files[0]);
  };

  const reset = () => {
    setArt(null);
    setFileName('');
    setError('');
  };

  return (
    <div className="page">
      <header className="header">
        <h1 className="logo">
          ascii<span className="accent">/</span>converter
        </h1>
        <p className="tagline">turn any image into ascii art, right in your browser</p>
      </header>

      <main ref={mainRef}>
        {!art ? (
          <button
            type="button"
            className={`dropzone${dragging ? ' dragging' : ''}`}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <pre className="drop-art" aria-hidden="true">{`  .-------------.
  |  .   .  :@@  |
  |   :%%: .@@@  |
  |  :%%%%%::    |
  '-------------'`}</pre>
            <span className="drop-title">drop an image here</span>
            <span className="drop-hint">
              or <span className="link">pick a file</span>, or paste one with Ctrl+V
            </span>
            <span className="drop-formats">png · jpg · webp · gif · svg</span>
          </button>
        ) : (
          <section className="result">
            <div className="result-bar">
              <span className="file-name" title={fileName}>{fileName}</span>
              <span className="meta">
                {art.cols} × {art.rows} characters
              </span>
              <button type="button" className="again" onClick={reset}>
                convert another
              </button>
            </div>
            <canvas ref={canvasRef} className="art" aria-label={`ASCII version of ${fileName}`} />
          </section>
        )}

        {error && <p className="error">{error}</p>}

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
      </main>

      <footer className="footer">your image never leaves your device</footer>
    </div>
  );
}
