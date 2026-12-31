// Gesture controls, on Wiring beside the prop file that decides which there are: turning the blade on and off by moving
// the saber, and force push. The settings are kept in plain terms and core (gestures.ts) writes them for the prop in
// use, so changing the prop keeps what was chosen.
//
// The movements are a small card with a line for each: its switches in columns at the right and any setting of its own
// under it, so a setting is never apart from the movement it belongs to. The rest opens across the page under the card,
// and says what each movement is: on the card itself those words would leave a hole beside it. The section draws no box
// of its own (`.gest`), so that both parts are placed by the columns they stand in (`.wcols`).

import { useId, useState, type ReactNode } from 'react';
import { PUSH_LENGTH, SWING_SPEED, gestureSupport, propFamily, tidyGestures, type GestureSettings, type OnGesture, type SaberConfigModel } from '@hiltwright/core';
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
function Tog({ id, name, title, on, onChange }: Switch & { id?: string; title?: string }) {
  return <button type="button" id={id} className={`tog ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={name} title={title} onClick={() => onChange(!on)}><i /></button>;
}

/** One line of the list. With one switch, the words press it too; with two, they could mean either. */
function Line({ label, hint, brief, turnsOn, turnsOff, children }: { label: string; hint: string; /** The hint shows on hover only. */ brief?: boolean; /** The switch in the first column. */ turnsOn?: Switch; /** And in the second. */ turnsOff?: Switch; /** What belongs to this line alone. */ children?: ReactNode }) {
  const id = useId();
  const words = <><span className="nm">{label}</span>{!brief && <span className="hint">{hint}</span>}</>;
  const title = brief ? hint : undefined;
  return (
    <div className="gline">
      {turnsOn && turnsOff ? <span className="what" title={title}>{words}</span> : <label className="what" htmlFor={id} title={title}>{words}</label>}
      <span className="cell">{turnsOn && <Tog id={turnsOff ? undefined : id} title={title} {...turnsOn} />}</span>
      <span className="cell">{turnsOff && <Tog id={turnsOn ? undefined : id} title={title} {...turnsOff} />}</span>
      {children}
    </div>
  );
}

function Choice({ label, options, value, unit, brief, onChange }: { label: string; options: Option[]; value: number; unit: string; /** What a choice means shows on hover only. A number that is none of them is still said. */ brief?: boolean; onChange: (v: number) => void }) {
  const known = options.find((o) => o.value === value);
  return (
    <div className="gset">
      <span className="nm">{label}</span>
      <div className="seg sm" role="radiogroup" aria-label={label}>
        {options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} title={brief ? o.says : undefined} onClick={() => onChange(o.value)}>{o.label}</button>)}
      </div>
      {!(brief && known) && <span className="hint">{known ? known.says : `Set to ${value}${unit} by the config file.`}</span>}
    </div>
  );
}

export function Gestures({ model, onChange }: { model: SaberConfigModel; onChange: (patch: Pick<SaberConfigModel, 'gestures'>) => void }) {
  const [open, setOpen] = useState(false);
  const moreId = useId();
  const family = propFamily(model);
  const can = gestureSupport(family);
  const g = model.gestures ?? {};
  const set = (patch: GestureSettings) => onChange({ gestures: tidyGestures({ ...g, ...patch }) });
  if (!can) {
    return (
      <section className="gest" aria-label="Gestures" data-testid="gestures">
        <div className="bcard gcard">
          <div className="gline head"><b>Gestures</b></div>
          <div className="small dim" style={{ padding: '10px 12px 12px', borderTop: '1px solid var(--line)' }}>{family === 'default'
            ? 'The ProffieOS default prop has no gestures to turn on. Choose Fett263, SA22C, BC or Shadowfoil SF24 as the prop file to use them.'
            : 'Hiltwright does not know this prop file’s options, so any gestures the prop has are set in the file itself.'}</div>
        </div>
      </section>
    );
  }
  const on = can.on.filter((x) => g.on?.includes(x));
  const speed = g.swingSpeed ?? SWING_SPEED.default;
  const pushes = !!g.push || can.pushWithout !== 'never';
  const turnsOn = (x: OnGesture): Switch => ({ name: `${ON[x].label} to turn on`, on: on.includes(x), onChange: (v) => set({ on: v ? [...(g.on ?? []), x] : (g.on ?? []).filter((y) => y !== x) }) });
  // What is on under the button, said on the button while that part is closed.
  const more = [g.push, on.length > 0 && can.preon && g.preon, on.length > 0 && g.battleMode].filter(Boolean).length;
  return (
    <section className="gest" aria-label="Gestures" data-testid="gestures">
      <div className="bcard gcard" role="group" aria-label="Turn the blade on or off">
        <div className="gline head"><b>Gestures</b><span className="cell">Turn on</span><span className="cell">Turn off</span></div>
        {can.on.map((x) => (
          <Line key={x} {...ON[x]} brief turnsOn={turnsOn(x)} turnsOff={x === 'twist' ? { name: 'Twist to turn off', on: !!g.twistOff, onChange: (v) => set({ twistOff: v }) } : undefined}>
            {x === 'swing' && on.includes('swing') && <Choice label="How hard to swing" options={SPEEDS} value={speed} unit=" degrees a second" brief onChange={(v) => set({ swingSpeed: v })} />}
          </Line>
        ))}
        <button type="button" className="gopen" aria-expanded={open} aria-controls={open ? moreId : undefined} onClick={() => setOpen((o) => !o)}>
          <Icon name={open ? 'down' : 'chev'} /><span className="grow">Force push and more</span>{!open && more > 0 && <span className="hint">{more} on</span>}
        </button>
      </div>
      {open && (
        <div className="bcard gmore" id={moreId}>
          <dl className="gwhat" aria-label="The movements">
            {can.on.map((x) => <div key={x}><dt>{ON[x].label}</dt><dd className="hint">{ON[x].hint}{x === 'swing' && on.includes('swing') ? ` ${SPEEDS.find((o) => o.value === speed)?.says ?? ''}`.trimEnd() : ''}</dd></div>)}
          </dl>
          <div className={`gcols${on.length ? ' two' : ''}`}>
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
          </div>
          <span className="hint foot">Gestures are part of the firmware, so a change here reaches the saber with the next build and install.{family === 'fett263' && (on.length > 0 || g.twistOff)
            ? ` To put them to sleep for a while, or wake them, hold Power and tap the blade while it is off${model.buttons === 1 ? ' and pointing down' : ''}.` : ''}</span>
        </div>
      )}
    </section>
  );
}
