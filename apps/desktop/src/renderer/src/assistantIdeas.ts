// What the owner might ask the assistant on each page: three suggestions that fit the page and how the saber stands, sent
// as they read when pressed. Every one has to be something the assistant can answer from the help and the app, or do
// (shared/appTools.ts); none asks for a step that stays the owner's.

import type { AppPage } from '../../shared/appTools';
import type { IdeaState } from './assistantContext';

export const IDEA_COUNT = 3;

const NEXT = 'What should I do next?';

export function ideasFor(page: AppPage, s: IdeaState): string[] {
  const list = ((): (string | false)[] => {
    switch (page) {
      case 'armory': return [
        s.error && 'Why does my saber not connect?',
        !s.saber && 'How do I get started?',
        s.saber && NEXT,
        !s.saber && 'Set up a saber that has not arrived yet',
        s.saber && !s.live && !s.error && 'My saber is plugged in but does not show up',
        'What is the difference between Install and Live?',
        'What happens to my saber when I install?',
      ];
      case 'wiring': return [
        s.padsOff && 'Why do some pads have a question mark?',
        s.confirmed ? NEXT : 'Where do I find my saber\'s pins?',
        !s.confirmed && 'Can Hiltwright guess my wiring?',
        'How do I tell which board I have?',
        'What does each blade on this page mean?',
        'What can go wrong if a pin is wrong?',
      ];
      case 'fonts': return [
        s.fonts > 0 && s.presets === 0 && 'Make a preset for each of these fonts',
        s.fonts === 0 && 'Which of my fonts would suit a dark, angry saber?',
        'How do I add a font I bought?',
        'What is a voice pack?',
        'How many fonts fit on my card?',
      ];
      case 'presets': return [
        s.presets === 0 && (s.fonts > 0 ? 'Make a preset for each font I chose' : 'What is a preset?'),
        s.presets > 0 && 'Give each preset a style that suits its font',
        s.presets > 0 && 'Make every clash gold',
        'When does this list reach my saber?',
        'How do I play music with a preset?',
      ];
      case 'display': return [
        'How do I know which display my saber has?',
        'What does each of these moments mean?',
        'Does changing a picture need a new build?',
      ];
      case 'card': return [
        'What does this page put on my card?',
        'Will copying change what is on my card already?',
        'Do I need a card reader?',
      ];
      case 'build': return [
        'Is there anything I should fix before I build?',
        'What do these steps do?',
        'Can I put my saber back the way it was?',
      ];
      case 'live-presets': return [
        s.live && 'Which style is on each preset?',
        s.live && 'Make this preset\'s blade a deep green',
        'Why can I not add a new preset here?',
        !s.live && 'How do I connect my saber?',
        !s.live && 'What can I change without a build?',
      ];
      case 'diag': return [
        s.live && 'My saber is too loud, turn it down a little',
        s.live && 'Swings set off clashes. Can you fix that?',
        !s.live && 'How do I connect my saber?',
        'What is the console for?',
        'How do I report a problem?',
      ];
      case 'live-card': return [
        'How do I put a new font on my saber?',
        'Why is copying over USB slow?',
        'What is safe to delete from my card?',
      ];
      case 'looks': return [
        'Find me a style like Kylo Ren\'s',
        'Which styles answer a swing?',
        'Make me a new style from a description',
        'How do I use a style from the Fett263 library?',
      ];
      case 'editor': return [
        'Make the blade crackle like an unstable crystal',
        'Give clashes a gold flash that fades slowly',
        'What does this style do on a blaster shot?',
      ];
      case 'library': return [
        'Find me a deep, aggressive font',
        'How do I add a font I bought?',
        'Which of my fonts have music?',
        'What does it mean when a font is missing sounds?',
      ];
      case 'visualizers': return [
        'What is a visualizer?',
        'How do I put one of these on my saber?',
        'Can I make my own?',
      ];
      case 'viz-editor': return [
        'How do I make an element show for only part of the time?',
        'When would I use "Cuts out" or "Inverts"?',
        'How do I get this onto my saber?',
      ];
      case 'contributors': return [
        'What is this page for?',
        'How do I credit someone for a style?',
        'Who made the styles I have?',
      ];
      case 'demo': return [
        'How do I swing the blade here?',
        'Show me a style that answers a swing',
        'Let me hear a deep, aggressive font',
        'Will my saber look like this?',
      ];
      case 'settings': return [
        'Which theme is easiest to read?',
        'What do these settings change?',
        'What does the assistant send to OpenAI?',
      ];
      case 'about': return [
        'What can you do for me?',
        'How do I update Hiltwright?',
        'How do I report a problem?',
      ];
    }
  })();
  return list.filter((x): x is string => typeof x === 'string').slice(0, IDEA_COUNT);
}
