import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { defaultStyle, defaultTree } from '@hiltwright/core';
import { MAX_DRAFT_BYTES, draftStore } from '../src/main/drafts';
import { asStyleDraft, draftName, type StyleDraft } from '../src/renderer/src/styleDraftModel';

describe('drafts kept against a crash', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'hw-drafts-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('keeps a draft, reads it back, replaces it, and clears it', () => {
    const s = draftStore(join(dir, 'drafts'));
    expect(s.get('style-editor')).toBeNull();
    s.put('style-editor', { a: 1 }, new Date('2026-11-29T10:00:00Z'));
    expect(s.get('style-editor')).toEqual({ key: 'style-editor', savedAt: '2026-11-29T10:00:00.000Z', value: { a: 1 } });
    s.put('style-editor', { a: 2 });
    expect(s.get('style-editor')?.value).toEqual({ a: 2 });
    // Written through a temporary file: nothing is left beside the draft.
    expect(readdirSync(join(dir, 'drafts'))).toEqual(['style-editor.json']);
    s.clear('style-editor');
    expect(s.get('style-editor')).toBeNull();
    s.clear('style-editor'); // clearing what is not there is fine
  });

  it('refuses names that could reach outside the drafts folder, and drafts too large to keep', () => {
    const s = draftStore(dir);
    for (const bad of ['../library', 'a/b', '', 'Style', 'x'.repeat(41)]) expect(() => s.put(bad, 1), bad).toThrow(/Not a draft name/);
    expect(() => s.put('big', 'x'.repeat(MAX_DRAFT_BYTES))).toThrow(/too large/);
  });

  it('a damaged draft file is no draft', () => {
    writeFileSync(join(dir, 'style-editor.json'), '{"key":"style-ed');
    expect(draftStore(dir).get('style-editor')).toBeNull();
  });

  it('only a whole editor draft is offered back', () => {
    const good: StyleDraft = { version: 1, draft: { doc: { ...defaultStyle(), name: 'Red menace' }, tree: defaultTree(), mode: 'simple' }, editingId: null, savedMode: 'simple', origin: null, docChanged: true, treeChanged: false };
    expect(asStyleDraft(JSON.parse(JSON.stringify(good)))).toEqual(good);
    expect(draftName(good)).toBe('Red menace');
    expect(asStyleDraft(null)).toBeNull();
    expect(asStyleDraft({ ...good, version: 2 })).toBeNull();
    expect(asStyleDraft({ ...good, draft: { ...good.draft, doc: { name: 'x' } } })).toBeNull();
    expect(asStyleDraft({ ...good, draft: { ...good.draft, mode: 'other' } })).toBeNull();
    expect(asStyleDraft({ ...good, editingId: 7 })).toBeNull();
    // A broken origin is dropped rather than the whole draft.
    expect(asStyleDraft({ ...good, origin: { o: null } })?.origin).toBeNull();
  });
});
