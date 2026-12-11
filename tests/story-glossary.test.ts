import assert from 'node:assert/strict';
import test from 'node:test';
import { applyGlossAnswer, changeUse, changeWord, finalGlossBatch, importReaderWords, nextGlossBatch, readGlossAnswer,
  rememberVocabulary, storyGlossary, wordKey } from '../src/lib/story-glossary';
import { exportIllustratedReader, pendingIllustrationPages } from '../src/lib/illustrated-reader';

const book = { title: 'Itai', hebrewTitle: 'אִיתַי', english: 'A barber sees a book.', hebrew: 'ספר רוֹאֶה ספר.' };
const base = storyGlossary(book);
const next = nextGlossBatch(base);
const answer = { defaults: [[0, 'sefer', 'a book']], exceptions: [[0, 0, 'sapar', 'a barber']] };
const parsed = readGlossAnswer(next.batch, answer)!;

test('the seed matches the published reader, including equivalent vowel mark order, punctuation, names and prefixes', () => {
  const reused = storyGlossary({ ...book, english: 'Itai sees the car.', hebrew: '״אִיתַי״ רוֹאֶה הַמְּכוֹנִית.' });
  assert.equal(reused.words.length, 3);
  assert.ok(reused.words.every(w => w.en && w.reading));
  assert.deepEqual(nextGlossBatch(reused).positions, []);
  assert.equal(wordKey('הַמְּכוֹנִית.'), wordKey('הַמְּכוֹנִית'));
  assert.notEqual(wordKey('סֵפֶר'), wordKey('סַפָּר'));
  assert.notEqual(wordKey('הַמְּכוֹנִית'), wordKey('לַמְּכוֹנִית'));
  assert.equal(next.batch.forms.length, 1);
  assert.equal(next.batch.forms[0].word, 'ספר');
  assert.deepEqual(next.batch.lines, [{ he: book.hebrew, en: book.english, targets: [[0,0], [2,0]] }]);
});

test('one new default and a positional exception survive reloading and the unchanged batch can be skipped', () => {
  assert.ok(parsed);
  const data = applyGlossAnswer(base, next, parsed);
  assert.equal(data.words.find(w => w.word === 'ספר')?.reading, 'sefer');
  assert.deepEqual(data.lines[1].uses, [{ at: 0, reading: 'sapar', en: 'a barber' }]);
  assert.deepEqual(nextGlossBatch(storyGlossary({ ...book, glossary: data })).positions, []);
  const library = rememberVocabulary([], data);
  const different = storyGlossary({ ...book, hebrew: 'ספר.', english: 'A book.' }, library);
  assert.deepEqual(different.lines[1].uses, []);
  assert.deepEqual(nextGlossBatch(different).batch.forms, [{ word: 'ספר', reading: 'sefer', en: 'a book' }]);
  const stale = storyGlossary({ ...book, english: 'A book sees a barber.', glossary: data });
  assert.deepEqual(stale.lines[1].checked, []);
  assert.deepEqual(stale.lines[1].uses, []);
  assert.ok(nextGlossBatch(stale).positions.length);
});

test('a known gloss can be checked in context without asking for any defaults', () => {
  const data = storyGlossary({ ...book, hebrew: 'הַסֵּפֶר.', english: 'School.' });
  const request = nextGlossBatch(data);
  assert.deepEqual(request.batch.forms.map(w => w.word), [wordKey('הַסֵּפֶר')]);
  assert.ok(readGlossAnswer(request.batch, {defaults:[], exceptions:[[0,0,'ha-sefer','part of the word for school']]}));
  assert.equal(readGlossAnswer(request.batch, {defaults:[[0,'ha-sefer','the book']],exceptions:[]}),null);
  assert.ok(finalGlossBatch(data).positions.flat().includes(0));
});

test('one English match cannot excuse two uses of the same pointed Hebrew word', () => {
  const word = wordKey('עַיִן');
  const data = storyGlossary({ ...book, hebrew: 'עַיִן עַיִן', english: 'An eye, a spring.' }, [{ word, en: 'an eye', reading: 'ayin' }]);
  assert.deepEqual(nextGlossBatch(data).batch.lines[0].targets, [[0,0],[1,0]]);
});

test('invalid, missing and duplicate IDs cannot land on unrelated tokens', () => {
  for (const bad of [
    { defaults: [], exceptions: [] }, { ...answer, defaults: [...answer.defaults, ...answer.defaults] },
    { ...answer, exceptions: [[0,1,'x','y']] }, { ...answer, exceptions: [[1,0,'x','y']] },
    { ...answer, exceptions: [...answer.exceptions, ...answer.exceptions] },
  ]) assert.equal(readGlossAnswer(next.batch, bad), null);
});

test('an editor can correct a single token, reset it or change the shared default', () => {
  const data = applyGlossAnswer(base, next, parsed);
  const partial = changeUse(data, 1, 2, { reading: 'editor', en: '' });
  const pending = nextGlossBatch(partial);
  assert.deepEqual(pending.batch.lines[0].targets, [[2,0]]);
  const repaired = applyGlossAnswer(partial,pending,{defaults:[],exceptions:[]});
  assert.equal(repaired.lines[1].uses[1].reading,'editor');
  assert.equal(repaired.lines[1].uses[1].en,'a book');
  const cleared = changeUse(repaired, 1, 2);
  assert.equal(cleared.lines[1].uses.length,1);
  const updated = changeWord(cleared, 'ספר', { en: 'book volume' });
  assert.equal(nextGlossBatch(updated).batch.lines.length, 0);
  assert.deepEqual(nextGlossBatch(changeWord(data, 'ספר', { en: 'a volume' })).batch.lines[0].targets, [[2,0]]);
  const remembered = rememberVocabulary(rememberVocabulary([],data),updated,data);
  assert.equal(rememberVocabulary(remembered,data,data).find(w=>w.word==='ספר')?.en,'book volume');
});

test('completed batches are retained across retries and common words are defined once across batches', () => {
  const long = storyGlossary({ ...book, hebrew: Array(16).fill('ספר').join('\n'), english: Array.from({length:16},(_,i) => 'A book in example ' + i).join('\n') });
  const first = nextGlossBatch(long);
  assert.equal(first.positions.length,12);
  const after = applyGlossAnswer(long, first, {defaults:[[0,'sefer','a book']],exceptions:[]});
  const second = nextGlossBatch(after);
  assert.equal(second.positions.length,4);
  assert.equal(second.batch.forms[0].reading,'sefer');
  assert.equal(nextGlossBatch(applyGlossAnswer(after,second,{defaults:[],exceptions:[]})).positions.length,0);
});

test('identical bilingual contexts are sent once and each occurrence remains independently editable', () => {
  const repeated = storyGlossary({ ...book, hebrew: book.hebrew + '\n\n' + book.hebrew, english: book.english + '\n\n' + book.english });
  const request = nextGlossBatch(repeated);
  assert.deepEqual(request.positions,[[1,2]]);
  const filled = applyGlossAnswer(repeated, request, parsed);
  assert.deepEqual(filled.lines[1].uses,filled.lines[2].uses);
  assert.equal(changeUse(filled,2,0).lines[1].uses.length,1);
});

test('reader vocabulary imports keep existing editorial entries and reject half-filled files atomically', () => {
  const saved=[{word:'ספר',reading:'sefer',en:'a book'}];
  assert.equal(importReaderWords([{...saved[0],en:'a barber'}],saved)[0].en,'a book');
  assert.throws(()=>importReaderWords([{word:'new',reading:'',en:'new'}],saved));
});

test('final pass checks the entire plot in order, can supersede an automatic sense and protects editorial readings', () => {
  const fresh = finalGlossBatch(base);
  const missing = fresh.batch.forms.findIndex(w => w.word === 'ספר');
  const fromScratch = readGlossAnswer(fresh.batch, {defaults:[[missing,'sefer','a book']],exceptions:[[1,0,'sapar','a barber']]});
  assert.ok(fromScratch);
  assert.deepEqual(applyGlossAnswer(base,fresh,fromScratch,'final').lines[1].uses, [{at:0,reading:'sapar',en:'a barber'}]);
  const data = applyGlossAnswer(base, next, parsed);
  const manual = changeUse(data, 1, 2, { reading: 'sefer', en: 'a printed book' });
  const final = finalGlossBatch(manual);
  assert.deepEqual(final.batch.lines.map(l => l.he), [book.hebrewTitle, book.hebrew]);
  assert.deepEqual(final.batch.lines.map(l => l.page), [1, 2]);
  assert.deepEqual(final.batch.lines[1].fixed, [[2, 'sefer', 'a printed book']]);
  assert.deepEqual(final.batch.lines[1].targets.map(([at]) => at), [0, 1]);
  assert.equal(new Set(final.batch.forms.map(w => w.word)).size, final.batch.forms.length);
  const checked = applyGlossAnswer(manual, final, { defaults: [], exceptions: [] }, 'final');
  assert.deepEqual(checked.lines[1].uses, [{ at: 2, reading: 'sefer', en: 'a printed book' }]);
  assert.equal(storyGlossary({ ...book, glossary: checked }).finalReviewed, true);
  assert.equal(storyGlossary({ ...book, title: 'The visitor', glossary: checked }).finalReviewed, undefined);
  assert.equal(changeWord(checked, 'ספר', {en: 'a volume'}).finalReviewed, undefined);
  const long = storyGlossary({ ...book, hebrew: Array(15).fill('ספר').join('\n'), english: Array(15).fill('A book.').join('\n') });
  assert.equal(finalGlossBatch(long).batch.lines.length, 16);
});

test('offline HTML embeds one default per word, marks only exceptions, and safely round-trips editorial text', async () => {
  const glossary = changeWord(applyGlossAnswer(base,next,parsed),'ספר',{en:'book </script> & "volume"'});
  const {blob}=await exportIllustratedReader({...book,id:crypto.randomUUID(),events:'Meet a barber.',glossary},new AbortController().signal);
  const html=await blob.text();
  const match=html.match(/id="story-glossary" type="application\/json">([^<]+)<\/script>/);
  assert.ok(match);
  assert.equal(JSON.parse(match[1]).filter((v:{word:string})=>v.word==='ספר').length,1);
  assert.equal(JSON.parse(match[1]).find((v:{word:string})=>v.word==='ספר').en,'book </script> & "volume"');
  assert.equal(html.match(/data-word-index=/g)?.length,1);
  assert.match(html,/data-word-index="0" data-reading="sapar" data-en="a barber"/);
});

test('the reader export only packages prepared words and artwork and never calls the definer', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network call'); });
  const story = { ...book, id: crypto.randomUUID(), events: 'Meet a barber.' };
  const signal = new AbortController().signal;
  await assert.rejects(exportIllustratedReader(story, signal), /Generate word lookups/);
  const glossary = applyGlossAnswer(base, next, parsed);
  const prepared = { ...story, glossary };
  const unfinished = changeUse(glossary, 1, 0, { en: 'barber', reading: '' });
  await assert.rejects(exportIllustratedReader({ ...story, glossary: unfinished }, signal), /Generate word lookups/);
  const art = { page: 2, source: book.english, prompt: 'Draw a barber.', cardIds: [] };
  assert.deepEqual(pendingIllustrationPages({ ...prepared, illustrations: [art] }), [2]);
  const proof = await exportIllustratedReader({ ...prepared, illustrations: [art] }, signal);
  assert.doesNotMatch(await proof.blob.text(), /<img /);
  assert.deepEqual(pendingIllustrationPages({ ...prepared, illustrations: [{ ...art, imageId: 'saved.png', source: 'Previous text' }] }), [2]);
  const file = await exportIllustratedReader(prepared, signal);
  assert.match(await file.blob.text(), /data-en="a barber"/);
  assert.equal(fetch.mock.callCount(), 0);
});
