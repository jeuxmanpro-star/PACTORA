"use client";

import { useRef, useState, type PointerEvent } from "react";

type Point = { x: number; y: number };
type Stroke = { color: string; width: number; points: Point[] };

const WIDTH = 900;
const HEIGHT = 300;

/** Local drawing surface. The signature stays in the browser until the user exports it. */
export function SignaturePad() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activePointerRef = useRef<number | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState("#181918");
  const [width, setWidth] = useState(4);

  function getPoint(event: PointerEvent<HTMLCanvasElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(WIDTH, ((event.clientX - rect.left) / rect.width) * WIDTH)),
      y: Math.max(0, Math.min(HEIGHT, ((event.clientY - rect.top) / rect.height) * HEIGHT)),
    };
  }

  function draw(nextStrokes: Stroke[]) {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    context.clearRect(0, 0, WIDTH, HEIGHT);
    for (const stroke of nextStrokes) {
      const first = stroke.points[0];
      if (!first) continue;
      context.strokeStyle = stroke.color;
      context.fillStyle = stroke.color;
      context.lineWidth = stroke.width;
      context.lineCap = "round";
      context.lineJoin = "round";
      if (stroke.points.length === 1) {
        context.beginPath();
        context.arc(first.x, first.y, stroke.width / 2, 0, Math.PI * 2);
        context.fill();
        continue;
      }
      context.beginPath();
      context.moveTo(first.x, first.y);
      for (const point of stroke.points.slice(1)) context.lineTo(point.x, point.y);
      context.stroke();
    }
  }

  function commit(nextStrokes: Stroke[]) {
    setStrokes(nextStrokes);
    draw(nextStrokes);
  }

  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (activePointerRef.current !== null) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    activePointerRef.current = event.pointerId;
    commit([...strokes, { color, width, points: [getPoint(event)] }]);
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (activePointerRef.current !== event.pointerId) return;
    event.preventDefault();
    const next = strokes.slice();
    const last = next[next.length - 1];
    if (!last) return;
    next[next.length - 1] = { ...last, points: [...last.points, getPoint(event)] };
    setStrokes(next);
    draw(next);
  }

  function end(event: PointerEvent<HTMLCanvasElement>) {
    if (activePointerRef.current !== event.pointerId) return;
    activePointerRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function undo() {
    commit(strokes.slice(0, -1));
  }

  function clear() {
    commit([]);
  }

  function exportPng() {
    const canvas = canvasRef.current;
    if (!canvas || !strokes.length) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "signature-dessinee-pactora.png";
      link.click();
      URL.revokeObjectURL(url);
    }, "image/png");
  }

  return (
    <section className="signature-pad" aria-labelledby="signature-pad-title">
      <div className="signature-studio-heading">
        <p className="eyebrow">ATELIER GRAPHIQUE</p>
        <h2 id="signature-pad-title">Dessiner une signature</h2>
        <p>Tracez avec votre doigt, une souris ou un stylet. Le dessin reste local dans ce navigateur.</p>
      </div>
      <div className="signature-studio-controls">
        <label>
          Encre
          <input type="color" aria-label="Couleur du trait" value={color} onChange={(event) => setColor(event.target.value)} />
        </label>
        <label>
          Épaisseur
          <input type="range" aria-label="Épaisseur du trait" min="1" max="12" value={width} onChange={(event) => setWidth(Number(event.target.value))} />
          <output>{width}px</output>
        </label>
        <button type="button" className="quiet-button" onClick={undo} disabled={!strokes.length}>Annuler le dernier trait</button>
        <button type="button" className="quiet-button" onClick={clear} disabled={!strokes.length}>Effacer</button>
      </div>
      <div className="signature-pad-paper">
        <canvas
          ref={canvasRef}
          width={WIDTH}
          height={HEIGHT}
          aria-label="Zone de dessin de signature"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onLostPointerCapture={() => { activePointerRef.current = null; }}
        />
        {!strokes.length && <span>Votre signature apparaîtra ici</span>}
      </div>
      <div className="signature-pad-footer">
        <p role="status" aria-live="polite">{strokes.length ? `${strokes.length} trait(s) dans le dessin.` : "Aucun trait dessiné."}</p>
        <button type="button" className="primary-button" onClick={exportPng} disabled={!strokes.length}>Exporter en PNG transparent</button>
      </div>
      <p className="signature-studio-note">Cette image est un actif graphique réutilisable. Elle ne constitue pas, à elle seule, une preuve d’identité ni une signature électronique qualifiée.</p>
    </section>
  );
}
