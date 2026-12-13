import { z } from 'zod';

export const watercolorStyle = 'Simple storybook watercolor on warm ivory paper, transparent washes, soft pencil contours, a limited palette and generous open space.';
export const cardSchema = z.object({
  id: z.string().uuid(), kind: z.enum(['character', 'scene', 'prop']), name: z.string().trim().min(1),
  notes: z.string(), visual: z.string(), imageId: z.string().optional(), sceneId: z.string().uuid().optional(),
});
export type StoryCard = z.infer<typeof cardSchema>;

export function groupCards(cards: StoryCard[]) {
  const characters = cards.filter(card => card.kind === 'character');
  const scenes = cards.filter(card => card.kind === 'scene').map(scene => ({ scene, props: [] as StoryCard[] }));
  const propsByScene = new Map(scenes.map(({ scene, props }) => [scene.id, props]));
  const unassignedProps: StoryCard[] = [];
  for (const card of cards) {
    if (card.kind !== 'prop') continue;
    const props = propsByScene.get(card.sceneId ?? '') ?? unassignedProps;
    props.push(card);
  }
  return { characters, scenes, unassignedProps };
}

// Keep props available if their scene is removed or converted into a prop.
export function replaceCard(cards: StoryCard[], id: string, replacement?: StoryCard): StoryCard[] {
  return cards.flatMap(card => {
    if (card.id === id) return replacement ? [replacement] : [];
    if (card.sceneId === id && replacement?.kind !== 'scene') return [{ ...card, sceneId: undefined }];
    return [card];
  });
}
export const artPlanSchema = z.object({
  pages: z.array(z.object({ page: z.number().int().positive(), prompt: z.string().trim().min(1), cardIds: z.array(z.string().uuid()) })),
});
export const illustrationSchema = artPlanSchema.shape.pages.element.extend({
  source: z.string(), imageId: z.string().optional(), renderedPrompt: z.string().optional(),
  renderedRefs: z.array(z.string()).optional(),
  prompt: z.string(),
});
export type Illustration = z.infer<typeof illustrationSchema>;
export type ArtSettings = { cards?: StoryCard[]; style?: string; styleImageId?: string };

export function importCards(text: string, kind: StoryCard['kind'], cards: StoryCard[]): StoryCard[] {
  const imported: { name: string; lines: string[] }[] = [];
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const heading = line.match(/^#{1,2}\s+(.+?)\s*$/);
    if (heading?.[1].trim()) imported.push({ name: heading[1].trim(), lines: [] });
    else if (imported.length) imported[imported.length - 1].lines.push(line);
    else if (line.trim()) throw new Error('Start each card with a heading such as “# Tamar”, followed by its notes.');
  }
  if (!imported.length) throw new Error('Add a heading and notes for each card.');
  const result = [...cards];
  const seen = new Set<string>();
  for (const { name, lines } of imported) {
    const key = name.toLowerCase();
    if (seen.has(key)) throw new Error('Each imported card needs a distinct name.');
    seen.add(key);
    const index = result.findIndex(card => card.kind === kind && card.name.trim().toLowerCase() === key);
    const visualLine = lines.findIndex(line => /^Visual:/i.test(line));
    const notes = (visualLine < 0 ? lines : lines.slice(0, visualLine)).join('\n').trim();
    const visual = visualLine < 0 ? result[index]?.visual || ''
      : [lines[visualLine].slice('Visual:'.length), ...lines.slice(visualLine + 1)].join('\n').trim();
    if (index === -1) result.push({ id: crypto.randomUUID(), kind, name, notes, visual });
    else result[index] = { ...result[index], name, notes, visual };
  }
  return result;
}

export function visualPages(title: string, english: string) {
  if (!title.trim() || !english.trim()) return [];
  return [title.trim(), ...english.trim().replace(/\r\n?/g, '\n').split(/\n(?:[^\S\n]*\n)+/).map(p => p.trim())];
}

export function acceptsPlan(pages: z.infer<typeof artPlanSchema>['pages'], sources: string[], cards: StoryCard[]) {
  const ids = new Set(cards.map(c => c.id));
  return pages.length === sources.length && pages.every((p, i) => p.page === i + 1 &&
    new Set(p.cardIds).size === p.cardIds.length && p.cardIds.every(id => ids.has(id)));
}

export function illustrationRequest(prompt: string, cardIds: string[], settings: ArtSettings) {
  const parts = [settings.style?.trim() || watercolorStyle, prompt.trim()];
  const referenceIds: string[] = [];
  function reference(id: string, purpose: string) {
    if (!referenceIds.includes(id)) referenceIds.push(id);
    parts.push(`Image ${referenceIds.indexOf(id) + 1} — ${purpose}.`);
  }
  if (settings.styleImageId) reference(settings.styleImageId, 'match the painting technique and palette');
  for (const id of cardIds) {
    const card = settings.cards?.find(c => c.id === id);
    if (!card) throw new Error('A selected card was removed. Update the page’s card selection.');
    parts.push(`${card.name}: ${(card.visual || card.notes).trim()}`);
    const feature = { character: 'appearance', scene: 'setting', prop: 'design' }[card.kind];
    if (card.imageId) reference(card.imageId, `preserve the ${feature} of ${card.name}`);
  }
  parts.push('Paint a single illustration without lettering, captions or page numbers.');
  return { prompt: parts.filter(Boolean).join('\n'), referenceIds };
}

export function styleSampleRequest(settings: ArtSettings & { styleSamplePrompt?: string }) {
  const suggested = illustrationRequest('A style study: a blue cup, two oranges and a small leafy branch on a wooden table.', [], settings);
  return { prompt: settings.styleSamplePrompt?.trim() ?? suggested.prompt, referenceIds: suggested.referenceIds };
}
