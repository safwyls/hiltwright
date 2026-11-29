// The note that offers back a style a crash took away (styleDraft.ts), above whatever page is showing.

import { Icon } from './Icon';
import { draftName, type DraftOffer } from './styleDraft';

const when = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date().toDateString() === d.toDateString();
  return today ? `at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : `on ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
};

export function DraftOfferNote({ offer, onRestore, onDiscard }: { offer: DraftOffer; onRestore: () => void; onDiscard: () => void }) {
  const name = draftName(offer.draft);
  const at = when(offer.savedAt);
  return (
    <div className="note amber" role="alert" style={{ marginBottom: 14 }}>
      <Icon name="warn" />
      <span className="col" style={{ gap: 8 }}>
        <span>
          <b>{offer.crashed ? 'Hiltwright stopped' : 'Hiltwright closed'} before “{name}” was saved.</b> Your changes in the Style editor were kept{at ? `, last ${at}` : ''}. Restore them to carry on, or discard them.
        </span>
        <span className="row" style={{ gap: 8 }}>
          <button type="button" className="btn sm pri" onClick={onRestore}><span className="b"><span className="i"><Icon name="undo" />Restore the style</span></span></button>
          <button type="button" className="btn sm" onClick={onDiscard}><span className="b"><span className="i">Discard the changes</span></span></button>
        </span>
      </span>
    </div>
  );
}
