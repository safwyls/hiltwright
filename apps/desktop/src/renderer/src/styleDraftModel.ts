// What a kept Style editor draft is (styleDraft.ts keeps and offers it), and the check a draft read back from disk
// must pass. No page or window here, so the tests can use it as it is.

import { isStyleDoc, isTreeDoc, type StyleDoc, type StyleOrigin, type TreeDoc } from '@hiltwright/core';
import type { EditorMode } from './styleSave';

export const STYLE_DRAFT_KEY = 'style-editor';
/** How long after the last change the draft is written: a slider drag is one write, not one per step. */
export const DRAFT_DELAY_MS = 700;

/** What undo and redo move between in the editor: both editors' documents, and which editor is showing. */
export interface EditorDraft { doc: StyleDoc; tree: TreeDoc; mode: EditorMode; /** The full editor's layer keys, not saved. */ keys?: string[]; /** The AI assistant that wrote or changed `tree`, for the credit; undoing its change undoes this. */ madeWith?: string }

export interface StyleDraft {
  version: 1;
  draft: EditorDraft;
  /** The saved style being edited, or null for a new one. */
  editingId: string | null;
  savedMode: EditorMode;
  /** Whose the style is. `kept`: after a paste into Full, whose it was before, which the Simple half still is. */
  origin: { o: StyleOrigin; pasted: boolean; kept?: StyleOrigin | null } | null;
  /** Which halves had changes, so a restored draft is unsaved in the same halves as before. */
  docChanged: boolean;
  treeChanged: boolean;
}

/** A draft read back from disk, checked: anything that is not a whole editor draft is ignored. */
export function asStyleDraft(v: unknown): StyleDraft | null {
  const d = v as StyleDraft | null;
  if (!d || d.version !== 1 || !d.draft || !isStyleDoc(d.draft.doc) || !isTreeDoc(d.draft.tree)) return null;
  if (d.draft.mode !== 'simple' && d.draft.mode !== 'tree') return null;
  if (d.savedMode !== 'simple' && d.savedMode !== 'tree') return null;
  if (d.editingId !== null && typeof d.editingId !== 'string') return null;
  return { ...d, docChanged: d.docChanged !== false, treeChanged: d.treeChanged === true, origin: d.origin && typeof d.origin.o?.by === 'string' ? d.origin : null };
}

/** The style's name as the owner gave it, for the offer. */
export const draftName = (d: StyleDraft): string => (d.draft.mode === 'tree' ? d.draft.tree.name : d.draft.doc.name).trim() || 'your new style';
