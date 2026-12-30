// What the style editor's Save writes: the half (Simple or Full) the owner changed, never an untouched one just
// because its tab is showing. Pure, so it is tested under node (test/styleSave.test.ts).

import { printStyle, type StyleDoc, type TreeDoc } from '@hiltwright/core';

export type EditorMode = 'simple' | 'tree';

export interface SaveTargetInput {
  /** The tab showing now. */
  showing: EditorMode;
  /** Each half differs from the last save (or, never saved, from how the editor opened). */
  docChanged: boolean;
  treeChanged: boolean;
  /** What the stored style is (or Simple for a new style): written when nothing changed. */
  originalMode: EditorMode;
  isNew: boolean;
}

export interface SaveTarget {
  write: EditorMode;
  /** Save would change something. */
  dirty: boolean;
  /** Both halves changed; saving keeps the one showing and drops the other's changes. */
  dropsOther: boolean;
}

/** The same style in the Simple editor, by what is in it: a colour changed and put back is no change. */
export const sameDoc = (a: StyleDoc, b: StyleDoc): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** The same style in the Full editor: its name, its code, and the names of its layers. */
export function sameTree(a: TreeDoc, b: TreeDoc): boolean {
  const names = (t: TreeDoc) => JSON.stringify(t.tree.args.map((_, i) => t.labels?.[i]?.trim() || null));
  return a === b || (a.name === b.name && printStyle(a.tree) === printStyle(b.tree) && names(a) === names(b));
}

export function saveTarget(i: SaveTargetInput): SaveTarget {
  const changed = (m: EditorMode) => (m === 'simple' ? i.docChanged : i.treeChanged);
  const other: EditorMode = i.showing === 'simple' ? 'tree' : 'simple';
  const write = changed(i.showing) ? i.showing : changed(other) ? other : i.originalMode;
  return { write, dirty: i.isNew || changed(write), dropsOther: changed(i.showing) && changed(other) };
}
