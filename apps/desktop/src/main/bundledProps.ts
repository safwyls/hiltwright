// The stock props that come with Hiltwright instead of with ProffieOS (core's BUNDLED_PROPS). Their text is part of the
// app, and the build puts it into the saber's own ProffieOS copy (build.ts).

import { BUNDLED_PROPS, type Prop } from '@hiltwright/core';

const files = import.meta.glob<string>('../../resources/props/*.h', { query: '?raw', import: 'default', eager: true });

/** A prop that comes with Hiltwright: its file name and text. Null for one ProffieOS has, and for a custom file. */
export function bundledProp(prop: Prop): { name: string; text: string } | null {
  const b = prop === 'custom' ? undefined : BUNDLED_PROPS[prop];
  if (!b) return null;
  const text = files[`../../resources/props/${b.file}`];
  if (text === undefined) throw new Error(`The ${b.name} prop file is missing from Hiltwright.`);
  return { name: b.file, text };
}
