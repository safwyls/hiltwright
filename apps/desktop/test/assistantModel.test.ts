// The assistant's chat list (assistantModel.ts): how what arrives becomes entries, and what of the owner's saber
// the assistant may be told.

import { describe, expect, it } from 'vitest';
import type { AssistantProposal } from '../src/shared/assistant';
import { THINKING, WAITING, chatReducer, emptyChat, saberForAssistant, type Chat, type ChatAction } from '../src/renderer/src/assistantModel';
import { starterModel } from './ipc.harness';

const run = (...actions: ChatAction[]): Chat => actions.reduce(chatReducer, emptyChat);
const says = (delta: string): ChatAction => ({ type: 'event', event: { type: 'text', delta } });
const does = (what: string): ChatAction => ({ type: 'event', event: { type: 'step', what } });
const rest: ChatAction = { type: 'event', event: { type: 'break' } };
const proposal: AssistantProposal = { name: 'Ember', code: 'Red', labels: [], summary: 'Red now.', fresh: false };
const texts = (c: Chat) => c.entries.map((e) => (e.kind === 'change' ? `change:${e.waiting}` : `${e.kind}:${e.text}`));

describe('the chat list', () => {
  it('joins the pieces of an answer, and starts a new one after a tool', () => {
    const c = run({ type: 'asked', text: 'Red please' }, says('Let me '), says('try.'), rest, does('Trying it on a virtual blade'), says('\n\n'), says('Here '), says('it is.'), { type: 'answered' });
    expect(texts(c)).toEqual(['you:Red please', 'ai:Let me try.', 'ai:Here it is.']);
    expect(c.working).toBeNull();
    expect(new Set(c.entries.map((e) => e.id)).size).toBe(3);
  });

  it('says what the assistant is doing until it is done', () => {
    const c = run({ type: 'asked', text: 'x' });
    expect(c.working).toBe(THINKING);
    expect(chatReducer(c, does('Trying it on a virtual blade')).working).toBe('Trying it on a virtual blade');
    expect(chatReducer(c, { type: 'problem', why: 'offline', text: 'No.' })).toMatchObject({ working: null });
  });

  it('keeps a change that waits until the owner takes it', () => {
    const c = run({ type: 'asked', text: 'x' }, { type: 'change', proposal, waiting: true });
    expect(texts(c)).toEqual(['you:x', 'change:true']);
    expect(texts(chatReducer(c, { type: 'taken', id: c.entries[1].id }))).toEqual(['you:x', 'change:false']);
    expect(chatReducer(c, { type: 'clear' })).toEqual(emptyChat);
  });
});

describe('what the assistant did, and what it asks', () => {
  const answers = (c: Chat) => c.entries.flatMap((e) => (e.kind === 'ask' ? [e.answer] : []));
  const undos = (c: Chat) => c.entries.flatMap((e) => (e.kind === 'done' ? [[e.undo, e.problem]] : []));

  it('keeps each thing done, with how taking it back stands', () => {
    let c = run({ type: 'asked', text: 'x' }, { type: 'done', key: 'd1', text: 'Added "Ember".', undo: true }, { type: 'done', key: 'd2', text: 'Saved.', undo: false });
    expect(undos(c)).toEqual([['can', null], ['none', null]]);
    c = chatReducer(c, { type: 'undo', key: 'd1', undo: 'undoing' });
    expect(undos(c)[0]).toEqual(['undoing', null]);
    expect(undos(chatReducer(c, { type: 'undo', key: 'd1', undo: 'can', problem: 'Changed since.' }))[0]).toEqual(['can', 'Changed since.']);
    expect(undos(chatReducer(c, { type: 'undo', key: 'd1', undo: 'undone' }))).toEqual([['undone', null], ['none', null]]);
  });

  it('waits for the owner, and goes on when they answer', () => {
    const c = run({ type: 'asked', text: 'x' }, { type: 'ask', key: 'a1', text: 'Turn it down?', yes: 'Do it' });
    expect(c.working).toBe(WAITING);
    const yes = chatReducer(c, { type: 'replied', key: 'a1', yes: true });
    expect([answers(yes), yes.working]).toEqual([['yes'], THINKING]);
  });

  it('counts a question nobody answered as no, however the answer ended', () => {
    const c = run({ type: 'asked', text: 'x' }, { type: 'ask', key: 'a1', text: 'Turn it down?', yes: 'Do it' });
    expect(answers(chatReducer(c, { type: 'answered' }))).toEqual(['no']);
    expect(answers(chatReducer(c, { type: 'problem', why: 'stopped', text: 'Stopped.' }))).toEqual(['no']);
  });

  it('does not seem at work again when something finishes after Stop', () => {
    const c = run({ type: 'asked', text: 'x' }, { type: 'problem', why: 'stopped', text: 'Stopped.' });
    for (const late of [{ type: 'done', key: 'd1', text: 'Added.', undo: true }, { type: 'change', proposal, waiting: false }, { type: 'replied', key: 'a1', yes: false }] as ChatAction[]) expect(chatReducer(c, late).working, late.type).toBeNull();
  });
});

describe('what the assistant is told of the saber', () => {
  it('is the blade, the OS and the buttons, and nothing that names it', () => {
    const model = starterModel('my_secret_saber');
    expect(saberForAssistant(model, 'v8.10 hiltwright ce12a06')).toEqual({ pixels: 132, os: '8.10', prop: 'Fett263', board: model.board });
    expect(saberForAssistant(model, '$Id: ce12a06ce12a06 $')).toEqual({ pixels: 132, os: null, prop: 'Fett263', board: model.board });
    expect(saberForAssistant({ ...model, prop: 'my_own_prop.h' as typeof model.prop }, null)).toEqual({ pixels: 132, os: null, prop: null, board: model.board });
  });

  it('is nothing without a saber or a lit blade', () => {
    expect(saberForAssistant(null, 'v8.10')).toBeNull();
    expect(saberForAssistant({ ...starterModel(), blades: [] }, 'v8.10')).toBeNull();
  });
});
