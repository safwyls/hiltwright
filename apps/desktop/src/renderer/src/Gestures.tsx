// Gesture controls, on Wiring under the prop file that decides which there are: turning the blade on and off by moving
// the saber, and force push. One line until it is opened, as most of the page is about pins. The settings are kept in
// plain terms and core (gestures.ts) writes them for the prop in use, so changing the prop keeps what was chosen.

import { useState } from 'react';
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
/** ProffieOS's number for each choice; a number from an installer's config that is none of them is shown as it is. */
const SPEEDS = [{ value: SWING_SPEED.default, label: 'Easy' }, { value: 350, label: 'Medium' }, { value: 500, label: 'Hard' }];
const LENGTHS = [{ value: 2, label: 'Short' }, { value: PUSH_LENGTH.default, label: 'Normal' }, { value: 8, label: 'Long' }];

function Toggle({ label, hint, on, name = label, onChange }: { label: string; hint: string; on: boolean; /** The switch's own name, where its label alone would not say. */ name?: string; onChange: (on: boolean) => void }) {
  return (
    <label className="row" style={{ gap: 10, alignItems: 'flex-start', flexWrap: 'nowrap', cursor: 'pointer' }}>
      <button type="button" className={`tog ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={name} onClick={() => onChange(!on)}><i /></button>
      <span className="col" style={{ gap: 2, minWidth: 0 }}><span style={{ fontWeight: 600, fontSize: 13.5 }}>{label}</span><span className="hint">{hint}</span></span>
    </label>
  );
}

function Choice({ label, options, value, unit, onChange }: { label: string; options: { value: number; label: string }[]; value: number; unit: string; onChange: (v: number) => void }) {
  const known = options.some((o) => o.value === value);
  return (
    <div className="field"><span className="label">{label}</span>
      <div className="seg" role="radiogroup" aria-label={label} style={{ height: 30, alignSelf: 'flex-start' }}>
        {options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} style={{ height: 28 }} onClick={() => onChange(o.value)}>{o.label}</button>)}
      </div>
      {!known && <span className="hint">Set to {value}{unit} by the config file.</span>}
    </div>
  );
}

const GRID = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '12px 18px' } as const;

export function Gestures({ model, onChange }: { model: SaberConfigModel; onChange: (patch: Pick<SaberConfigModel, 'gestures'>) => void }) {
  const [open, setOpen] = useState(false);
  const family = propFamily(model);
  const can = gestureSupport(family);
  const g = model.gestures ?? {};
  const set = (patch: GestureSettings) => onChange({ gestures: tidyGestures({ ...g, ...patch }) });
  const on = can ? can.on.filter((x) => g.on?.includes(x)) : [];
  const words = gestureWords(family, model.gestures);
  const pushes = !!can && (!!g.push || can.pushWithout !== 'never');
  return (
    <section className="bcard" aria-label="Gestures" data-testid="gestures">
      <button type="button" className="row" style={{ gap: 10, width: '100%', padding: '10px 14px', textAlign: 'left' }} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span style={{ display: 'flex', width: 14, height: 14, color: 'var(--mute)' }}><Icon name={open ? 'down' : 'chev'} /></span>
        <b style={{ fontWeight: 600 }}>Gestures</b>
        <span className="hint grow" style={{ minWidth: 0 }}>{!can ? 'Not with this prop file' : words ? `${words[0].toUpperCase()}${words.slice(1)}` : 'None. Turn the blade on or off by moving the saber.'}</span>
      </button>
      {open && (
        <div className="col" style={{ gap: 14, padding: '2px 14px 14px' }}>
          {!can ? (
            <span className="small dim">{family === 'default'
              ? 'The ProffieOS default prop has no gestures to turn on. Choose Fett263, SA22C or BC as the prop file to use them.'
              : 'Hiltwright does not know this prop file’s options, so any gestures the prop has are set in the file itself.'}</span>
          ) : <>
            <div className="col" style={{ gap: 8 }} role="group" aria-label="Turn the blade on">
              <span className="label">Turn the blade on</span>
              <div style={GRID}>
                {can.on.map((x) => <Toggle key={x} {...ON[x]} name={`${ON[x].label} to turn on`} on={on.includes(x)} onChange={(v) => set({ on: v ? [...(g.on ?? []), x] : (g.on ?? []).filter((y) => y !== x) })} />)}
              </div>
            </div>
            {on.length > 0 && (
              <div className="col" style={{ gap: 12 }}>
                {on.includes('swing') && <Choice label="How hard to swing" options={SPEEDS} value={g.swingSpeed ?? SWING_SPEED.default} unit=" degrees a second" onChange={(v) => set({ swingSpeed: v })} />}
                <div style={GRID}>
                  {can.preon && <Toggle label="Play the preon first" hint="Otherwise the blade lights at once, without the font’s preon sound." on={!!g.preon} onChange={(v) => set({ preon: v })} />}
                  <Toggle label="Start Battle Mode too" hint="In Battle Mode, a clash you hold becomes a lockup without pressing a button." on={!!g.battleMode} onChange={(v) => set({ battleMode: v })} />
                </div>
              </div>
            )}
            <div style={GRID}>
              <div className="col" style={{ gap: 8 }} role="group" aria-label="Turn the blade off">
                <span className="label">Turn the blade off</span>
                <Toggle label="Twist" hint="Twist the hilt one way and back." name="Twist to turn off" on={!!g.twistOff} onChange={(v) => set({ twistOff: v })} />
              </div>
              <div className="col" style={{ gap: 8 }} role="group" aria-label="Force push">
                <span className="label">Force push</span>
                {can.pushWithout === 'battle mode'
                  ? <Toggle label="Any time the blade is on" hint={`${PUSH} When this is off, that works only in Battle Mode.`} name="Force push any time" on={!!g.push} onChange={(v) => set({ push: v })} />
                  : <Toggle label={can.push === 'any time' ? 'Push' : 'Push in Battle Mode'} hint={PUSH} name="Force push" on={!!g.push} onChange={(v) => set({ push: v })} />}
              </div>
            </div>
            {pushes && <Choice label="How long to push" options={LENGTHS} value={g.pushLength ?? PUSH_LENGTH.default} unit=" of 10" onChange={(v) => set({ pushLength: v })} />}
            <span className="hint">Gestures are part of the firmware, so a change here reaches the saber with the next build and install.{family === 'fett263' && (on.length > 0 || g.twistOff)
              ? ` To put them to sleep for a while, or wake them, hold Power and tap the blade while it is off${model.buttons === 1 ? ' and pointing down' : ''}.` : ''}</span>
          </>}
        </div>
      )}
    </section>
  );
}
