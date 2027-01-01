// The Next card: the one way on from every Install page before Build & Flash. The card sits under the page's right
// column (`stepcol` in styles.css), so its button stays in the same corner from the first step to the last.
import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { INSTALL_STEPS, STEP_AFTER, stepNumber } from './installSteps';

type From = keyof typeof STEP_AFTER;

export function NextStep<F extends From>({ from, go, ready = true, children }: {
  /** The step this page is. */
  from: F;
  go: (page: (typeof STEP_AFTER)[F]) => void;
  /** False while the page's own work has to come first; `children` then says what. */
  ready?: boolean;
  /** One or two short lines under the button: what the next step is for, or what is still missing here. */
  children: ReactNode;
}) {
  const id = STEP_AFTER[from];
  const step = INSTALL_STEPS.find((s) => s.id === id)!;
  return (
    <div className="stepc nextstep" role="group" aria-label="Next step">
      <div className="head"><span className="nbox">{stepNumber(id)}</span><b>Next</b></div>
      <button type="button" className="btn pri full" disabled={!ready} onClick={() => go(id)}><span className="b"><span className="i"><Icon name={step.icon} />{step.title}</span></span></button>
      <span className="hint">{children}</span>
    </div>
  );
}
