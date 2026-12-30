// style-editor "The editor has a simple and a full mode" (style-save-integrity ST29, ST31).

import { describe, expect, it } from 'vitest';
import { defaultStyle, defaultTree, parseStyle } from '@hiltwright/core';
import { sameDoc, sameTree, saveTarget } from '../src/renderer/src/styleSave';

const base = { docChanged: false, treeChanged: false, originalMode: 'tree' as const, isNew: false };

describe('the same style', () => {
  it('is one with the same things in it, whichever copy it is', () => {
    expect(sameDoc(defaultStyle(), defaultStyle())).toBe(true); expect(sameTree(defaultTree(), defaultTree())).toBe(true);
    expect(sameDoc(defaultStyle(), defaultStyle('Other'))).toBe(false); expect(sameTree(defaultTree(), { ...defaultTree(), name: 'Other' })).toBe(false);
    const d = defaultStyle(); d.effects.reverse(); expect(sameDoc(defaultStyle(), d)).toBe(false);
  });
  it('has the same layer names, where no name and an empty one are alike', () => {
    const t = (labels?: (string | null)[]) => ({ version: 2 as const, name: 'A', tree: parseStyle('Layers<Red,BlastL<White>,InOutTrL<TrInstant,TrInstant>>'), labels });
    expect(sameTree(t(), t([null, ' ', null]))).toBe(true); expect(sameTree(t(), t([null, 'Shots']))).toBe(false); expect(sameTree(t(['Shots']), t([null, 'Shots']))).toBe(false);
    expect(sameTree(t(), { ...t(), tree: parseStyle('Layers<Blue,BlastL<White>,InOutTrL<TrInstant,TrInstant>>') })).toBe(false);
  });
});

describe('what Save writes', () => {
  it('writes the showing half when it was changed', () => {
    expect(saveTarget({ ...base, showing: 'simple', docChanged: true })).toEqual({ write: 'simple', dirty: true, dropsOther: false });
  });

  it('writes the changed half even when the other tab is showing', () => {
    expect(saveTarget({ ...base, showing: 'simple', treeChanged: true })).toEqual({ write: 'tree', dirty: true, dropsOther: false });
  });

  it('writes the stored kind, and is not dirty, when nothing changed: looking at a tab is not an edit', () => {
    expect(saveTarget({ ...base, showing: 'simple' })).toEqual({ write: 'tree', dirty: false, dropsOther: false });
    expect(saveTarget({ ...base, showing: 'tree', originalMode: 'simple' })).toEqual({ write: 'simple', dirty: false, dropsOther: false });
  });

  it('keeps the showing half and says the other is dropped when both changed', () => {
    expect(saveTarget({ ...base, showing: 'tree', docChanged: true, treeChanged: true })).toEqual({ write: 'tree', dirty: true, dropsOther: true });
  });

  it('counts a new style as unsaved until it is saved', () => {
    expect(saveTarget({ ...base, showing: 'simple', originalMode: 'simple', isNew: true })).toEqual({ write: 'simple', dirty: true, dropsOther: false });
  });
});
