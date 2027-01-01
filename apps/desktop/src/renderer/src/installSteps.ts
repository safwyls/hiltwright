// Install's steps in order, kept in one place: the sidebar's numbers, the Armory's list, the Next card and what the
// assistant is told all come from here.
import type { IconName } from './Icon';
import type { FlowStep } from './workspace';

export type InstallStep = { id: FlowStep; title: string; icon: IconName };
export const INSTALL_STEPS: readonly InstallStep[] = [
  { id: 'wiring', title: 'Wiring', icon: 'blade' },
  { id: 'fonts', title: 'Fonts', icon: 'fonts' },
  { id: 'presets', title: 'Presets', icon: 'presets' },
  { id: 'display', title: 'Display', icon: 'display' },
  { id: 'card', title: 'Card', icon: 'sd' },
  { id: 'build', title: 'Build & Flash', icon: 'build' },
];
/** A step's title. */
export const stepTitle = (id: FlowStep): string => INSTALL_STEPS.find((s) => s.id === id)!.title;
/** A step's number, as the sidebar shows it: the first is 1. */
export const stepNumber = (id: FlowStep): number => INSTALL_STEPS.findIndex((s) => s.id === id) + 1;

/** The step after each one, for the Next card. The last step has none. */
export const STEP_AFTER = { wiring: 'fonts', fonts: 'presets', presets: 'display', display: 'card', card: 'build' } as const satisfies Partial<Record<FlowStep, FlowStep>>;
