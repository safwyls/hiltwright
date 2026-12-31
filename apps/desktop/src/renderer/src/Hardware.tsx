// The hardware description: count-first blade cards, wiring as two sentences, and a live pin table.
// Produces core ModelBlades directly, so what the owner confirms is exactly what generateConfig compiles.

import { useEffect, useState, type CSSProperties } from 'react';
import { BUTTON_NAMES, chainRanges, chainRoots, type BladeVariant, type BoardModel, type ModelBlade } from '@hiltwright/core';
import { Icon } from './Icon';
import { Loader } from './Loader';
import { BladeBar, Crystal, Hilt } from './Saber';

import { KIND_LABEL, KIND_TITLE, ROLES, ROLE_META, bladeSummary, dataPins, freeDataPins, kindOf, pinLabel, pinTable, powerOptions, powerPinsOf, withBladeCount, withContinuation, withKind, type Kind } from './hardwareModel';
import { Select } from './Select';

export interface SwapProps {
  variants: BladeVariant[];
  onVariants: (v: BladeVariant[]) => void;
  /** Ask the saber for its Blade ID reading now. Null when it cannot be read. */
  measure: () => Promise<number | null>;
  /** Why measuring is not possible right now, or null when it is. */
  measureBlocked: string | null;
}

export function HardwareEditor({ blades, board, detected, locked, onChange, swap, buttonPins = [], onOpen }: { blades: ModelBlade[]; board: BoardModel; detected: number[]; locked: boolean; onChange: (b: ModelBlade[]) => void; swap?: SwapProps; buttonPins?: string[]; /** Which blade's card is open, by id. */ onOpen?: (id: string | null) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { onOpen?.(open); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const [measuring, setMeasuring] = useState<string | null>(null);
  const pins = pinTable(blades, board);
  // A button moved onto a data or Free pad holds that pin too, so the table does not call the pin free.
  const buttonsOn = (pin: string) => buttonPins.flatMap((p, i) => (p === pin ? [`${BUTTON_NAMES[i]} button`] : []));
  const pinUsers = (r: { pin: string; users: string[] }, join: string) => [[...new Set(r.users)].map((id) => `Blade ${blades.findIndex((b) => b.id === id) + 1}`).join(join), ...buttonsOn(r.pin)].filter(Boolean).join(' + ');
  const pinBad = (r: { pin: string; users: string[]; conflict: boolean }) => r.conflict || (r.users.length > 0 && buttonsOn(r.pin).length > 0);
  // Pins a blade and a button both hold (the Wiring page words them); a V3 Free pad is in both lists, so counted once.
  const problemCount = pins.problems.length + new Set([...pins.data, ...pins.power].filter((r) => !r.conflict && pinBad(r)).map((r) => r.pin)).size;
  const ranges = chainRanges(blades);
  const crystal = blades.find((b) => b.role === 'crystal');
  // The power pins every other blade uses: a blade switched to a star LED takes free ones for its extra channels.
  const othersPower = (id: string) => blades.filter((x) => x.id !== id).flatMap(powerPinsOf);
  const set = (id: string, patch: Partial<ModelBlade>) => onChange(blades.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  const setCount = (n: number) => {
    if (locked) return;
    const next = withBladeCount(blades, n, board);
    if (!next) return;
    onChange(next);
    if (next.length > blades.length) setOpen(next[next.length - 1].id);
  };

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 16 }}>
      <div className="col" style={{ gap: 10, flex: '1 1 340px', minWidth: 0 }} data-tour="wiring-blades">
        <div className="row" style={{ gap: 18 }}>
          <div className="row" style={{ gap: 0 }} role="group" aria-label="Number of blades">
            <button type="button" className="input" style={{ width: 38, justifyContent: 'center', padding: 0 }} aria-label="Fewer blades" disabled={locked || blades.length <= 1} onClick={() => setCount(blades.length - 1)}><Icon name="minus" /></button>
            <span className="input mono" style={{ width: 56, justifyContent: 'center', fontSize: 16, borderLeft: 0, borderRight: 0 }} aria-live="polite">{blades.length}</span>
            <button type="button" className="input" style={{ width: 38, justifyContent: 'center', padding: 0 }} aria-label="More blades" disabled={locked || blades.length >= 8} onClick={() => setCount(blades.length + 1)}><Icon name="plus" /></button>
          </div>
          <div className="col" style={{ gap: 1 }}>
            <b style={{ fontWeight: 600 }}>Blades</b>
            <span className="hint">Every light or motor the saber controls separately.{detected.length ? ` The board reported ${detected.length} pixel strip${detected.length === 1 ? '' : 's'} (${detected.join(', ')} px).` : ''}</span>
          </div>
        </div>

        {blades.map((b, i) => {
          const kind = kindOf(b);
          const isOpen = open === b.id;
          const parents = blades.filter((x) => x.id !== b.id && x.type === 'pixel' && x.wiring.kind === 'own');
          const problem = pins.problems.find((p) => p.startsWith(`Blade ${i + 1} `));
          if (!isOpen) {
            return (
              <button key={b.id} type="button" className={`bcard sum ${problem ? 'warn' : ''}`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', width: '100%', textAlign: 'left' }} aria-expanded={false} onClick={() => setOpen(b.id)}>
                <span className="mono mute" style={{ fontSize: 11, width: 16 }}>{i + 1}</span>
                <span style={{ display: 'flex', width: 18, color: problem ? 'var(--amber)' : 'var(--holo)' }}><Icon name={{ main: 'blade', crystal: 'crystal', accent: 'led', side: 'side', motor: 'motor' }[b.role]} /></span>
                <span className="nowrap" style={{ fontWeight: 600, fontSize: 13.5, flex: 'none', paddingRight: 8 }}>{ROLE_META[b.role].label}</span>
                <span className="dim grow ellip small">{problem ?? bladeSummary(blades, b, board)}</span>
                <span style={{ color: problem ? 'var(--amber)' : 'var(--green)', display: 'flex', width: 16 }}><Icon name={problem ? 'warn' : 'check'} /></span>
                <span className="mute" style={{ display: 'flex', width: 16 }}><Icon name="down" /></span>
              </button>
            );
          }
          const w = b.wiring;
          return (
            <div key={b.id} className="bcard open col" style={{ gap: 0 }}>
              <div className="row" style={{ gap: 10, padding: '10px 14px', borderBottom: '1px solid var(--line)' }}>
                <span className="mono mute" style={{ fontSize: 11, width: 16 }}>{i + 1}</span>
                <span style={{ fontWeight: 600, fontSize: 13.5 }}>{ROLE_META[b.role].label}</span>
                <span className="hint grow ellip">{ROLE_META[b.role].hint}</span>
                <button type="button" className="chip" aria-label="Collapse" onClick={() => setOpen(null)}><Icon name="up" /></button>
                {blades.length > 1 && !locked && <button type="button" className="chip" onClick={() => {
                  // A blade that continued this one stays on the same strip when this one was itself a continuation
                  // (a chain of a chain, issue #17); otherwise it gets a data line of its own.
                  const root = chainRoots(blades).get(b.id);
                  onChange(blades.filter((x) => x.id !== b.id).map((x) => (x.wiring.kind === 'chain' && x.wiring.after === b.id ? (root ? { ...x, wiring: { ...x.wiring, after: root } } : withKind({ ...x, wiring: { kind: 'own', dataPin: dataPins(board)[0], powerPins: ['bladePowerPin1'] } }, 'pixel', board)) : x)));
                  setOpen(null);
                }}><Icon name="trash" />Remove</button>}
              </div>
              <div className="col" style={{ padding: '12px 14px 14px', gap: 12 }}>
                <div className="row wrap" style={{ gap: 16, alignItems: 'flex-start' }}>
                  <div className="col" style={{ gap: 6 }}>
                    <span className="label">What is it</span>
                    <div className="seg" role="radiogroup" aria-label="Role">
                      {ROLES.map((r) => <button key={r} type="button" role="radio" aria-checked={b.role === r} className={b.role === r ? 'on' : ''} disabled={locked} onClick={() => onChange(blades.map((x) => (x.id === b.id ? withKind({ ...x, role: r }, r === 'motor' ? 'motor' : kindOf(x) === 'motor' ? ROLE_META[r].kind : kindOf(x), board) : x)))}><Icon name={{ main: 'blade', crystal: 'crystal', accent: 'led', side: 'side', motor: 'motor' }[r]} />{ROLE_META[r].label}</button>)}
                    </div>
                  </div>
                  {b.role !== 'motor' && (
                    <div className="col" style={{ gap: 6 }}>
                      <span className="label">Built from</span>
                      <div className="seg" role="radiogroup" aria-label="Type">
                        {(['pixel', 'single', 'star'] as Kind[]).map((k) => <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} title={KIND_TITLE[k]} disabled={locked} onClick={() => { if (kind !== k) set(b.id, withKind(b, k, board, othersPower(b.id))); }}><Icon name={k === 'pixel' ? 'strip' : 'led'} />{KIND_LABEL[k]}</button>)}
                      </div>
                    </div>
                  )}
                </div>

                {kind === 'pixel' && <span className="hint">Addressable LEDs, such as a NeoPixel strip (WS2812B or SK6812): a data pin sets every LED on its own, so the blade can show any colour along its length.</span>}
                {kind === 'pixel' && (
                  <div className="grid3">
                    <label className="field"><span className="label">Pixels</span><span className="input"><input type="number" min={1} max={400} value={b.pixels} disabled={locked} aria-label="Pixel count" onChange={(e) => set(b.id, { pixels: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /></span></label>
                    <label className="field"><span className="label">Colour order</span><span className="input"><span className="ellip">{b.order || 'GRB'}</span><span className="caret"><Icon name="down" /></span><Select value={b.order || 'GRB'} disabled={locked || w.kind === 'chain'} aria-label="Colour order" onChange={(e) => set(b.id, { order: e.target.value })}>{['GRB', 'RGB', 'GRBW', 'RGBW', 'BGR', 'BRG'].map((o) => <option key={o} value={o}>{o}</option>)}</Select></span></label>
                    <label className="field"><span className="label">Strips on this wire</span><span className="input sans"><span className="ellip">{b.parallel > 1 ? `${b.parallel} in parallel` : 'One strip'}</span><span className="caret"><Icon name="down" /></span><Select value={String(b.parallel)} disabled={locked} aria-label="Strips wired in parallel on this data line" onChange={(e) => set(b.id, { parallel: Number(e.target.value) })}>{[1, 2, 3].map((n) => <option key={n} value={n}>{n === 1 ? 'One strip' : `${n} in parallel`}</option>)}</Select></span></label>
                    {b.parallel > 1 && <span className="hint" style={{ gridColumn: '1 / -1' }}>Strips soldered to the same data wire show the same thing and cannot be controlled separately, so they count as one blade with one strip's pixel count.</span>}
                  </div>
                )}
                {kind === 'star' && <span className="hint">A tri-colour star LED, not addressable, on three power pins, red, green and blue in that order. The resistor values are the stock ProffieOS examples; ask the installer if the colours look wrong.</span>}
                {kind === 'single' && <span className="hint">One single-colour LED that isn{'’'}t addressable (no data wire), on one power pin. Shown white in previews; its style decides the brightness. For NeoPixels, even a single one, choose Pixel strip.</span>}
                {kind === 'motor' && <span className="hint">Runs from one power pin at full power while its style is on.</span>}
                {/* Read from the installer's config (issue #16); the build keeps it as DimBlade. */}
                {b.dim !== undefined && <span className="hint">Brightness limited to {b.dim}%, as the installer{'’'}s config set it, often to spare the battery or keep the LEDs cool. Builds keep the limit.</span>}

                <div className="col" style={{ gap: 8 }}>
                  <span className="label">Wiring</span>
                  {kind === 'pixel' ? (
                    <>
                      <div className="row" style={{ gap: 12, alignItems: 'stretch' }}>
                        <button type="button" className={`opt ${w.kind === 'own' ? 'on' : ''}`} role="radio" aria-checked={w.kind === 'own'} disabled={locked} onClick={() => w.kind !== 'own' && set(b.id, { wiring: { kind: 'own', dataPin: dataPins(board).find((p) => !pins.data.find((r) => r.pin === p)?.users.length) ?? dataPins(board)[0], powerPins: ['bladePowerPin1'] } })}>
                          <span className="radio" /><span className="col" style={{ gap: 2 }}><b style={{ fontWeight: 600, fontSize: 13 }}>Own data line</b><span className="hint">The blade has its own wire and its own power pins.</span></span>
                        </button>
                        <button type="button" className={`opt ${w.kind === 'chain' ? 'on' : ''}`} role="radio" aria-checked={w.kind === 'chain'} disabled={locked || parents.length === 0} style={parents.length === 0 ? { opacity: 0.5 } : undefined} onClick={() => { if (parents[0] && w.kind !== 'chain') onChange(withContinuation(blades, b.id, parents[0].id)); }}>
                          <span className="radio" /><span className="col" style={{ gap: 2 }}><b style={{ fontWeight: 600, fontSize: 13 }}>Continues another blade's wire</b><span className="hint">{parents.length === 0 ? 'Needs another pixel blade on its own data line.' : w.kind === 'chain' && ranges.get(b.id) ? `Same strip: pixels ${ranges.get(b.id)!.first}–${ranges.get(b.id)!.last}, shares its power.` : 'Same strip, after that blade. Shares its power pins.'}</span></span>
                        </button>
                      </div>
                      {w.kind === 'own' && (
                        <div className="grid2">
                          <label className="field"><span className="label">Data pin</span><span className="input"><span className="ellip">{w.dataPin}</span><span className="caret"><Icon name="down" /></span><Select value={w.dataPin} disabled={locked} aria-label="Data pin" onChange={(e) => set(b.id, { wiring: { ...w, dataPin: e.target.value } })}>{dataPins(board).map((p) => <option key={p} value={p}>{p}{freeDataPins(board).includes(p) ? ' (Free)' : ''}</option>)}</Select></span></label>
                          <div className="field"><span className="label">Power pins</span><div className="row wrap" style={{ gap: 6, minHeight: 38 }}>{powerOptions(board).filter((o) => o.kind === 'fet').map((o) => { const on = w.powerPins.includes(o.pin); return <button key={o.pin} type="button" className={`chip ${on ? 'sel' : ''}`} aria-pressed={on} disabled={locked} onClick={() => { const next = on ? w.powerPins.filter((x) => x !== o.pin) : [...w.powerPins, o.pin].sort(); if (next.length) set(b.id, { wiring: { ...w, powerPins: next } }); }}>{o.label}</button>; })}</div></div>
                        </div>
                      )}
                      {w.kind === 'chain' && (
                        <div className="grid2">
                          <label className="field"><span className="label">After</span><span className="input sans"><span className="ellip">Blade {blades.findIndex((x) => x.id === w.after) + 1}</span><span className="caret"><Icon name="down" /></span><Select value={w.after} disabled={locked} aria-label="Continues after" onChange={(e) => set(b.id, { wiring: { ...w, after: e.target.value } })}>{parents.map((p) => <option key={p.id} value={p.id}>Blade {blades.indexOf(p) + 1} · {ROLE_META[p.role].label}</option>)}</Select></span></label>
                          <label className="row" style={{ gap: 10, alignSelf: 'end', height: 38, fontSize: 13, color: 'var(--dim)' }}><button type="button" className={`tog ${w.reverse ? 'on' : ''}`} role="switch" aria-checked={!!w.reverse} disabled={locked} onClick={() => set(b.id, { wiring: { ...w, reverse: !w.reverse } })}><i /></button>Runs the other way (reversed)</label>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="grid3">
                      {/* Each pin stays in its LED slot (issue #15): an installer's config can leave a slot between two
                          LEDs empty (-1), which is no pin to choose, so it is skipped and the others keep their places. */}
                      {(w as { pins: string[] }).pins.map((pin, k) => pin === '-1' ? null : (
                        <label key={k} className="field"><span className="label">{kind === 'star' ? ['Red', 'Green', 'Blue'][k] : 'Power pin'}</span><span className="input sans"><span className="ellip">{pinLabel(board, pin)}</span><span className="caret"><Icon name="down" /></span>
                          <Select value={pin} disabled={locked} aria-label={kind === 'star' ? `${['Red', 'Green', 'Blue'][k]} power pin` : 'Power pin'} onChange={(e) => { const pinsNext = [...(w as { pins: string[] }).pins]; pinsNext[k] = e.target.value; set(b.id, { wiring: { kind: 'power', pins: pinsNext } }); }}>
                            {powerOptions(board).filter((o) => o.kind === 'fet' || kind === 'single').map((o) => <option key={o.pin} value={o.pin}>{o.label}{o.kind === 'pwm' ? ' · PWM, small LED only' : ''}</option>)}
                          </Select></span></label>
                      ))}
                      <div className="field" style={{ gridColumn: kind === 'star' ? '1 / -1' : '2 / -1' }}><span className="label">Note</span><span className="hint" style={{ paddingTop: 6 }}>LED 1–6 switch battery power through a FET. Sharing one between blades is fine; the build adds the shared-power option.{board === 'V3' && kind === 'single' ? ' On a V3 a small indicator LED can use Free 1–3 as PWM instead and keep the FETs free.' : ''}</span></div>
                    </div>
                  )}
                </div>

                {b.role === 'main' && kind === 'pixel' && swap && (() => {
                  const vs = swap.variants;
                  const on = vs.length > 0;
                  const setV = (id: string, patch: Partial<BladeVariant>) => swap.onVariants(vs.map((v) => (v.id === id ? { ...v, ...patch } : v)));
                  const nextId = () => `v${Date.now().toString(36)}`;
                  return (
                    <div className="col" style={{ gap: 10, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
                      <div className="row between">
                        <label className="row" style={{ gap: 10, fontSize: 13 }}>
                          <button type="button" className={`tog ${on ? 'on' : ''}`} role="switch" aria-checked={on} disabled={locked} onClick={() => swap.onVariants(on ? [] : [{ id: nextId(), name: 'My blade', pixels: b.pixels, ohms: null }])}><i /></button>
                          Do you swap blades on this saber?
                        </label>
                        {on && <div className="row" style={{ gap: 6 }}>
                          <button type="button" className="chip" disabled={locked || vs.length >= 6} onClick={() => swap.onVariants([...vs, { id: nextId(), name: `Blade ${vs.filter((v) => !v.noBlade).length + 1}`, pixels: b.pixels, ohms: null }])}><Icon name="plus" />Add a blade</button>
                          {!vs.some((v) => v.noBlade) && <button type="button" className="chip" disabled={locked} onClick={() => swap.onVariants([...vs, { id: nextId(), name: 'No blade', pixels: 0, ohms: null, noBlade: true }])}><Icon name="plus" />Empty emitter</button>}
                        </div>}
                      </div>
                      {on && (
                        <div className="col" style={{ gap: 6 }}>
                          {vs.map((v) => (
                            <div key={v.id} className="row" style={{ gap: 10, padding: '8px 10px', border: '1px solid var(--line)', background: 'var(--field)' }}>
                              <span className="input sans" style={{ width: 170, height: 32 }}><input type="text" value={v.name} disabled={locked} aria-label="Blade name" onChange={(e) => setV(v.id, { name: e.target.value })} /></span>
                              {v.noBlade
                                ? <span className="mono grow small dim">nothing plugged in · no measurement needed</span>
                                : <>
                                    <span className="input" style={{ width: 96, height: 32 }}><input type="number" min={1} max={400} value={v.pixels} disabled={locked} aria-label={`Pixels in ${v.name}`} onChange={(e) => setV(v.id, { pixels: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /><span className="mute small">px</span></span>
                                    <span className="mono grow small" style={{ color: v.ohms == null ? 'var(--amber)' : 'var(--dim)' }}>{v.ohms == null ? 'ID not measured yet' : `ID ${v.ohms >= 1000 ? `${(v.ohms / 1000).toFixed(1)} kΩ` : `${Math.round(v.ohms)} Ω`}`}</span>
                                    <button type="button" className="btn sm" disabled={locked || !!swap.measureBlocked || measuring !== null} title={swap.measureBlocked ?? 'Plug this blade in first'} onClick={() => { setMeasuring(v.id); void swap.measure().then((ohms) => { if (ohms != null) setV(v.id, { ohms }); }).finally(() => setMeasuring(null)); }}><span className="b"><span className="i">{measuring === v.id ? <><Loader size="sm" />Reading…</> : v.ohms == null ? 'Measure' : 'Measure again'}</span></span></button>
                                  </>}
                              <button type="button" className="chip" aria-label={`Remove ${v.name}`} disabled={locked} onClick={() => swap.onVariants(vs.filter((x) => x.id !== v.id))}><Icon name="x" /></button>
                            </div>
                          ))}
                          <span className="hint">{swap.measureBlocked ?? "Plug in each blade in turn and press Measure. Hiltwright reads the blade's ID resistor from the saber, so you never type a value. Then build and install once more so the saber knows every blade. Presets are shared between blades."}</span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          );
        })}
      </div>

      <aside className="col sticky" style={{ gap: 12, flex: '0 0 280px', maxWidth: '100%' }}>
        <div style={{ border: '1px solid #000', background: 'var(--well)', padding: 12 }} className="col dark">
          <div className="row" style={{ gap: 0, padding: '4px 0 10px' }}><Hilt crystal={crystal ? '#ff3d3d' : null} /><BladeBar color="#3d7bff" /></div>
          <div className="list" style={{ border: '1px solid var(--line)' }}>
            {blades.map((b, i) => {
              const r = ranges.get(b.id);
              const kind = kindOf(b);
              return (
                <div key={b.id} className="li" style={{ minHeight: 34, gap: 10 }}>
                  <span className="mono mute" style={{ fontSize: 11, width: 12 }}>{i + 1}</span>
                  <span style={{ width: 26, display: 'flex', justifyContent: 'center' }}>
                    {b.role === 'crystal' ? <Crystal color="#ff3d3d" h={20} /> : b.role === 'motor' ? <span className="mute" style={{ display: 'flex' }}><Icon name="motor" /></span> : kind !== 'pixel' ? <span className="lens" style={{ '--c': '#ffffff', width: 12, height: 12 } as CSSProperties} /> : <span className="blade" style={{ '--c': '#3d7bff', width: 22, height: 6, borderRadius: '0 3px 3px 0' } as CSSProperties} />}
                  </span>
                  <span className="grow small">{ROLE_META[b.role].label}</span>
                  <span className="mono mute" style={{ fontSize: 11 }}>{kind === 'pixel' ? `${b.pixels} px${b.wiring.kind === 'chain' && r ? ` · ${r.first}–${r.last}` : ''}` : KIND_LABEL[kind]}</span>
                </div>
              );
            })}
          </div>
        </div>
        <div style={{ border: '1px solid var(--line)', background: 'var(--field)', padding: 12, gap: 0 }} className="col" data-tour="wiring-pins">
          <div className="row between" style={{ paddingBottom: 6 }}><b style={{ fontWeight: 600, fontSize: 13 }}>Pins · Proffieboard {board}</b>{problemCount ? <span className="chip err"><Icon name="x" />{problemCount} problem{problemCount > 1 ? 's' : ''}</span> : pins.shared.length ? <span className="chip warn"><Icon name="info" />Shared power</span> : <span className="chip ok"><Icon name="check" />No conflicts</span>}</div>
          {pins.data.map((r) => <div key={r.pin} className={`pin ${pinBad(r) ? 'bad' : ''}`}><span className="k">{r.pin}</span>{r.users.length || buttonsOn(r.pin).length ? <span className="v">{pinUsers(r, ', then ')}</span> : <span className="free">free</span>}</div>)}
          <div style={{ height: 1, background: 'var(--line)', margin: '6px 0' }} />
          {pins.power.map((r) => <div key={r.pin} className={`pin ${pinBad(r) ? 'bad' : ''}`}><span className="k">{r.label}</span>{r.users.length || buttonsOn(r.pin).length ? <span className="v">{pinUsers(r, ' + ')}{r.shared && <span className="amber"> · shared</span>}</span> : <span className="free">{r.kind === 'pwm' ? 'free · PWM' : 'free'}</span>}</div>)}
          {pins.shared.length > 0 && <div className="hint" style={{ paddingTop: 8 }}>{pins.shared.join(', ')} {pins.shared.length > 1 ? 'power' : 'powers'} more than one blade. ProffieOS allows that with the shared-power option, which the build adds for you.</div>}
          {pins.problems.map((p) => <div key={p} className="red small" style={{ paddingTop: 8 }}>{p}</div>)}
        </div>
      </aside>
    </div>
  );
}
