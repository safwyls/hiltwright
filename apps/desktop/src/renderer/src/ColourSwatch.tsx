// A colour setting: its swatch and the picker behind it. A style and a saber keep a colour as LED values, which look far
// brighter lit than the same numbers do on a screen. The swatch and the picker show the colour as the lit blade does,
// and what is picked is turned into the LED values that look like that (core's swatchHex and swatchToLed), so the colour
// picked is the colour on the blade. Everything outside this file and colourSq goes on in LED values.

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { swatchHex, swatchToLed } from '@hiltwright/core';

/** The style of a small square in the colour that `led` looks lit. */
export const colourSq = (led: string, size = 14, glow = 8): CSSProperties => { const c = swatchHex(led); return { width: size, height: size, ['--c' as string]: c, background: c, boxShadow: `0 0 ${glow}px ${c}` }; };

export function ColourSwatch({ led, label, size = 14, className = '', style, title, disabled, children, onMove, onChosen, onLeave }: {
  /** The LED values as #rrggbb. */
  led: string;
  label: string;
  size?: number; className?: string; style?: CSSProperties; title?: string; disabled?: boolean;
  /** What stands beside the square; a function is given the colour as it is shown. */
  children?: ReactNode | ((shown: string) => ReactNode);
  /** Every colour the picker passes over while it is dragged, as LED values (React's onChange runs on every input event). */
  onMove: (led: string) => void;
  /** The picker is let go of (the input's own change event, which React does not pass on separately). */
  onChosen?: (led: string) => void;
  /** The swatch loses focus. */
  onLeave?: (led: string) => void;
}) {
  // LED values are whole numbers, so a dark colour comes back from them a step or two off. While it is still the one that
  // was picked, the picker keeps showing exactly that: else its marker would creep away from the pointer.
  const [picked, setPicked] = useState<string | null>(null);
  const shown = picked && swatchToLed(picked) === led.toLowerCase() ? picked : swatchHex(led);
  const ref = useRef<HTMLInputElement>(null);
  const chosen = useRef(onChosen); chosen.current = onChosen;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const h = () => chosen.current?.(swatchToLed(el.value));
    el.addEventListener('change', h);
    return () => el.removeEventListener('change', h);
  }, []);
  return (
    <label className={`swatch ${className}`} style={style} title={title}>
      <span className="sq" style={{ width: size, height: size, ['--c' as string]: shown, background: shown, boxShadow: `0 0 8px ${shown}` }} />
      {typeof children === 'function' ? children(shown) : children}
      <input ref={ref} type="color" value={shown} data-led={led} disabled={disabled} aria-label={label}
        onChange={(e) => { setPicked(e.target.value); onMove(swatchToLed(e.target.value)); }} onBlur={(e) => onLeave?.(swatchToLed(e.target.value))} />
    </label>
  );
}
