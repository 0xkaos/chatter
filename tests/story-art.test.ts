import assert from 'node:assert/strict';
import test from 'node:test';
import { groupCards, illustrationRequest, importCards, replaceCard, styleSampleRequest, visualPages, type StoryCard } from '../src/lib/story-art';
import { defaultReferences, readStoryOutput, storyMessages, storyRequest, workspaceSchema } from '../src/lib/stories';
import { generateWithReferences } from '../src/lib/reference-images';

const cards = importCards('# Tamar\nRepairs clocks.\n\n## Ron\nWears glasses.', 'character', []);
const prefix = 'users/editor/images/';
const references = { ...defaultReferences, styleImageId: prefix + 'paint.png', cards: [
  { ...cards[0], imageId: prefix + 'tamar.png', visual: 'Blue glasses and a rust-colored coat.' }, cards[1],
] };
const story = { id: crypto.randomUUID(), title: 'A bell', english: 'Tamar looks up.\n\nThe bell rings.', hebrewTitle: 'פעמון', hebrew: 'תמר מרימה את הראש.\n\nהפעמון מצלצל.', events: 'Tamar finds the bell.' };

test('import updates a named card without losing its visual reference and preserves freeform legacy records', () => {
  const updated = importCards('## Tamar\r\nOpens the gate.', 'character', references.cards);
  assert.equal(updated[0].id, cards[0].id);
  assert.equal(updated[0].imageId, references.cards[0].imageId);
  assert.equal(updated[0].visual, references.cards[0].visual);
  assert.equal(updated[0].notes, 'Opens the gate.');
  assert.equal(updated[1], references.cards[1]);
  assert.throws(() => importCards('freeform notes\n# Heading', 'scene', []));
  assert.throws(() => importCards('# Name\nabc\n# NAME\nxyz', 'scene', []));
  const legacy = { references: { ...defaultReferences, characters: 'Original notes.' }, stories: [story] };
  assert.deepEqual(workspaceSchema.parse(legacy), legacy);
});

test('bulk import separates writing notes from visual details and lets the editor revise either', () => {
  const imported = importCards('# Tamar\nRepairs clocks.\nVisual: Blue cap.\nCanvas bag.\n# Noam\nWatches birds.', 'character', []);
  assert.equal(imported[0].notes, 'Repairs clocks.');
  assert.equal(imported[0].visual, 'Blue cap.\nCanvas bag.');
  assert.equal(imported[1].visual, '');
  const updated = importCards('# Tamar\nWaits.\nvisual: Red hat.', 'character', imported);
  assert.deepEqual(updated[0], { ...imported[0], notes: 'Waits.', visual: 'Red hat.' });
});

test('existing scene cards become linked props without replacing their images or page selections', () => {
  const [garage, bike] = importCards('# Garage\nAt home.\n# Bicycle 1\nFor Tamar.\nVisual: A red bell.', 'scene', []);
  bike.imageId = prefix + 'bike.png';
  const converted = replaceCard([bike, ...cards, garage], bike.id, { ...bike, kind: 'prop', sceneId: garage.id });
  const page = { page: 1, source: story.title, prompt: 'Tamar rides to school.', cardIds: [bike.id] };
  const workspace = workspaceSchema.parse({ references: { ...references, cards: converted }, stories: [{ ...story, illustrations: [page] }] });
  const saved = workspace.references.cards!;
  const prop = saved[0];
  assert.deepEqual(prop, { ...bike, kind: 'prop', sceneId: garage.id });
  assert.deepEqual(groupCards(saved), { characters: cards, scenes: [{ scene: garage, props: [prop] }], unassignedProps: [] });
  const selection = workspace.stories[0].illustrations![0].cardIds;
  assert.deepEqual(selection, [bike.id]);
  const { prompt, referenceIds } = illustrationRequest(page.prompt, selection, workspace.references);
  assert.deepEqual(referenceIds, [references.styleImageId, bike.imageId]);
  assert.match(prompt, /red bell/); assert.match(prompt, /preserve the design of Bicycle 1/);
  assert.doesNotMatch(prompt, /Garage/);
  const request = storyRequest.parse({ stage: 'art', model: 'writer', references: workspace.references, ...story });
  const artCards = JSON.parse(storyMessages(request, [])[1].content).cards;
  assert.equal(artCards[0].sceneId, garage.id); assert.equal(artCards[0].imageId, undefined);
  assert.equal(artCards[0].visual, bike.visual);
  assert.equal(artCards.find((c: { id: string }) => c.id === garage.id).kind, 'scene');
  for (const stage of ['english', 'hebrew', 'review']) {
    const request = storyRequest.parse({ stage, model: 'writer', references: workspace.references, ...story, brief: 'A bike ride on the beach.' });
    const context = JSON.parse(storyMessages(request, [])[1].content);
    assert.equal(context.props, undefined);
    assert.equal(context.scenes, undefined);
    assert.doesNotMatch(JSON.stringify(context), /Garage|Bicycle 1|red bell/);
    if (stage === 'english') assert.equal(context.brief, 'A bike ride on the beach.');
  }
});

test('moving a prop or removing its scene keeps it available under exactly one group', () => {
  const [garage, school] = importCards('# Garage\nAt home.\n# School\nAt school.', 'scene', []);
  const bike: StoryCard = { id: crypto.randomUUID(), kind: 'prop', name: 'Bicycle 2', sceneId: garage.id, notes: '', visual: '', imageId: prefix + 'bike2.png' };
  const moved = replaceCard([garage, bike, school], bike.id, { ...bike, sceneId: school.id });
  assert.deepEqual(groupCards(moved).scenes.map(group => group.props.map(p => p.id)), [[], [bike.id]]);
  for (const replacement of [undefined, { ...school, kind: 'prop' as const }]) {
    const updated = replaceCard(moved, school.id, replacement);
    const { unassignedProps, scenes } = groupCards(updated);
    assert.equal(unassignedProps[0].id, bike.id); assert.equal(unassignedProps[0].imageId, bike.imageId);
    assert.equal(unassignedProps[0].sceneId, undefined);
    assert.deepEqual(scenes, [{ scene: garage, props: [] }]);
    assert.ok(workspaceSchema.safeParse({ references: { ...references, cards: updated }, stories: [] }).success);
  }
  assert.equal(workspaceSchema.safeParse({ references: { ...references, cards: [bike] }, stories: [] }).success, false);
});

test('the art plan covers the actual reader pages and accepts only known card IDs', () => {
  const req = storyRequest.parse({ stage: 'art', model: 'writer', references, ...story });
  const context = JSON.parse(storyMessages(req, [])[1].content);
  assert.deepEqual(context.pages.map((p: {text: string}) => p.text), visualPages(story.title, story.english));
  assert.equal(context.cards[0].visual, references.cards[0].visual);
  assert.equal(context.cards[0].imageId, undefined);
  const pages = [1, 2, 3].map(page => ({ page, prompt: 'Tamar waits by the gate.', cardIds: [cards[0].id] }));
  assert.deepEqual(readStoryOutput('art', JSON.stringify({ pages }), req), { pages });
  assert.equal(readStoryOutput('art', JSON.stringify({ pages: pages.slice(1) }), req), null);
  pages[1].cardIds = [crypto.randomUUID()];
  assert.equal(readStoryOutput('art', JSON.stringify({ pages }), req), null);
});

test('illustrations reference the correct role and character and reuse identical images once', () => {
  const req = illustrationRequest('Puddles at the gate.', [cards[0].id], references);
  assert.deepEqual(req.referenceIds, [references.styleImageId, references.cards[0].imageId]);
  assert.match(req.prompt, /Image 1.*painting/);
  assert.match(req.prompt, /Image 2.*Tamar/);
  assert.match(req.prompt, /rust-colored coat/);
  assert.doesNotMatch(req.prompt, /Ron/);
  assert.deepEqual(illustrationRequest('A bell.', [cards[0].id], { ...references, styleImageId: references.cards[0].imageId }).referenceIds, [references.cards[0].imageId]);
  assert.throws(() => illustrationRequest('missing', ['removed-card'], references));
});

test('a saved style sample prompt replaces the whole suggestion and keeps the selected image attached', () => {
  const legacy = { ...references, style: 'Ink on cream paper.' };
  const suggested = styleSampleRequest(legacy);
  assert.match(suggested.prompt, /Ink on cream paper/);
  assert.match(suggested.prompt, /blue cup/);
  assert.match(suggested.prompt, /without lettering/);

  const prompt = 'Layered paper cutouts of a night market.\nLetter the sign “OPEN”.';
  const saved = workspaceSchema.parse({ references: { ...legacy, styleSamplePrompt: prompt }, stories: [] }).references;
  assert.deepEqual(styleSampleRequest(saved), { prompt, referenceIds: [references.styleImageId] });
  assert.deepEqual(styleSampleRequest({ ...saved, styleImageId: undefined }), { prompt, referenceIds: [] });
  assert.equal(styleSampleRequest({ ...saved, styleSamplePrompt: '  ' }).prompt, '');
  assert.deepEqual(illustrationRequest('Tamar at the gate.', [cards[0].id], saved), illustrationRequest('Tamar at the gate.', [cards[0].id], legacy));
});

test('editorial review compares other story events and leaves the current draft out of the prior-event log', () => {
  const other = { ...story, id: crypto.randomUUID(), title: 'Earlier story' };
  const req = storyRequest.parse({ stage: 'review', model: 'writer', references, ...story });
  assert.deepEqual(JSON.parse(storyMessages(req, [story, other])[1].content).approvedEvents, [{ title: other.title, events: other.events }]);
  assert.deepEqual(readStoryOutput('review', '{"notes":[],"english":"a rewrite"}', req), { notes: [] });
});

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mNgYGgAAACEAIH3iD0+AAAAAElFTkSuQmCC';
for (const model of ['seedream-4-5', 'grok-imagine-image-2.0', 'gpt-image-1.5']) {
  test(model + ' sends private reference pixels in order and saves the result', async t => {
    const seen: string[] = [];
    const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0));
    const put = t.mock.fn(async () => {});
    const get = async (key: string) => { seen.push(key); return { size: bytes.length, arrayBuffer: async () => bytes.buffer }; };
    const bucket = { get, put } as unknown as CloudflareEnv['CHATTER_DATA'];
    t.mock.method(globalThis, 'fetch', async (url: string, opts: RequestInit) => {
      assert.equal(new Headers(opts.headers).get('Authorization'), 'Bearer fixture');
      if (model.startsWith('gpt')) {
        assert.equal(url, 'https://api.openai.com/v1/images/edits');
        const form = opts.body as FormData;
        assert.equal(form.getAll('image[]').length, 2);
        for (const blob of form.getAll('image[]')) assert.deepEqual(new Uint8Array(await (blob as Blob).arrayBuffer()), bytes);
      } else {
        assert.equal(url, model.startsWith('seedream') ? 'https://api.getimg.ai/v2/images/generations' : 'https://api.x.ai/v1/images/edits');
        const body = JSON.parse(String(opts.body));
        assert.deepEqual(body.images.map((im: {url: string}) => im.url), Array(2).fill('data:image/png;base64,' + png));
      }
      return Response.json({ data: [{ b64_json: png }] });
    });
    const ids = [prefix + 'style.png', prefix + 'character.png'];
    const response = await generateWithReferences(model, 'paint', ids, '3:2', { CHATTER_DATA: bucket, XAI_API_KEY: 'fixture', OPENAI_API_KEY: 'fixture', GETIMG_V2_API_KEY: 'fixture' }, 'editor', new AbortController().signal);
    assert.equal(response.status, 200); assert.deepEqual(seen, ids); assert.equal(put.mock.callCount(), 1);
  });
}
test('rejects another user’s key and reference-incompatible models before a provider call', async t => {
  const get = t.mock.fn(), fetch = t.mock.method(globalThis, 'fetch');
  const env = { CHATTER_DATA: { get } as unknown as CloudflareEnv['CHATTER_DATA'] };
  for (const [model, key] of [['gpt-image-1.5', 'users/other/images/1.png'], ['flux-schnell', prefix + '1.png']]) {
    assert.equal((await generateWithReferences(model, 'paint', [key], '1:1', env, 'editor', new AbortController().signal)).status, 400);
  }
  assert.equal(get.mock.callCount(), 0); assert.equal(fetch.mock.callCount(), 0);
});
