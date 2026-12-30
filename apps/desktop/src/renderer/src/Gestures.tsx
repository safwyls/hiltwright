// Gesture controls, on Wiring under the prop file that decides which there are: turning the blade on and off by moving
// the saber, and force push. One line until it is opened, as most of the page is about pins. The settings are kept in
// plain terms and core (gestures.ts) writes them for the prop in use, so changing the prop keeps what was chosen.
//
// Open, the panel is one list: a line for each movement, with its switches in columns at the right and any setting of
// its own under it, so a setting is never apart from the movement it belongs to.

import { useId, useState, type ReactNode } from 'react';
import { PUSH_LENGTH, SWING_SPEED, gestureSupport, gestureWords, propFamily, tidyGestures, type GestureSettings, type OnGesture, type SaberConfigModel } from '@hiltwright/core';
import { Icon } from './Icon';

const ON: Record<OnGesture, { label: string; hint: string }> = {
  swing: { label: 'Swing', hint: 'Swing the hilt.' },
  twist: { label: 'Twist', hint: 'Twist the hilt one way and back.' },
  stab: { label: 'Stab', hint: 'Jab forward until the tip taps something.' },
  thrust: { label: 'Thrust', hint: 'Push the hilt straight forward, fast.' },
};
/** The props look for a movement across the blade with hardly any turn in it, so a push along the blade does nothing. */
const PUSH = 'Hold the lit blade upright and push the whole saber away from you, for the font’s push sound.';
interface Option { value: number; label: string; says: string }
/** ProffieOS's number for each choice; a number from an installer's config that is none of them is shown as it is. */
const SPEEDS: Option[] = [
  { value: SWING_SPEED.default, label: 'Easy', says: 'A normal swing lights the blade. This is ProffieOS’s own setting.' },
  { value: 350, label: 'Medium', says: 'Only a quick swing lights the blade, so there are fewer accidents.' },
  { value: 500, label: 'Hard', says: 'Only a fast, deliberate swing lights the blade.' },
];
const LENGTHS: Option[] = [
  { value: 2, label: 'Short', says: 'A light shove is enough, so the push sound can also go off by accident.' },
  { value: PUSH_LENGTH.default, label: 'Normal', says: 'The shove has to last a moment to count. This is ProffieOS’s own setting.' },
  { value: 8, label: 'Long', says: 'Only a long, firm shove counts, so a swing or a bump rarely sets the push sound off.' },
];

interface Switch { name: string; on: boolean; onChange: (on: boolean) => void }
function Tog({ id, name, on, onChange }: Switch & { id?: string }) {
  return <button type="button" id={id} className={`tog ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={name} onClick={() => onChange(!on)}><i /></button>;
}

/** One line of the list. With one switch, the words press it too; with two, they could mean either. */
function Line({ label, hint, turnsOn, turnsOff, children }: { label: string; hint: string; /** The switch in the first column. */ turnsOn?: Switch; /** And in the second. */ turnsOff?: Switch; /** What belongs to this line alone. */ children?: ReactNode }) {
  const id = useId();
  const words = <><span className="nm">{label}</span><span className="hint">{hint}</span></>;
  return (
    <div className="gline">
      {turnsOn && turnsOff ? <span className="what">{words}</span> : <label className="what" htmlFor={id}>{words}</label>}
      <span className="cell">{turnsOn && <Tog id={turnsOff ? undefined : id} {...turnsOn} />}</span>
      <span className="cell">{turnsOff && <Tog id={turnsOn ? undefined : id} {...turnsOff} />}</span>
      {children}
    </div>
  );
}

function Choice({ label, options, value, unit, onChange }: { label: string; options: Option[]; value: number; unit: string; onChange: (v: number) => void }) {
  const known = options.find((o) => o.value === value);
  return (
    <div className="gset">
      <span className="nm">{label}</span>
      <div className="seg sm" role="radiogroup" aria-label={label}>
        {options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>)}
      </div>
      <span className="hint">{known ? known.says : `Set to ${value}${unit} by the config file.`}</span>
    </div>
  );
}

export function Gestures({ model, onChange }: { model: SaberConfigModel; onChange: (patch: Pick<SaberConfigModel, 'gestures'>) => void }) {
  const [open, setOpen] = useState(false);
  const family = propFamily(model);
  const can = gestureSupport(family);
  const g = model.gestures ?? {};
  const set = (patch: GestureSettings) => onChange({ gestures: tidyGestures({ ...g, ...patch }) });
  const on = can ? can.on.filter((x) => g.on?.includes(x)) : [];
  const words = gestureWords(family, model.gestures);
  const pushes = !!can && (!!g.push || can.pushWithout !== 'never');
  const turnsOn = (x: OnGesture): Switch => ({ name: `${ON[x].label} to turn on`, on: on.includes(x), onChange: (v) => set({ on: v ? [...(g.on ?? []), x] : (g.on ?? []).filter((y) => y !== x) }) });
  return (
    <section className="bcard" aria-label="Gestures" data-testid="gestures">
      <button type="button" className="row" style={{ gap: 10, width: '100%', padding: '10px 14px', textAlign: 'left' }} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span style={{ display: 'flex', width: 14, height: 14, color: 'var(--mute)' }}><Icon name={open ? 'down' : 'chev'} /></span>
        <b style={{ fontWeight: 600 }}>Gestures</b>
        <span className="hint grow" style={{ minWidth: 0 }}>{!can ? 'Not with this prop file' : words ? `${words[0].toUpperCase()}${words.slice(1)}` : 'None. Turn the blade on or off by moving the saber.'}</span>
      </button>
      {open && !can && (
        <div className="small dim" style={{ padding: '2px 14px 14px' }}>{family === 'default'
          ? 'The ProffieOS default prop has no gestures to turn on. Choose Fett263, SA22C, BC or Shadowfoil SF24 as the prop file to use them.'
          : 'Hiltwright does not know this prop file’s options, so any gestures the prop has are set in the file itself.'}</div>
      )}
      {open && can && (
        <div className="glist">
          <div role="group" aria-label="Turn the blade on or off">
            <div className="gline head"><span>Movement</span><span className="cell">Turn on</span><span className="cell">Turn off</span></div>
            {can.on.map((x) => (
              <Line key={x} {...ON[x]} turnsOn={turnsOn(x)} turnsOff={x === 'twist' ? { name: 'Twist to turn off', on: !!g.twistOff, onChange: (v) => set({ twistOff: v }) } : undefined}>
                {x === 'swing' && on.includes('swing') && <Choice label="How hard to swing" options={SPEEDS} value={g.swingSpeed ?? SWING_SPEED.default} unit=" degrees a second" onChange={(v) => set({ swingSpeed: v })} />}
              </Line>
            ))}
          </div>
          {on.length > 0 && (
            <div role="group" aria-label="When a gesture turns the blade on">
              <div className="gline head"><span>When a gesture turns the blade on</span></div>
              {can.preon && <Line label="Play the preon first" hint="Otherwise the blade lights at once, without the font’s preon sound." turnsOn={{ name: 'Play the preon first', on: !!g.preon, onChange: (v) => set({ preon: v }) }} />}
              <Line label="Start Battle Mode too" hint="In Battle Mode, a clash you hold becomes a lockup without pressing a button." turnsOn={{ name: 'Start Battle Mode too', on: !!g.battleMode, onChange: (v) => set({ battleMode: v }) }} />
            </div>
          )}
          <div role="group" aria-label="Force push">
            <div className="gline head"><span>While the blade is on</span></div>
            <Line label="Force push" hint={`${PUSH}${can.pushWithout === 'battle mode' ? ' Force push always works in Battle Mode, and this switch makes the push work the rest of the time too.' : can.push === 'battle mode' ? ' With this prop file, force push works only in Battle Mode.' : ''}`}
              turnsOn={{ name: can.pushWithout === 'battle mode' ? 'Force push any time' : 'Force push', on: !!g.push, onChange: (v) => set({ push: v }) }}>
              {pushes && <Choice label="How long to push" options={LENGTHS} value={g.pushLength ?? PUSH_LENGTH.default} unit=" of 10" onChange={(v) => set({ pushLength: v })} />}
            </Line>
          </div>
          <span className="hint foot">Gestures are part of the firmware, so a change here reaches the saber with the next build and install.{family === 'fett263' && (on.length > 0 || g.twistOff)
            ? ` To put them to sleep for a while, or wake them, hold Power and tap the blade while it is off${model.buttons === 1 ? ' and pointing down' : ''}.` : ''}</span>
        </div>
      )}
    </section>
  );
}
