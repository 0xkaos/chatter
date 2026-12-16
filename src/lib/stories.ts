import { z } from 'zod';
import { glossarySchema, wordSchema } from './story-glossary';
import { acceptsPlan, artPlanSchema, cardSchema, illustrationSchema, visualPages, watercolorStyle, type StoryCard } from './story-art';
import { normalizedWording } from './story-layout';

export const defaultReferences = {
  instructions: 'Write short stories for a beginning Modern Hebrew reader. Use a small cast, concrete actions, common words and short sentences. Let the reader infer one small surprise from the action. Recycle useful vocabulary across stories. Use natural contemporary Israeli Hebrew with niqqud for beginners. Keep names, grammatical gender and point of view consistent.',
  characters: '',
  scenes: '',
  priorStories: '',
};

const referencesSchema = z.object({
  instructions: z.string(), characters: z.string(), scenes: z.string(), priorStories: z.string(),
  cards: z.array(cardSchema).refine(cards => {
    const scenes = new Set(cards.filter(card => card.kind === 'scene').map(card => card.id));
    return cards.every(card => !card.sceneId || (card.kind === 'prop' && scenes.has(card.sceneId)));
  }, 'Choose an existing scene for each linked prop.').optional(),
  style: z.string().optional(), styleImageId: z.string().optional(), styleSamplePrompt: z.string().optional(),
});
export type StoryReferences = z.infer<typeof referencesSchema>;

const cardSelection = z.object({ ids: z.array(z.string().uuid()), includeNotes: z.boolean() });
const briefCardsSchema = z.object({ characters: cardSelection.optional(), scenes: cardSelection.optional() });
export type BriefCards = z.infer<typeof briefCardsSchema>;

const requiredText = z.string().trim().min(1);
const englishMode = z.enum(['brief', 'paste']);
const translationNotes = z.object({ text: z.string(), source: z.string() });
const englishOutput = z.object({ title: requiredText, english: requiredText });
const hebrewOutput = z.object({
  hebrewTitle: requiredText, hebrew: requiredText.regex(/[א-ת]/), events: requiredText,
});
const pagedHebrewOutput = hebrewOutput.omit({ hebrew: true }).extend({
  pages: z.array(z.array(requiredText.regex(/^[^\r\n]+$/))),
});
export const storySchema = z.object({
  id: z.string().uuid(), title: requiredText, english: requiredText, hebrewTitle: z.string(),
  hebrew: requiredText, events: requiredText,
  brief: z.string().optional(), briefCards: briefCardsSchema.optional(),
  englishMode: englishMode.optional(),
  englishLayout: z.object({ original: z.string().optional(), wordsPerLine: z.number().int().nonnegative(), linesPerPage: z.number().int().positive() }).optional(),
  translationNotes: translationNotes.optional(),
  illustrations: z.array(illustrationSchema).optional(), illustrationModel: z.string().optional(), glossary: glossarySchema.optional(),
});
export type Story = z.infer<typeof storySchema>;
export const workspaceSchema = z.object({ references: referencesSchema, stories: z.array(storySchema), vocabulary: z.array(wordSchema).optional() });
export type StoryWorkspace = z.infer<typeof workspaceSchema>;
export const emptyWorkspace: StoryWorkspace = { references: defaultReferences, stories: [] };

export function storyWorkspaceKey(user: string) {
  return `users/${user}/stories/workspace.json`;
}

// The CDN can change the HTTP ETag when it compresses a response. Carry the R2
// version separately so that conditional writes always use the original tag.
export const storyVersionHeader = 'X-Story-Workspace-Version';
export const newWorkspaceVersion = 'new';

export function storyWriteCondition(headers: Headers): Record<string, string> | null {
  const version = headers.get(storyVersionHeader);
  if (version === newWorkspaceVersion) return { 'If-None-Match': '*' };
  return version ? { 'If-Match': version } : null;
}

const generation = z.object({ model: requiredText, references: referencesSchema });
const sourceText = { title: z.string(), english: requiredText };
const translationContext = { ...sourceText, englishMode: englishMode.optional(), translationNotes: z.string().optional() };
export const storyRequest = z.discriminatedUnion('stage', [
  generation.extend({ stage: z.literal('english'), brief: z.string(), briefCards: briefCardsSchema.optional() }),
  generation.extend({ stage: z.literal('notes'), ...sourceText }),
  generation.extend({ stage: z.literal('hebrew'), ...translationContext }),
  generation.extend({ stage: z.literal('art'), title: requiredText, english: requiredText }),
  generation.extend({ stage: z.literal('review'), ...translationContext, id: z.string().uuid(), title: requiredText, hebrew: requiredText, hebrewTitle: z.string() }),
]);
type StoryRequest = z.infer<typeof storyRequest>;
export type StoryStage = StoryRequest['stage'];

export function translationNotesSource({ title, english }: Pick<Story, 'title' | 'english'>) {
  return JSON.stringify([normalizedWording(title), normalizedWording(english)]);
}

export function referencesForStage(stage: StoryStage, references: StoryReferences, briefCards?: BriefCards, mode?: Story['englishMode']): StoryReferences {
  if (stage === 'art') return references;
  if (stage === 'notes' || (mode === 'paste' && (stage === 'hebrew' || stage === 'review'))) {
    return { instructions: references.instructions, characters: '', scenes: '', priorStories: '' };
  }
  const selection = stage === 'english' ? briefCards : undefined;
  const characterIds = selection?.characters && new Set(selection.characters.ids);
  const sceneIds = new Set(selection?.scenes?.ids);
  const cards = (references.cards || []).filter(card =>
    (card.kind === 'character' && (!characterIds || characterIds.has(card.id))) ||
    (card.kind === 'scene' && sceneIds.has(card.id)));
  return {
    instructions: references.instructions, priorStories: references.priorStories,
    characters: selection?.characters?.includeNotes === false ? '' : references.characters,
    scenes: selection?.scenes?.includeNotes ? references.scenes : '',
    cards: cards.map(({ id, kind, name, notes, visual }) => ({ id, kind, name, notes, visual: kind === 'character' ? visual : '' })),
  };
}

function describeCards(notes: string, cards: StoryCard[]) {
  return [notes, ...cards.map(c => [c.name, c.notes, c.visual].filter(Boolean).join('\n'))].filter(Boolean).join('\n\n');
}

export function storyMessages(request: StoryRequest, library: Story[]) {
  const selection = request.stage === 'english' ? request.briefCards : undefined;
  const pasted = (request.stage === 'hebrew' || request.stage === 'review') && request.englishMode === 'paste';
  const references = referencesForStage(request.stage, request.references, selection, pasted ? 'paste' : undefined);
  const { instructions, priorStories, cards = [] } = references;
  if (request.stage === 'notes') {
    return [
      { role: 'system' as const, content: 'Prepare concise translation notes in English for an editor translating this existing story into Modern Hebrew. Read the title and the entire source for context. Identify proper names, archaic or culture-specific terms, wordplay and refrains that need a deliberate choice. For each, quote the English term, explain its sense here, recommend a Hebrew spelling with niqqud and a readable Latin transliteration, and briefly explain whether to translate its meaning or preserve its sound. Prefer an established Hebrew form when known. Flag uncertain readings as suggestions. Apply the supplied reading-level guidance. Return only JSON {"notes":["one note per term"]}. Use an empty list if no terms need notes.' },
      { role: 'user' as const, content: JSON.stringify({ instructions, title: request.title, english: request.english }) },
    ];
  }
  if (request.stage === 'hebrew' && pasted) {
    return [
      { role: 'system' as const, content: 'Translate this existing English story and its title into Modern Hebrew. Use the reading level and niqqud guidance in instructions. Preserve the meaning, voice, character names, repetitions and order of the original. Follow the editor’s translationNotes consistently for spelling, pronunciation and meaning. The English pages contain one string per reader line. Read across lines for context and supply exactly one corresponding Hebrew string per English line, including sentence fragments. Preserve every page and line boundary. Return only JSON {"hebrewTitle":"…","pages":[["first Hebrew line","second Hebrew line"]],"events":"brief factual event note in English covering the turning point and outcome"}.' },
      { role: 'user' as const, content: JSON.stringify({ instructions, title: request.title, pages: pages(request.english), translationNotes: request.translationNotes || '' }) },
    ];
  }
  if (request.stage === 'art') {
    const sources = visualPages(request.title, request.english);
    return [
      { role: 'system' as const, content: 'Art-direct a watercolor beginner reader. Plan one silent illustration per numbered page, including a cover. Ground each scene in its exact story beat. Keep recurring physical details, props and spatial relationships consistent. Vary framing and poses when the action changes. Choose only cards visibly present on that page; use their exact supplied IDs. A prop’s sceneId identifies its usual setting. Select each visible prop individually, including when a character carries it elsewhere. Return JSON {"pages":[{"page":1,"prompt":"concise visible action, setting and composition","cardIds":[]}]}. Include every page once in order. Style and selected card descriptions will be attached separately.' },
      { role: 'user' as const, content: JSON.stringify({ style: request.references.style || watercolorStyle, characters: request.references.characters, scenes: request.references.scenes,
        cards: cards.map(({ id, kind, name, notes, visual, sceneId }) => ({ id, kind, name, notes, visual, sceneId })), pages: sources.map((text, i) => ({ page: i + 1, text })) }) },
    ];
  }
  const characters = cards.filter(c => c.kind === 'character');
  const scenes = cards.filter(c => c.kind === 'scene');
  const setting = describeCards(references.scenes, scenes);
  const writingCards = {
    characters: describeCards(references.characters, characters),
    ...(selection?.characters && { selectedCharacters: characters.map(c => c.name) }),
    ...(setting && { scenes: setting }),
    ...(scenes.length > 0 && { selectedScenes: scenes.map(c => c.name) }),
  };
  if (request.stage === 'review') {
    if (pasted) return [
      { role: 'system' as const, content: 'Review this Modern Hebrew translation against the supplied English original and the editor’s translation notes. Check alignment, fidelity, consistent spellings of names, niqqud and reading level. Return only JSON {"notes":["Page number or quoted phrase, issue, and suggested Hebrew correction"]}. Report at most five material issues, or an empty list.' },
      { role: 'user' as const, content: JSON.stringify({ instructions, title: request.title, english: request.english, hebrew: request.hebrew, hebrewTitle: request.hebrewTitle, translationNotes: request.translationNotes || '' }) },
    ];
    return [
      { role: 'system' as const, content: 'Review this beginner Modern Hebrew reader for its human editor. Compare its plot and resolution with the prior events and pasted stories. Distinguish useful repetition of vocabulary from recycled plots or filler. Check line alignment, meaning, niqqud when requested, agreement, level, and character continuity. Return JSON {"notes":["Page number or quoted phrase, specific issue, and a practical suggestion"]}. Report only material issues, at most five. Return an empty list if none. Leave the text untouched.' },
      { role: 'user' as const, content: JSON.stringify({ instructions, ...writingCards, priorStories, title: request.title, english: request.english, hebrew: request.hebrew, hebrewTitle: request.hebrewTitle,
        approvedEvents: library.filter(s => s.id !== request.id).map(({ title, events }) => ({ title, events })) }) },
    ];
  }
  const system = [instructions, request.stage === 'english'
    ? 'Draft an original beginner reader story in English first. Follow the brief for the action and setting. Use the character references where relevant. Compare the premise, main action and outcome with the prior stories and approved event log. Choose different events, while allowing recurring characters, places and vocabulary. Aim for three to five short pages unless the editor specifies a length. Write one sentence per line and a blank line between pages. Omit page numbers. Return only JSON with string fields "title" and "english".'
    : 'Translate the editor’s English title and story into beginner Modern Hebrew. Preserve the events, names, meaning and order. Translate each sentence on its own matching line and preserve blank lines between pages. Also write a brief factual event note in English that identifies who did what, the turning point and the outcome for a future writer. Return only JSON with string fields "hebrewTitle", "hebrew" and "events".',
    selection?.characters && 'Feature the selectedCharacters. For an empty list, draw the cast from the brief and any supplied general character notes.',
    setting && 'Use the supplied scene notes as setting guidance. When selectedScenes are named, set the story in those locations.',
  ].filter(Boolean).join('\n\n');
  const context = request.stage === 'english'
    ? { ...writingCards, priorStories, approvedEvents: library.map(({ title, events }) => ({ title, events })), brief: request.brief }
    : { ...writingCards, title: request.title, english: request.english };
  return [{ role: 'system' as const, content: system }, { role: 'user' as const, content: JSON.stringify(context) }];
}

export function readStoryOutput(stage: StoryRequest['stage'], text: string, input?: StoryRequest) {
  const fenced = text.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  try {
    const value: unknown = JSON.parse(fenced?.[1] ?? text);
    if (stage === 'notes') return z.object({ notes: z.array(requiredText) }).parse(value);
    if (stage === 'review') return z.object({ notes: z.array(requiredText).max(5) }).parse(value);
    if (stage === 'art') {
      const plan = artPlanSchema.parse(value);
      return input?.stage === 'art' && acceptsPlan(plan.pages, visualPages(input.title, input.english), input.references.cards || []) ? plan : null;
    }
    if (stage === 'hebrew' && input?.stage === 'hebrew' && input.englishMode === 'paste') {
      const output = pagedHebrewOutput.parse(value);
      const source = pages(input.english);
      if (output.pages.length !== source.length || output.pages.some((lines, i) => lines.length !== source[i].length)) return null;
      return hebrewOutput.parse({ hebrewTitle: output.hebrewTitle, hebrew: output.pages.map(lines => lines.join('\n')).join('\n\n'), events: output.events });
    }
    return (stage === 'english' ? englishOutput : hebrewOutput).parse(value);
  } catch {
    return null;
  }
}

export function bilingualText(story: Pick<Story, 'title' | 'english' | 'hebrewTitle' | 'hebrew'>) {
  return [[story.title, story.english], [story.hebrewTitle, story.hebrew]]
    .map(parts => parts.map(p => p.trim()).filter(Boolean).join('\n\n')).filter(Boolean).join('\n\n');
}

function pages(text: string) {
  return text.trim().replace(/\r\n?/g, '\n').split(/\n(?:[^\S\n]*\n)+/)
    .map(page => page.split('\n').map(line => line.trim().replace(/\t+/g, ' ')));
}

export function readerExport(story: Pick<Story, 'title' | 'english' | 'hebrewTitle' | 'hebrew'>) {
  if (![story.title, story.hebrewTitle, story.english, story.hebrew].every(s => s.trim())) {
    return { error: 'Add a title and story text in both languages to export.' };
  }
  const english = pages(story.english);
  const hebrew = pages(story.hebrew);
  if (english.length !== hebrew.length) return { error: 'Match the page breaks in English and Hebrew to export.' };
  const blocks = [`# 1\n${story.hebrewTitle.trim().replace(/\s+/g, ' ')}\t${story.title.trim().replace(/\s+/g, ' ')}`];
  for (let index = 0; index < english.length; index++) {
    const sentences = english[index];
    if (sentences.length !== hebrew[index].length) {
      return { error: `Match the lines on page ${index + 2} to export (${sentences.length} in English, ${hebrew[index].length} in Hebrew).` };
    }
    blocks.push([`# ${index + 2}`, ...sentences.map((line, n) => `${hebrew[index][n]}\t${line}`)].join('\n'));
  }
  const slug = story.title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'story';
  return { filename: `${slug}.txt`, text: blocks.join('\n') + '\n' };
}
