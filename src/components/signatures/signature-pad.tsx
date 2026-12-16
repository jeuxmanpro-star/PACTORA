"use client";

import { useRef, useState, type PointerEvent } from "react";
import styles from "./signature-studio.module.css";

type Point = { x: number; y: number };
type Stroke = { color: string; width: number; points: Point[] };

const WIDTH = 1200;
const HEIGHT = 400;

export function SignaturePad() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const activeRef = useRef(false);
  const [strokeCount, setStrokeCount] = useState(0);
  const [color, setColor] = useState("#17191d");
  const [width, setWidth] = useState(5);

  function redraw(strokes: Stroke[]) {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.clearRect(0, 0, WIDTH, HEIGHT);
    for (const stroke of strokes) {
      context.strokeStyle = stroke.color;
      context.fillStyle = stroke.color;
      context.lineWidth = stroke.width;
      context.lineCap = "round";
      context.lineJoin = "round";
      if (stroke.points.length === 1) {
        const point = stroke.points[0];
        context.beginPath();
        context.arc(point.x, point.y, stroke.width / 2, 0, Math.PI * 2);
        context.fill();
      } else {
        context.beginPath();
        context.moveTo(stroke.points[0].x, stroke.points[0].y);
        for (const point of stroke.points.slice(1)) context.lineTo(point.x, point.y);
        context.stroke();
      }
    }
  }

  function getPoint(event: PointerEvent<HTMLCanvasElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(WIDTH, (event.clientX - rect.left) * WIDTH / rect.width)),
      y: Math.max(0, Math.min(HEIGHT, (event.clientY - rect.top) * HEIGHT / rect.height)),
    };
  }

  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    activeRef.current = true;
    strokesRef.current = [...strokesRef.current, { color, width, points: [getPoint(event)] }];
    setStrokeCount(strokesRef.current.length);
    redraw(strokesRef.current);
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!activeRef.current) return;
    event.preventDefault();
    const strokes = strokesRef.current;
    const current = strokes[strokes.length - 1];
    if (!current) return;
    current.points.push(getPoint(event));
    const context = canvasRef.current?.getContext("2d");
    const points = current.points;
    if (!context || points.length < 2) return;
    const previous = points[points.length - 2];
    const next = points[points.length - 1];
    context.strokeStyle = current.color;
    context.lineWidth = current.width;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.beginPath();
    context.moveTo(previous.x, previous.y);
    context.lineTo(next.x, next.y);
    context.stroke();
  }

  function finish() { activeRef.current = false; }

  function undo() {
    strokesRef.current = strokesRef.current.slice(0, -1);
    setStrokeCount(strokesRef.current.length);
    redraw(strokesRef.current);
  }

  function clear() {
    strokesRef.current = [];
    setStrokeCount(0);
    redraw([]);
  }

  function exportPng() {
    const canvas = canvasRef.current;
    if (!canvas || !strokesRef.current.length) return;
    const link = document.createElement("a");
    link.download = "signature-dessinee-pactora.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

  return (
    <section className={styles.studio} aria-label="Atelier de signature manuscrite">
      <div className={styles.controls}>
        <label>Couleur de l’encre <input type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label>
        <label>Épaisseur <input type="range" min="1" max="14" value={width} onChange={(event) => setWidth(Number(event.target.value))} /><output>{width}px</output></label>
        <button type="button" className="quiet-button" onClick={undo} disabled={!strokeCount}>Annuler le dernier trait</button>
        <button type="button" className="quiet-button" onClick={clear} disabled={!strokeCount}>Effacer</button>
      </div>
      <div className={styles.pad}>
        <canvas
          ref={canvasRef}
          width={WIDTH}
          height={HEIGHT}
          aria-label="Zone de dessin. Utilisez un doigt, une souris ou un stylet."
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={finish}
          onPointerCancel={finish}
          onLostPointerCapture={finish}
        />
        {!strokeCount && <span>Tracez votre signature ici</span>}
      </div>
      <div className={styles.footer}>
        <p role="status" aria-live="polite">{strokeCount ? `${strokeCount} trait(s) dans votre signature.` : "La zone de dessin est vide."}</p>
        <button type="button" className="primary-button" onClick={exportPng} disabled={!strokeCount}>Exporter en PNG transparent</button>
      </div>
      <p className={styles.note}>Cette image est un élément graphique réutilisable. Elle ne constitue pas, à elle seule, une preuve d’identité ou une signature électronique qualifiée.</p>
    </section>
  );
}
