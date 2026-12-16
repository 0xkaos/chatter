import assert from 'node:assert/strict';
import test from 'node:test';
import { bilingualText, defaultReferences, newWorkspaceVersion, readerExport, readStoryOutput, storyMessages, storyRequest, storyVersionHeader, storyWriteCondition, translationNotesSource, workspaceSchema, type BriefCards, type Story } from '../src/lib/stories';
import { importCards } from '../src/lib/story-art';
import { formatEnglishLayout, normalizedWording } from '../src/lib/story-layout';

const references = { ...defaultReferences, characters: 'Tamar fixes things.', scenes: 'A courtyard.', priorStories: 'They already fixed the gate.' };
const story: Story = {
  id: '12345678-1234-4123-9123-123456789012', title: 'The bell', hebrewTitle: 'הַפַּעֲמוֹן',
  english: 'Tamar listens.\nShe hears a bell.\n\nThe door opens.',
  hebrew: 'תָּמָר מַקְשִׁיבָה.\nהִיא שׁוֹמַעַת פַּעֲמוֹן.\n\nהַדֶּלֶת נִפְתַּחַת.',
  events: 'A bell leads Tamar to the courtyard door.',
};

test('reference saves use the R2 version even if the HTTP ETag changes or disappears', () => {
  const headers = new Headers({ [storyVersionHeader]: '"saved-revision"', ETag: 'W/"compressed"' });
  assert.deepEqual(storyWriteCondition(headers), { 'If-Match': '"saved-revision"' });
  headers.delete('ETag');
  assert.deepEqual(storyWriteCondition(headers), { 'If-Match': '"saved-revision"' });
});

test('only an explicitly empty workspace uses a create-only write', () => {
  const headers = new Headers({ ETag: '"response-body"' });
  assert.equal(storyWriteCondition(headers), null);
  headers.set(storyVersionHeader, newWorkspaceVersion);
  assert.deepEqual(storyWriteCondition(headers), { 'If-None-Match': '*' });
});

test('English drafting includes editorial references and only the approved title and event note from the archive', () => {
  const input = storyRequest.parse({ stage: 'english', model: 'writing', references, brief: 'A new visitor' });
  const [system, user] = storyMessages(input, [story]);
  assert.ok(system.content.includes(references.instructions));
  assert.deepEqual(JSON.parse(user.content), {
    characters: references.characters, priorStories: references.priorStories,
    approvedEvents: [{ title: story.title, events: story.events }], brief: 'A new visitor',
  });
});

test('the brief opts into scene cards and general scene notes independently of characters', () => {
  const [tamar, ron] = importCards('# Tamar\nRepairs clocks.\n# Ron\nKeeps bees.', 'character', []);
  const [yard, shop] = importCards('# Courtyard\nBlue gate.\nVisual: Wide watercolor view.\n# Shop\nGreen door.', 'scene', []);
  const [bike, lamp, ball] = importCards('# Bicycle\nRed frame.\n# Lamp\nBrass.\n# Ball\nWhite.', 'prop', []);
  const cards = [tamar, ron, yard, shop, { ...bike, sceneId: yard.id }, { ...lamp, sceneId: shop.id }, ball];
  function draft(briefCards?: BriefCards) {
    const request = storyRequest.parse({ stage: 'english', model: 'writer', references: { ...references, cards }, brief: 'A visitor', briefCards });
    return JSON.parse(storyMessages(request, [story])[1].content);
  }
  const chosen = draft({ characters: { ids: [tamar.id], includeNotes: false }, scenes: { ids: [yard.id], includeNotes: true } });
  assert.deepEqual(chosen.selectedCharacters, ['Tamar']);
  assert.deepEqual(chosen.selectedScenes, ['Courtyard']);
  assert.equal(chosen.characters, 'Tamar\nRepairs clocks.');
  assert.equal(chosen.scenes, references.scenes + '\n\nCourtyard\nBlue gate.');
  assert.equal(chosen.props, undefined);
  assert.deepEqual(chosen.approvedEvents, [{ title: story.title, events: story.events }]);

  assert.equal(draft().scenes, undefined);
  assert.equal(draft().selectedScenes, undefined);
  assert.equal(draft().props, undefined);
  const noScenes = draft({ scenes: { ids: [], includeNotes: false } });
  assert.deepEqual(noScenes, draft());
  assert.deepEqual(draft({ scenes: { ids: [crypto.randomUUID()], includeNotes: false } }), draft());
  const picked = draft({ scenes: { ids: [shop.id], includeNotes: false } });
  assert.equal(picked.scenes, 'Shop\nGreen door.');
  assert.deepEqual(picked.selectedScenes, ['Shop']);
  const sceneNotes = draft({ scenes: { ids: [], includeNotes: true } });
  assert.equal(sceneNotes.scenes, references.scenes);
  assert.equal(sceneNotes.selectedScenes, undefined);
  const notesOnly = draft({ characters: { ids: [shop.id, crypto.randomUUID()], includeNotes: true } });
  assert.equal(notesOnly.characters, references.characters);
  assert.deepEqual(notesOnly.selectedCharacters, []);
  assert.equal(notesOnly.scenes, draft().scenes);
});

test('Hebrew translation uses the edited English and returns only the translation and a proposed event note', () => {
  const english = 'Tamar opens the gate.';
  const input = storyRequest.parse({ stage: 'hebrew', model: 'writing', references, title: 'The gate', english });
  const [, user] = storyMessages(input, [story]);
  assert.deepEqual(JSON.parse(user.content), { characters: references.characters, title: 'The gate', english });
  const translation = { hebrewTitle: 'השער', hebrew: 'תמר פותחת את השער.', events: 'Tamar opens the gate.' };
  assert.deepEqual(readStoryOutput('hebrew', JSON.stringify({ ...translation, english: 'Unexpected rewrite.' })), translation);
  assert.equal(readStoryOutput('hebrew', '{"hebrew":"בלבד"}'), null);
  assert.equal(readStoryOutput('english', 'No draft'), null);
  assert.deepEqual(readStoryOutput('english', '```json\n{"title":"A","english":"A line."}\n```'), { title: 'A', english: 'A line.' });
});

test('reader export pairs titles and every sentence in Hebrew-first order, including niqqud and page breaks', () => {
  const result = readerExport({ ...story, english: story.english.replace(/\n/g, '\r\n') });
  assert.equal(result.filename, 'the-bell.txt');
  assert.equal(result.text, [
    '# 1', 'הַפַּעֲמוֹן\tThe bell', '# 2', 'תָּמָר מַקְשִׁיבָה.\tTamar listens.',
    'הִיא שׁוֹמַעַת פַּעֲמוֹן.\tShe hears a bell.', '# 3', 'הַדֶּלֶת נִפְתַּחַת.\tThe door opens.', '',
  ].join('\n'));
  assert.equal(bilingualText(story), [story.title, story.english, story.hebrewTitle, story.hebrew].join('\n\n'));
});

test('a missing page, sentence or title prevents a misaligned export', () => {
  assert.match(readerExport({ ...story, hebrew: 'אחד' }).error || '', /page breaks/);
  assert.match(readerExport({ ...story, hebrew: 'אחד\n\nשתיים' }).error || '', /page 2 to export \(2 in English, 1 in Hebrew\)/);
  assert.match(readerExport({ ...story, hebrewTitle: ' ' }).error || '', /title/);
});

test('pasted English keeps the source words, punctuation, and intra-line spacing when reflowed', () => {
  const text = '“Come back!” said Mr. McGregor.  Peter  ran.\r\n\r\nJohnny-Cake rolled\r\non and on, past the old woman and the little boy.';
  assert.equal(formatEnglishLayout(text, { wordsPerLine: 0, linesPerPage: 2 }),
    '“Come back!” said Mr. McGregor.\nPeter  ran.\n\nJohnny-Cake rolled on and on, past the old woman and the little boy.');
  const short = formatEnglishLayout(text, { wordsPerLine: 8, linesPerPage: 3 });
  assert.equal(normalizedWording(short), normalizedWording(text));
  assert.match(short, /Johnny-Cake rolled on and on,\n\n/);
  assert.ok(short.split('\n').every(line => normalizedWording(line).split(' ').length <= 8));
  assert.equal(formatEnglishLayout('  \r\n ', { wordsPerLine: 8, linesPerPage: 1 }), '');
  assert.equal(formatEnglishLayout('“Johnny-Cake!”\n\nA pie?', { wordsPerLine: 8, linesPerPage: 1 }), '“Johnny-Cake!”\n\nA pie?');
});

test('notes use the pasted English and reading guidance, survive reflow, and follow the story into storage', () => {
  const input = storyRequest.parse({ stage: 'notes', model: 'writing', references, title: story.title, english: story.english });
  const [system, user] = storyMessages(input, [story]);
  assert.match(system.content, /Latin transliteration/);
  assert.deepEqual(JSON.parse(user.content), { instructions: references.instructions, title: story.title, english: story.english });
  assert.deepEqual(readStoryOutput('notes', '{"notes":[], "english":"rewritten"}', input), { notes: [] });
  assert.equal(readStoryOutput('notes', '{"notes":[" "]}', input), null);
  const original = story.english.replace(/\n+/g, ' ');
  const source = translationNotesSource({ title: story.title, english: original });
  assert.equal(source, translationNotesSource(story));
  assert.notEqual(source, translationNotesSource({ ...story, title: 'Changed' }));
  assert.notEqual(source, translationNotesSource({ ...story, english: story.english + '!' }));
  const pasted = { ...story, englishMode: 'paste', englishLayout: { original, wordsPerLine: 8, linesPerPage: 2 }, translationNotes: { source, text: 'Keep the editor’s spelling.' } };
  assert.deepEqual(workspaceSchema.parse({ references, stories: [story, pasted] }).stories, [story, pasted]);
});

test('pasted translation takes the edited notes and reconstructs exactly the English page and line layout', () => {
  const translationNotes = 'Use this spelling for the name.';
  const input = storyRequest.parse({ stage: 'hebrew', model: 'writing', references, title: story.title, english: story.english, englishMode: 'paste', translationNotes });
  const [, user] = storyMessages(input, [story]);
  assert.deepEqual(JSON.parse(user.content), { instructions: references.instructions, title: story.title,
    pages: [['Tamar listens.', 'She hears a bell.'], ['The door opens.']], translationNotes });
  const result = { pages: story.hebrew.split('\n\n').map(page => page.split('\n')), hebrewTitle: story.hebrewTitle, events: story.events };
  assert.deepEqual(readStoryOutput('hebrew', JSON.stringify({ ...result, english: 'A rewrite.' }), input),
    { hebrew: story.hebrew, hebrewTitle: story.hebrewTitle, events: story.events });
  for (const pages of [[['א', 'ב']], [['א'], ['ב', 'ג']], [['א\nב', 'ג'], ['ד']]]) {
    assert.equal(readStoryOutput('hebrew', JSON.stringify({ ...result, pages }), input), null);
  }
});
