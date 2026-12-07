// Each button's switch: where it is soldered, and what kind of switch it is. Most hilts use momentary switches on the
// board's own button pads, but installers move a button to a data or Free pad when a pad is damaged or the chassis
// wiring runs that way, and fit latching or touch switches; the build has to name the pin and the switch's class.
// The problems listed here are core's buttonPinProblems: the build refuses the same ones, in the same words.

import { BUTTON_KINDS, BUTTON_NAMES, BUTTON_PIN_OPTIONS, DEFAULT_BUTTON_PINS, TOUCH_DEFAULT_THRESHOLD, TOUCH_MAX_THRESHOLD, buttonPinProblems, buttonPins, buttonSwitches, buttonWarnings, type ButtonKind, type SaberConfigModel } from '@hiltwright/core';
import { buttonPinUsers, withButtonKind, withButtonPin } from './wiringImport';
import { Icon } from './Icon';
import { Select } from './Select';

/** What each kind means, for its tooltip: owners mix up latching and momentary. */
const KIND_TITLE: Record<ButtonKind, string> = {
  momentary: 'A push button that connects its pin to ground while pressed. The usual kind.',
  pulldown: 'A push button that connects its pin to 3.3 V or the battery while pressed, instead of to ground.',
  latching: 'A switch that stays down once pressed: the saber is on while it is down, off while it is up.',
  'latching-inverted': 'A latching switch wired the other way round: the saber is on while it is up (open).',
  touch: 'A bare metal contact that reacts to a touch. Only the three button pads can read touch.',
};

export function ButtonPins({ model, onChange }: { model: SaberConfigModel; onChange: (patch: Partial<Pick<SaberConfigModel, 'buttonPins' | 'buttonKinds'>>) => void }) {
  const pins = buttonPins(model);
  const switches = buttonSwitches(model);
  const options = BUTTON_PIN_OPTIONS[model.board];
  const users = buttonPinUsers(model.blades);
  const problems = buttonPinProblems(model);
  const warnings = buttonWarnings(model);
  const bad = new Set(problems.flatMap((p) => p.pins));
  const optionText = (pin: string) => {
    const o = options.find((x) => x.pin === pin);
    const used = users.get(pin);
    return `${o ? `${o.label} · ${pin}` : `${pin} (not on this board)`}${used ? ` · used by ${used}` : ''}`;
  };
  const kindLabel = (k: ButtonKind) => BUTTON_KINDS.find((x) => x.kind === k)?.label ?? k;
  const custom = pins.some((p, i) => p !== DEFAULT_BUTTON_PINS[i]) || switches.some((s) => s.kind !== 'momentary');
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="row wrap" style={{ gap: 14, alignItems: 'flex-start' }}>
        {pins.map((pin, i) => {
          const s = switches[i];
          return (
            <div key={i} className="col" style={{ gap: 8, minWidth: 220 }} role="group" aria-label={`${BUTTON_NAMES[i]} button`}>
              <label className="field"><span className="label">{BUTTON_NAMES[i]} button pin</span>
                <span className={`input sans${bad.has(pin) ? ' bad' : ''}`} style={{ height: 32 }}><span className="ellip">{optionText(pin)}</span><span className="caret"><Icon name="down" /></span>
                  <Select value={pin} aria-label={`${BUTTON_NAMES[i]} button pin`} onChange={(e) => onChange({ buttonPins: withButtonPin(model.buttonPins, i, e.target.value) })}>
                    {/* A pin this board lacks (after a board change) stays listed, so the field shows what is chosen. */}
                    {!options.some((o) => o.pin === pin) && <option value={pin}>{optionText(pin)}</option>}
                    {options.map((o) => <option key={o.pin} value={o.pin}>{optionText(o.pin)}</option>)}
                  </Select></span>
              </label>
              <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
                <label className="field grow"><span className="label">{BUTTON_NAMES[i]} switch</span>
                  <span className="input sans" style={{ height: 32 }} title={KIND_TITLE[s.kind]}><span className="ellip">{kindLabel(s.kind)}</span><span className="caret"><Icon name="down" /></span>
                    <Select value={s.kind} aria-label={`${BUTTON_NAMES[i]} switch kind`} onChange={(e) => { const kind = e.target.value as ButtonKind; onChange({ buttonKinds: withButtonKind(model.buttonKinds, i, kind === 'touch' ? { kind, threshold: TOUCH_DEFAULT_THRESHOLD } : { kind }) }); }}>
                      {BUTTON_KINDS.map((k) => <option key={k.kind} value={k.kind} title={KIND_TITLE[k.kind]}>{k.label}</option>)}
                    </Select></span>
                </label>
                {s.kind === 'touch' && (
                  <label className="field" title="How far the touch reading must change to count as a touch. ProffieOS's own touch configs use 1700; raise it if the switch triggers by itself, lower it if a touch is missed.">
                    <span className="label">Threshold</span>
                    <span className="input" style={{ width: 96, height: 32 }}><input type="number" min={1} max={TOUCH_MAX_THRESHOLD} value={s.threshold} aria-label={`${BUTTON_NAMES[i]} touch threshold`}
                      onChange={(e) => onChange({ buttonKinds: withButtonKind(model.buttonKinds, i, { kind: 'touch', threshold: Math.min(TOUCH_MAX_THRESHOLD, Math.max(1, Math.round(Number(e.target.value) || 1))) }) })} /></span>
                  </label>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {problems.length > 0 && <div className="note red"><Icon name="x" /><span className="col" style={{ gap: 2 }}>{problems.map((p) => <span key={p.message}>{p.message}</span>)}</span></div>}
      {warnings.length > 0 && <div className="note amber"><Icon name="warn" /><span className="col" style={{ gap: 2 }}>{warnings.map((w) => <span key={w}>{w}</span>)}</span></div>}
      {!problems.length && !warnings.length && custom && <span className="hint small">A button reads its pin and never powers it, so a wrong pin or switch kind leaves that button dead but harms nothing.</span>}
    </div>
  );
}
