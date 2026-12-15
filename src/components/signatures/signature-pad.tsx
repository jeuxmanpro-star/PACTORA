"use client";

import { useRef, useState, type PointerEvent } from "react";

type Point = { x: number; y: number };
type Stroke = { color: string; width: number; points: Point[] };

const WIDTH = 900;
const HEIGHT = 300;

export function SignaturePad() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeRef = useRef(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState("#181918");
  const [width, setWidth] = useState(4);

  function point(event: PointerEvent<HTMLCanvasElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * WIDTH / rect.width, y: (event.clientY - rect.top) * HEIGHT / rect.height };
  }
  function redraw(next: Stroke[]) {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.clearRect(0, 0, WIDTH, HEIGHT);
    for (const stroke of next) {
      context.strokeStyle = stroke.color; context.fillStyle = stroke.color;
      context.lineWidth = stroke.width; context.lineCap = "round"; context.lineJoin = "round";
      if (stroke.points.length === 1) {
        context.beginPath(); context.arc(stroke.points[0].x, stroke.points[0].y, stroke.width / 2, 0, Math.PI * 2); context.fill();
      } else {
        context.beginPath(); context.moveTo(stroke.points[0].x, stroke.points[0].y);
        for (const p of stroke.points.slice(1)) context.lineTo(p.x, p.y);
        context.stroke();
      }
    }
  }
  function commit(next: Stroke[]) { setStrokes(next); redraw(next); }
  function start(event: PointerEvent<HTMLCanvasElement>) {
    event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); activeRef.current = true;
    commit([...strokes, { color, width, points: [point(event)] }]);
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!activeRef.current) return;
    const next = strokes.slice(); const last = next[next.length - 1];
    if (!last) return;
    last.points = [...last.points, point(event)]; redraw(next); setStrokes(next);
  }
  function end() { activeRef.current = false; }
  function undo() { commit(strokes.slice(0, -1)); }
  function clear() { commit([]); }
  function download() {
    const canvas = canvasRef.current;
    if (!canvas || !strokes.length) return;
    const link = document.createElement("a"); link.download = "signature-dessinee-pactora.png";
    link.href = canvas.toDataURL("image/png"); link.click();
  }

  return <div className="signature-pad">
    <div className="signature-studio-controls">
      <label>Encre <input type="color" aria-label="Couleur du trait" value={color} onChange={(e) => setColor(e.target.value)}/></label>
      <label>Épaisseur <input type="range" aria-label="Épaisseur du trait" min="1" max="12" value={width} onChange={(e) => setWidth(Number(e.target.value))}/><output>{width}px</output></label>
      <button type="button" className="quiet-button" onClick={undo} disabled={!strokes.length}>Annuler le dernier trait</button>
      <button type="button" className="quiet-button" onClick={clear} disabled={!strokes.length}>Effacer</button>
    </div>
    <div className="signature-pad-paper">
      <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} aria-label="Zone de dessin de signature" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}/>
      {!strokes.length && <span>Dessinez ici avec votre doigt, votre souris ou un stylet</span>}
    </div>
    <button type="button" className="primary-button" onClick={download} disabled={!strokes.length}>Exporter la signature dessinée en PNG</button>
  </div>;
}
