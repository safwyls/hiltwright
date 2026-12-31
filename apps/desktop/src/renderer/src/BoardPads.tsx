// The board's pads, drawn where they are, with what this saber has on each. The pin table lists the same pins by their
// config names; this is for finding one on the board in your hand. Positions are core's BOARD_PADS; the outline and the
// parts on it (the FETs, chip, buttons, connector and SD card) are only there to show which side and which way round the
// board is, and were measured from photos of a V3; a V2 has its FETs and card in the same places. Given `onToggle`, the
// pads are switches (PadPicker.tsx).

import type { KeyboardEvent } from 'react';
import { BOARD_PADS, boardPads, type BoardModel, type BoardPad, type SaberConfigModel } from '@hiltwright/core';
import { padUses, type PadUse } from './hardwareModel';
import { padNames, solderedOn } from './padGuess';

/** Wide enough for the longest label beside the board, "Blades 7, 8 Data 1", in the widest of the themes' fonts. */
const W = 326;
/** The distance between two pads, and the board's outline: 6 steps between the two edges' pads, as on the real one. */
const STEP = 18;
const EDGE = 9;
const BW = 6 * STEP + 2 * EDGE, BH = 12 * STEP + 2 * EDGE;
const BX = (W - BW) / 2, BY = 36;
/** How far the card stands out past the board's bottom edge, behind the USB connector. */
const CARD = 23;
const rowY = (i: number) => BY + EDGE + i * STEP;
/** The four pads along the top edge, two each side of the middle. */
const TOP_X = [1, 2].map((n) => BX + EDGE + n * STEP).concat([2, 1].map((n) => BX + BW - EDGE - n * STEP));
/** Their names stand above the side names, joined to the pad by a line: the inner pads on the upper row. */
const TOP_Y = [24, 8, 8, 24];
/** The FETs that switch the LED pads, three on each side in the same places: their middles, in steps from the first pad. */
const FETS = [[1.12, 1], [3, 0.12], [4.88, 1]];
const FET = 22;
/** The processor on each board, as parts of the outline: x, y, width, height. */
const CHIP: Record<BoardModel, [number, number, number, number]> = { V2: [0.32, 0.54, 0.42, 0.22], V3: [0.26, 0.56, 0.32, 0.17] };

interface PadProps {
  x: number; y: number; pad: BoardPad; use?: PadUse; side: 'left' | 'right';
  /** Where the name stands, when not beside the pad. */
  ly?: number;
  on: boolean;
  /** Marked as having solder. */
  solder?: boolean;
  /** The marks and the wiring disagree about this pad. */
  gap?: boolean;
  /** Another blade's pads are being pointed out. */
  quiet?: boolean;
  onToggle?: () => void;
}
function Pad({ x, y, pad, use, side, ly = y, on, solder, gap, quiet, onToggle }: PadProps) {
  const left = side === 'left';
  const tx = left ? BX - 5 : BX + BW + 5;
  const name = <tspan className="nm">{pad.label}</tspan>;
  const words = use && on ? <tspan className="use">{use.short}</tspan> : gap && <tspan className="use">not used</tspan>;
  const bad = on && !!use?.bad;
  const toggle = onToggle && {
    role: 'checkbox', tabIndex: 0, 'aria-checked': on, 'aria-label': [pad.label, pad.where].filter(Boolean).join(' '), onClick: onToggle,
    onKeyDown: (e: KeyboardEvent) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onToggle(); } },
  };
  return (
    <g className={`bpad${on ? ' on' : ''}${bad ? ' bad' : ''}${solder ? ' solder' : ''}${gap && !bad ? ' gap' : ''}${quiet ? ' quiet' : ''}${onToggle ? ' tap' : ''}`} data-pad={pad.id} {...toggle}>
      {/* SDA and SCL are never free: the board's own motion sensor is on them. */}
      {pad.pin && !onToggle && <title>{`${pad.label} · ${pad.pin} · ${use ? use.words : pad.pin.startsWith('i2c') ? 'the motion sensor' : gap ? 'not in the wiring' : 'free'}${gap ? (solder ? ' · has solder' : ' · no solder marked') : ''}`}</title>}
      <rect x={left ? 1 : BX + BW - 2 * EDGE} y={ly - STEP / 2 + 0.5} width={BX + 2 * EDGE - 1} height={STEP - 1} rx={2} className="hit" />
      {ly !== y && <path className="lead" d={`M${left ? BX - 2 : BX + BW + 2} ${ly}H${x}V${y}`} />}
      <rect className="plate" x={x - 6} y={y - 6} width={12} height={12} rx={2.5} />
      {bad ? <path className="cross" d={`M${x - 3} ${y - 3}l6 6m0 -6l-6 6`} />
        : gap ? <text className="ask" x={x} y={y + 0.5} textAnchor="middle" dominantBaseline="central">?</text>
          : <circle className="hole" cx={x} cy={y} r={2.7} />}
      {/* The pad's name is always the word nearest the board. */}
      <text x={tx} y={ly} textAnchor={left ? 'end' : 'start'} dominantBaseline="central">{left ? <>{words}{words && ' '}{name}</> : <>{name}{words && ' '}{words}</>}</text>
    </g>
  );
}

export function PadDrawing({ board, uses, marked, onToggle, focus, back = false }: {
  board: BoardModel;
  uses: Map<string, PadUse>;
  /** The pads marked as having solder, by id. With onToggle these are the switches that are on; without, the pads in use are. */
  marked?: ReadonlySet<string>;
  onToggle?: (id: string) => void;
  /** A blade whose pads stand out from the rest, by id. */
  focus?: string | null;
  /** Draw the side with the SD card: the same board turned over, so left and right swap. */
  back?: boolean;
}) {
  const pads = BOARD_PADS[board];
  const left = back ? pads.right : pads.left;
  const right = back ? pads.left : pads.right;
  const top = back ? [...pads.top].reverse() : pads.top;
  const [cx, cy, cw, ch] = CHIP[board];
  const focused = !!focus && [...uses.values()].some((u) => u.blades.includes(focus));
  const props = (pad: BoardPad) => {
    const use = pad.pin ? uses.get(pad.pin) : undefined;
    const solder = !!marked?.has(pad.id);
    // A power, speaker or debug pad is in no config, so solder there is never a disagreement.
    const gap = !onToggle && !!marked?.size && !!pad.pin && solder !== !!use;
    return { pad, use, solder, gap, on: onToggle ? solder : !!use, quiet: focused && !gap && !use?.blades.includes(focus!), onToggle: onToggle && (() => onToggle(pad.id)) };
  };
  const used = [...left, ...top, ...right].flatMap((p) => { const u = p.pin && uses.get(p.pin); return u ? [`${p.label}: ${u.words}${u.bad ? ' (problem)' : ''}`] : []; });
  // The marks and the question marks in words, for a screen reader and for the assistant, which reads this drawing by its label (pageText.ts).
  const off = boardPads(board).filter((p) => props(p).gap).map((p) => `${p.label} (${marked!.has(p.id) ? 'has solder, not in the wiring' : 'in the wiring, no solder marked'})`);
  const solder = marked?.size ? ` Marked as soldered: ${padNames(board, marked).join(', ')}.${off.length ? ` With a question mark: ${off.join('; ')}.` : ''}` : '';
  const name = `Proffieboard ${board} pads, USB connector at the bottom${back ? ', seen from the SD card side' : ''}`;
  return (
    <svg className="bpads" viewBox={`0 0 ${W} ${BY + BH + CARD + 2}`} role={onToggle ? 'group' : 'img'} aria-label={onToggle ? name : `${name}. In use: ${used.join('; ')}.${solder}`}>
      {/* On the USB side the card is behind the board, and only its end shows. */}
      {!back && <rect className="card" x={BX + EDGE + 0.6 * STEP} y={BY + BH - 6} width={4.4 * STEP} height={CARD + 6} rx={2.5} />}
      <rect className="pcb" x={BX} y={BY} width={BW} height={BH} rx={4} />
      {FETS.map(([fx, fy]) => {
        const x = BX + EDGE + fx * STEP, y = rowY(fy);
        return <g key={fx}><rect className="part" x={x - FET / 2} y={y - FET / 2} width={FET} height={FET} rx={1} /><text className="silk" x={x} y={y} textAnchor="middle" dominantBaseline="central">FET</text></g>;
      })}
      {back ? <>
        {/* The designer's name, where and as the board prints it. */}
        <text className="silk by" x={BX + EDGE + 3.1 * STEP} y={rowY(7)} textAnchor="middle" dominantBaseline="central">by Fredrik Hubinette</text>
        {/* The card in its slot. The slot's bottom edge is cut back in the middle, where a finger takes the card. */}
        <rect className="card" x={BX + EDGE + STEP} y={rowY(10)} width={4.4 * STEP} height={BY + BH + CARD - rowY(10)} rx={2.5} />
        <path className="usb" d={`M${BX + EDGE + 0.75 * STEP} ${rowY(7.4)}h${4.7 * STEP}v${4.6 * STEP}h-6v${-0.75 * STEP}h${12 - 4.7 * STEP}v${0.75 * STEP}h-6z`} />
        <text className="usbt" x={BX + EDGE + 3.1 * STEP} y={rowY(9.3)} textAnchor="middle" dominantBaseline="central">SD CARD</text>
      </> : <>
        <rect className="part" x={BX + BW * cx} y={BY + BH * cy} width={BW * cw} height={BH * ch} rx={1.5} />
        {[0.31, 0.69].map((f, i) => (
          <g key={f}>
            <rect className="part" x={BX + BW * f - 9} y={BY + BH * 0.2} width={18} height={11} rx={1.5} />
            <circle className="knob" cx={BX + BW * f} cy={BY + BH * 0.2 + 5.5} r={3} />
            <text className="silk" x={BX + BW * f} y={BY + BH * 0.2 + 18} textAnchor="middle" dominantBaseline="central">{['BOOT', 'RESET'][i]}</text>
          </g>
        ))}
        <rect className="usb" x={BX + BW * 0.28} y={BY + BH * 0.865} width={BW * 0.44} height={BH * 0.185} rx={2} />
        <text className="usbt" x={BX + BW / 2} y={BY + BH * 0.96} textAnchor="middle" dominantBaseline="central">USB</text>
      </>}
      {top.map((p, i) => <Pad key={p.label} x={TOP_X[i]} y={rowY(0)} ly={TOP_Y[i]} side={i < 2 ? 'left' : 'right'} {...props(p)} />)}
      {left.map((p, i) => <Pad key={`l${i}`} x={BX + EDGE} y={rowY(i)} side="left" {...props(p)} />)}
      {right.map((p, i) => <Pad key={`r${i}`} x={BX + BW - EDGE} y={rowY(i)} side="right" {...props(p)} />)}
    </svg>
  );
}

/** This saber's wiring on its board, as it is now: every change on the page shows here at once. */
export function BoardPads({ model, focus }: { model: SaberConfigModel; focus?: string | null }) {
  const uses = padUses(model);
  const marked = solderedOn(model);
  return <>
    <PadDrawing board={model.board} uses={uses} marked={marked} focus={focus} />
    <span className="hint">Marked pads are the ones this saber uses. {marked.size > 0 && 'A silver middle is a pad you marked as soldered, and a “?” is one where the solder and the wiring disagree. '}The drawing shows the side with the USB connector: on the SD card side, left and right swap.</span>
    {/* So it is on the V3.7 in the designer's own photo; Artekit's V3.9 prints Free1. */}
    {model.board === 'V3' && (uses.has('blade5Pin') || uses.has('blade7Pin')) && <span className="hint">{FREE3_TWICE}</span>}
  </>;
}
export const FREE3_TWICE = 'A V3.7 board can have “Free3” printed on two pads. The one between Data 2 and Data 3 is Free 1.';
