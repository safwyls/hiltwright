// Install › Card's Display tab: the pictures picked on Install › Display, each with whether it is on the card, and the
// button that copies them. They go on with everything else on "Prepare the card" too (cardTrip.ts).

import { DISPLAY_MOMENTS, displayType, type DisplayCard } from '@hiltwright/core';
import { DisplayScreen } from './DisplayScreen';
import { Icon } from './Icon';
import { Loader } from './Loader';
import type { useCardTrip } from './cardTrip';
import { fileBytes, sizeWords } from './visualizerWords';

type Trip = Pick<ReturnType<typeof useCardTrip>, 'displayWant' | 'displayNeed' | 'displayPending' | 'fontPictures' | 'inReader' | 'prepping'>;

/** "10 pictures, 153 KB" */
export function picturesWords(c: DisplayCard): string {
  const n = c.shows.length, screen = displayType(c.type);
  return `${n} picture${n === 1 ? '' : 's'}, ${sizeWords(c.shows.reduce((sum, s) => sum + fileBytes(s.visualizer, screen, c.fps), 0))}`;
}

export function CardDisplay({ trip, saber, unclaimed, planned, busy, onCopy, go }: {
  trip: Trip;
  /** The saber's name. */
  saber: string;
  /** A card is in the reader, and the note at the top asks whether it is this saber's. */
  unclaimed: boolean;
  /** A saber not seen yet: it has no card to copy to. */
  planned: boolean;
  busy: boolean; onCopy: () => void; go: (page: 'display') => void;
}) {
  const want = trip.displayWant, need = trip.displayNeed;
  const first = !need || trip.inReader || planned ? '' : unclaimed ? ` Say at the top that the card is ${saber}’s first.` : ` Put ${saber}’s card in a card reader to ${need === 'remove' ? 'take them off' : 'copy them'}.`;
  const shows = DISPLAY_MOMENTS.flatMap((m) => { const s = want?.shows.find((x) => x.moment === m.id); return s ? [{ m, v: s.visualizer }] : []; });
  return (
    <section aria-label="Pictures for the display" data-tour="card-display">
      <div className="ph"><h2>Display pictures</h2>
        {need && trip.inReader
          ? <button type="button" className="btn sm pri" disabled={busy || !!trip.prepping} onClick={onCopy}><span className="b"><span className="i">{trip.prepping ? <Loader size="sm" /> : <Icon name="sd" />}{need === 'remove' ? 'Take them off' : 'Copy to the card'}</span></span></button>
          : want && <span className="hint nowrap">{picturesWords(want)}</span>}
      </div>
      <div className="col" style={{ gap: 4, padding: '10px 14px', borderBottom: shows.length ? 'var(--rule)' : undefined }}>
        <span className="small">{trip.displayPending ? 'Checking which pictures the card has…'
          : need === 'remove' ? `No pictures are picked for ${saber} now. The ones from before are still on the card.`
          : !want ? `No pictures are picked for ${saber}, so the display shows what ProffieOS shows by itself.`
          : need === 'change' ? 'The pictures have changed since they were copied to the card.'
          : need ? 'These pictures are not on the card yet.'
          : 'The card has these pictures.'}{first}</span>
        <span className="hint"><button type="button" className="holo" onClick={() => go('display')}>{shows.length ? 'Change what shows' : 'Pick what shows'}</button></span>
      </div>
      {shows.map(({ m, v }) => {
        const fonts = trip.fontPictures.filter((f) => f.moments.includes(m.id)).map((f) => f.font);
        return (
          <div key={m.id} className="moment">
            <DisplayScreen v={v} type={want!.type} fps={want!.fps} />
            <span className="col" style={{ gap: 2, minWidth: 0 }}><b className="small ellip" style={{ fontWeight: 600 }}>{m.name}</b><span className="hint ellip">{v.name}</span>
              {fonts.length > 0 && <span className="hint">{fonts.join(', ')} {fonts.length === 1 ? 'shows its' : 'show their'} own</span>}</span>
            {trip.displayPending ? <span className="chip">Checking</span> : need ? <span className="chip warn">To copy</span> : <span className="chip ok"><Icon name="check" />On the card</span>}
          </div>
        );
      })}
    </section>
  );
}
