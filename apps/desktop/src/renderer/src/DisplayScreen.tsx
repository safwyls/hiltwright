// A display visualizer as the saber's screen shows it: the same frames, dot for dot, that go on the card, at the same
// speed. Every screen on a page runs off one clock, and one out of view is not drawn.

import { useEffect, useRef, type CSSProperties, type ReactNode, type Ref } from 'react';
import { DEFAULT_FPS, displayType, frameCount, monoFrame, type DisplayTypeId, type ScreenSize, type Visualizer } from '@hiltwright/core';
import { screenPainter } from './displayPaint';

type Shown = Pick<Visualizer, 'elements' | 'play' | 'seconds'>;

/** How long a picture that plays once stays dark before the preview plays it again. */
const REST_SECONDS = 0.4;

/** Which frame shows `ms` after a preview started; null in the dark between two goes of one that plays once. */
export function frameAt(v: Pick<Visualizer, 'play' | 'seconds'>, fps: number, ms: number): number | null {
  const n = frameCount(v, fps), i = Math.floor((Math.max(0, ms) / 1000) * fps);
  if (v.play === 'loop') return i % n;
  const at = i % (n + Math.round(REST_SECONDS * fps));
  return at < n ? at : null;
}

// ---- one clock for every screen ----
const watchers = new Set<(now: number) => void>();
let running = 0;
function tick(now: number): void {
  for (const w of watchers) w(now);
  running = watchers.size ? requestAnimationFrame(tick) : 0;
}
export function onClock(fn: (now: number) => void): () => void {
  watchers.add(fn);
  if (!running) running = requestAnimationFrame(tick);
  return () => { watchers.delete(fn); };
}

/** Frames already worked out, for as long as the visualizer they are of is around: an edit makes a new list of elements. */
const made = new WeakMap<Visualizer['elements'], Map<string, Uint8Array>>();
function frameOf(v: Shown, screen: ScreenSize, fps: number, i: number): Uint8Array {
  let all = made.get(v.elements);
  if (!all) { all = new Map(); made.set(v.elements, all); }
  const key = `${v.play}:${v.seconds}:${fps}:${screen.w}x${screen.h}:${i}`;
  let f = all.get(key);
  if (!f) { f = monoFrame(v, screen, fps, i); all.set(key, f); }
  return f;
}

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Props {
  v: Shown;
  type?: DisplayTypeId;
  fps?: number;
  /** What to call it for a screen reader; left out beside its own name. */
  label?: string;
  /** Hold this frame (the editor's playhead) in place of playing. */
  frame?: number;
  /** Play even for someone who asked for less motion: they opened it to see it move. */
  always?: boolean;
  /** Told each frame as it is drawn, for a playhead. */
  onFrame?: (i: number | null) => void;
  style?: CSSProperties;
  /** Laid over the picture, in a box of its own size, which is a little less than the glass when the dots do not fill that. */
  children?: ReactNode;
  /** That box. */
  picture?: Ref<HTMLDivElement>;
}

/** The pixels of the owner's screen that an element's inside covers. */
function pixelsOf(el: HTMLElement): [number, number] {
  const by = window.devicePixelRatio || 1;
  return [Math.round(el.clientWidth * by), Math.round(el.clientHeight * by)];
}

export function DisplayScreen({ v, type = 'oled-128x32', fps = DEFAULT_FPS, label, frame, always, onFrame, style, children, picture }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const screen = displayType(type);
  const now = useRef({ v, fps, frame, onFrame });
  now.current = { v, fps, frame, onFrame };
  const started = useRef(0);
  const last = useRef<Uint8Array | null | undefined>(undefined);
  // Played again from its start when it is given another length, or another way to play.
  useEffect(() => { started.current = performance.now(); }, [v.play, v.seconds]);
  useEffect(() => {
    const c = canvas.current, ctx = c?.getContext?.('2d');
    if (!c || !ctx) return;
    let image: ImageData | null = null, px = new Uint32Array(0), painter: ReturnType<typeof screenPainter> | null = null;
    // The canvas has exactly the pixels it covers, so nothing is scaled once it is drawn.
    const size = (w: number, h: number) => {
      if (w < 1 || h < 1 || (image?.width === w && image.height === h)) return;
      c.width = w; c.height = h;
      image = ctx.createImageData(w, h); px = new Uint32Array(image.data.buffer); painter = screenPainter(screen, w, h);
      const { fit } = painter, o = over.current?.style;
      if (o) { o.left = `${(fit.x / w) * 100}%`; o.top = `${(fit.y / h) * 100}%`; o.width = `${(fit.w / w) * 100}%`; o.height = `${(fit.h / h) * 100}%`; }
      last.current = undefined;
    };
    const draw = (at: number) => {
      if (!image || !painter) return;
      const p = now.current;
      const i = p.frame ?? (still ? (p.v.play === 'loop' ? 0 : Math.floor(frameCount(p.v, p.fps) * 0.4)) : frameAt(p.v, p.fps, at - started.current));
      const bits = i === null ? null : frameOf(p.v, screen, p.fps, i);
      if (bits === last.current) return;
      last.current = bits;
      painter.paint(bits, px);
      ctx.putImageData(image, 0, 0);
      p.onFrame?.(i);
    };
    const still = !always && calm();
    last.current = undefined;
    size(...pixelsOf(c));
    draw(performance.now());
    // Told the size in the screen's own pixels: the window's zoom and Windows' scaling change it as well as the layout.
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver((es) => {
      const d = es[es.length - 1].devicePixelContentBoxSize?.[0];
      size(...(d ? [d.inlineSize, d.blockSize] as [number, number] : pixelsOf(c)));
      draw(performance.now());
    }) : null;
    try { ro?.observe(c, { box: 'device-pixel-content-box' }); } catch { ro?.observe(c); }
    let seen = true;
    const io = typeof IntersectionObserver === 'function' && box.current ? new IntersectionObserver((es) => { seen = es[es.length - 1].isIntersecting; }) : null;
    if (io && box.current) io.observe(box.current);
    const off = onClock((at) => { if (seen) draw(at); });
    return () => { off(); io?.disconnect(); ro?.disconnect(); };
  }, [screen, always]);
  return (
    <div ref={box} className="dscreen" style={{ aspectRatio: `${screen.w} / ${screen.h}`, ...style }}>
      <canvas ref={canvas} width={screen.w} height={screen.h} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} />
      {children && <div ref={(el) => { over.current = el; if (typeof picture === 'function') picture(el); else if (picture) picture.current = el; }} className="dpic">{children}</div>}
    </div>
  );
}

/** A screen with nothing of ours on it: what ProffieOS does there, in words. */
export function BareScreen({ text, type = 'oled-128x32', small }: { text: string; type?: DisplayTypeId; small?: boolean }) {
  const screen = displayType(type);
  return <div className="dscreen bare" style={{ aspectRatio: `${screen.w} / ${screen.h}` }} aria-hidden={small || undefined}>{!small && <span>{text}</span>}</div>;
}
