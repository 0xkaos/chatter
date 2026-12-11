import { z } from 'zod';

export const defaultReferences = {
  instructions: 'Write short stories for a beginning Modern Hebrew reader. Use a small cast, concrete actions, common words and short sentences. Let the reader infer one small surprise from the action. Recycle useful vocabulary across stories. Use natural contemporary Israeli Hebrew with niqqud for beginners. Keep names, grammatical gender and point of view consistent.',
  characters: '',
  scenes: '',
  priorStories: '',
};

const referencesSchema = z.object({
  instructions: z.string(), characters: z.string(), scenes: z.string(), priorStories: z.string(),
});
export type StoryReferences = z.infer<typeof referencesSchema>;

const requiredText = z.string().trim().min(1);
const englishOutput = z.object({ title: requiredText, english: requiredText });
const hebrewOutput = z.object({
  hebrewTitle: requiredText, hebrew: requiredText.regex(/[א-ת]/), events: requiredText,
});
export const storySchema = z.object({
  id: z.string().uuid(), title: requiredText, english: requiredText, hebrewTitle: z.string(),
  hebrew: requiredText, events: requiredText,
});
export type Story = z.infer<typeof storySchema>;
export const workspaceSchema = z.object({ references: referencesSchema, stories: z.array(storySchema) });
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
export const storyRequest = z.discriminatedUnion('stage', [
  generation.extend({ stage: z.literal('english'), brief: z.string() }),
  generation.extend({ stage: z.literal('hebrew'), title: z.string(), english: requiredText }),
]);
type StoryRequest = z.infer<typeof storyRequest>;

export function storyMessages(request: StoryRequest, library: Story[]) {
  const { instructions, characters, scenes, priorStories } = request.references;
  const system = [instructions, request.stage === 'english'
    ? 'Draft an original beginner reader story in English first. Follow the brief and the supplied character and scene cards. Compare the premise, main action and outcome with the prior stories and approved event log. Choose different events, while allowing recurring characters, places and vocabulary. Aim for three to five short pages unless the editor specifies a length. Write one sentence per line and a blank line between pages. Omit page numbers. Return only JSON with string fields "title" and "english".'
    : 'Translate the editor’s English title and story into beginner Modern Hebrew. Preserve the events, names, meaning and order. Translate each sentence on its own matching line and preserve blank lines between pages. Also write a brief factual event note in English that identifies who did what, the turning point and the outcome for a future writer. Return only JSON with string fields "hebrewTitle", "hebrew" and "events".',
  ].filter(Boolean).join('\n\n');
  const context = request.stage === 'english'
    ? { characters, scenes, priorStories, approvedEvents: library.map(({ title, events }) => ({ title, events })), brief: request.brief }
    : { characters, scenes, title: request.title, english: request.english };
  return [{ role: 'system' as const, content: system }, { role: 'user' as const, content: JSON.stringify(context) }];
}

export function readStoryOutput(stage: StoryRequest['stage'], text: string) {
  const fenced = text.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  try {
    const value: unknown = JSON.parse(fenced?.[1] ?? text);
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
