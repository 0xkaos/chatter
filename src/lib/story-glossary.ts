import { z } from 'zod';
import seed from './reader-vocabulary.json';
import { visualPages } from './story-art';

// Match the Alephbetical reader's token boundaries, including niqqud and attached prefixes.
export function wordKey(text: string) {
  return text.normalize('NFC').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}\p{M}]+$/gu, '');
}
const normalizedLine = (s: string) => s.trim().replace(/\s+/gu, ' ');
const textPair = z.object({ reading: z.string(), en: z.string() });
export const wordSchema = textPair.extend({ word: z.string().min(1), contextual: z.boolean().optional() });
export type Word = z.infer<typeof wordSchema>;
const index = z.number().int().nonnegative();
const useSchema = textPair.extend({ at: index });
type Use = z.infer<typeof useSchema>;
const lineSchema = z.object({
  page: index, line: index, he: z.string(), en: z.string(), checked: z.array(index), uses: z.array(useSchema),
  locked: z.array(index).optional(),
});
export const glossarySchema = z.object({ words: z.array(wordSchema), lines: z.array(lineSchema), finalReviewed: z.boolean().optional() });
export type Glossary = z.infer<typeof glossarySchema>;
export type GlossLine = Glossary['lines'][number];
export type Bilingual = { title: string; hebrewTitle: string; english: string; hebrew: string; glossary?: Glossary };
export const ready = (entry: Pick<Word, 'reading' | 'en'> | undefined) => Boolean(entry?.reading.trim() && entry.en.trim());
export function completeLookups(glossary: Glossary) {
  return glossary.words.every(ready) && glossary.lines.every(line => line.uses.every(ready));
}
const seedMap = new Map<string, Word>(seed.map(([word, reading, en]) => {
  const key = wordKey(word);
  return [key, { word: key, reading, en }];
}));
export function lineKeys(line: GlossLine) { return line.he.split(' ').map(wordKey); }

export function storyGlossary(story: Bilingual, vocabulary: Word[] = []): Glossary {
  const lookup = new Map(seedMap);
  for (const word of vocabulary) lookup.set(wordKey(word.word), word);
  for (const word of story.glossary?.words || []) {
    const key = wordKey(word.word);
    if (word.en || word.reading || !lookup.has(key)) lookup.set(key, word);
  }
  const hebrew = visualPages(story.hebrewTitle, story.hebrew);
  const english = visualPages(story.title, story.english);
  const saved = new Map(story.glossary?.lines.map(l => [l.page + '/' + l.line, l]));
  const lines: GlossLine[] = [];
  const words = new Map<string, Word>();
  hebrew.forEach((page, p) => {
    const translations = p === 0 ? [english[0]] : english[p]?.split('\n');
    (p === 0 ? [page] : page.split('\n')).forEach((raw, s) => {
      const he = normalizedLine(raw), en = normalizedLine(translations?.[s] || '');
      const old = saved.get((p + 1) + '/' + (s + 1));
      const line = old?.he === he && old.en === en ? old : { page: p + 1, line: s + 1, he, en, checked: [], uses: [] };
      lines.push(line);
      for (const key of lineKeys(line)) if (key && !words.has(key)) {
        words.set(key, lookup.get(key) || { word: key, reading: '', en: '' });
      }
    });
  });
  const old = story.glossary;
  const finalReviewed = old?.finalReviewed && lines.length === old.lines.length && lines.every((line, i) => line === old.lines[i]);
  return { words: [...words.values()], lines, ...(finalReviewed && { finalReviewed: true }) };
}

export function changeWord(glossary: Glossary, word: string, patch: Partial<Pick<Word, 'reading' | 'en' | 'contextual'>>): Glossary {
  return {
    words: glossary.words.map(w => w.word === word ? { ...w, ...patch } : w),
    lines: glossary.lines.map(line => {
      const keys = lineKeys(line);
      return { ...line, checked: line.checked.filter(at => keys[at] !== word) };
    }),
  };
}

export function changeUse(glossary: Glossary, lineIndex: number, at: number, value?: Pick<Use, 'reading' | 'en'>): Glossary {
  const line = glossary.lines[lineIndex], key = lineKeys(line)[at];
  const uses = line.uses.filter(u => u.at !== at);
  if (value) uses.push({ at, ...value });
  return {
    words: value ? glossary.words.map(w => w.word === key ? { ...w, contextual: true } : w) : glossary.words,
    lines: glossary.lines.map((l, n) => n === lineIndex ? { ...l, uses, checked: [...new Set([...l.checked, at])],
      locked: [...new Set([...(l.locked || []), at])] } : l),
  };
}

// Only short, literally supported glosses get this shortcut. Ambiguity, vowel differences,
// attached prefixes and unpointed spellings should not be guessed from a shared root.
function literalMatch(word: Word, english: string, occurrences: number) {
  if (word.contextual) return false;
  const name = / \((?:a name|[^()]*[’']s name)\)$/i;
  if (!/[\u05b0-\u05bc\u05c1\u05c2]/u.test(word.word) && !name.test(word.en)) return false;
  const gloss = word.en.trim().replace(name, '').toLowerCase();
  if (!/^[a-z]+(?: [a-z]+){0,3}$/.test(gloss)) return false;
  const matches = english.toLowerCase().replace(/[^a-z]+/g, ' ').match(new RegExp('\\b' + gloss + '\\b', 'g'));
  return (matches?.length || 0) >= occurrences;
}

const formSchema = z.object({ word: z.string().min(1), reading: z.string(), en: z.string() });
export const batchSchema = z.object({
  forms: z.array(formSchema).min(1),
  lines: z.array(z.object({ he: z.string().min(1), en: z.string().min(1), page: index.optional(),
    targets: z.array(z.tuple([index, index])), fixed: z.array(z.tuple([index, z.string(), z.string()])).optional() })).min(1),
});
export type Batch = z.infer<typeof batchSchema>;
export type GlossMode = 'final' | 'targeted';

export function nextGlossBatch(glossary: Glossary) {
  const forms: Word[] = [], positions: number[][] = [];
  const lines: Batch['lines'] = [];
  const byWord = new Map(glossary.words.map(w => [w.word, w]));
  const formIds = new Map<string, number>();
  const grouped = new Map<string, number>();
  for (const [i, line] of glossary.lines.entries()) {
    const pending: [number, Word][] = [];
    const keys = lineKeys(line);
    const counts = new Map<string, number>();
    for (const key of keys) counts.set(key, (counts.get(key) || 0) + 1);
    for (const [at, key] of keys.entries()) {
      const word = byWord.get(key);
      const use = line.uses.find(use => use.at === at);
      if (!word || (ready(word) && ready(use))) continue;
      if (!use && ready(word) && line.locked?.includes(at)) continue;
      if (!use && ready(word) && (line.checked.includes(at) || literalMatch(word, line.en, counts.get(key)!))) continue;
      pending.push([at, word]);
    }
    if (!pending.length) continue;
    const signature = JSON.stringify([line.he, line.en, pending.map(([at]) => at)]);
    const group = grouped.get(signature);
    if (group !== undefined) { positions[group].push(i); continue; }
    if (lines.length === 12) continue;
    const targets = pending.map(([at, word]): [number, number] => {
      let id = formIds.get(word.word);
      if (id === undefined) { id = forms.length; formIds.set(word.word, id); forms.push(word); }
      return [at, id];
    });
    grouped.set(signature, lines.length);
    lines.push({ he: line.he, en: line.en, targets }); positions.push([i]);
  }
  return { batch: { forms: forms.map(({ word, reading, en }) => ({ word, reading, en })), lines }, positions };
}

// Keep every sentence in story order, even when it contains only editor-approved readings.
export function finalGlossBatch(glossary: Glossary) {
  const forms = glossary.words.map(({ word, reading, en }) => ({ word, reading, en }));
  const ids = new Map(forms.map((word, id) => [word.word, id]));
  const lines: Batch['lines'] = glossary.lines.map(line => {
    const targets: [number, number][] = [], fixed: [number, string, string][] = [];
    lineKeys(line).forEach((key, at) => {
      const id = ids.get(key);
      if (id === undefined) return;
      const entry = line.uses.find(u => u.at === at) || forms[id];
      if (line.locked?.includes(at) && ready(entry)) {
        fixed.push([at, entry.reading, entry.en]);
        if (ready(forms[id])) return;
      }
      targets.push([at, id]);
    });
    return { page: line.page, he: line.he, en: line.en, targets, ...(fixed.length > 0 && { fixed }) };
  });
  return { batch: { forms, lines }, positions: lines.map((_, i) => [i]) };
}

const required = z.string().trim().min(1);
const answerSchema = z.object({
  defaults: z.array(z.tuple([index, required, required])),
  exceptions: z.array(z.tuple([index, index, required, required])),
});
export type GlossAnswer = z.infer<typeof answerSchema>;

export function validateGlossAnswer(batch: Batch, value: unknown): { answer: GlossAnswer } | { error: string } {
  const result = answerSchema.safeParse(value);
  if (!result.success) return { error: 'Use the required tuple format and supply both a nonempty transliteration and a nonempty English meaning.' };
  const missing = new Set(batch.forms.flatMap((word, id) => ready(word) ? [] : [id]));
  for (const [id] of result.data.defaults) if (!missing.delete(id)) return { error: `Default ${id} is repeated or was not requested. Use each missingFormId exactly once.` };
  if (missing.size) return { error: `Supply the missing defaults for form IDs ${[...missing].join(', ')}.` };
  const targets = new Set(batch.lines.flatMap((l, n) => l.targets.map(([at]) => n + '/' + at)));
  for (const [n, at] of result.data.exceptions) if (!targets.delete(n + '/' + at)) {
    return { error: `Exception [${n},${at}] is repeated or does not match a target token on that line.` };
  }
  return { answer: result.data };
}

export function readGlossAnswer(batch: Batch, value: unknown): GlossAnswer | null {
  const result = validateGlossAnswer(batch, value);
  return 'answer' in result ? result.answer : null;
}

export function applyGlossAnswer(glossary: Glossary, { batch, positions }: ReturnType<typeof nextGlossBatch>, answer: GlossAnswer, mode: GlossMode = 'targeted'): Glossary {
  const resolved = new Map(glossary.words.map(w => [w.word, w]));
  for (const [id, reading, en] of answer.defaults) {
    const word = batch.forms[id], old = resolved.get(word.word)!;
    resolved.set(word.word, { ...old, reading: old.reading.trim() || reading, en: old.en.trim() || en });
  }
  const exceptions = new Map(answer.exceptions.map(([n, at, reading, en]) => [n + '/' + at, { reading, en }]));
  const lines = [...glossary.lines];
  for (const [n, group] of positions.entries()) for (const pos of group) {
    const line = lines[pos];
    const checked = new Set(line.checked), uses = new Map(line.uses.map(u => [u.at, u]));
    for (const [at, id] of batch.lines[n].targets) {
      checked.add(at);
      const form = resolved.get(batch.forms[id].word)!;
      // A whole-story pass can supersede an earlier automatic guess. Keep editorial choices.
      if (mode === 'final' && !line.locked?.includes(at)) uses.delete(at);
      const suggestion = exceptions.get(n + '/' + at), edited = uses.get(at);
      if (!suggestion && !edited) continue;
      const value = suggestion || form;
      uses.set(at, { at, reading: edited?.reading.trim() || value.reading, en: edited?.en.trim() || value.en });
      if (suggestion) resolved.set(form.word, { ...form, contextual: true });
    }
    lines[pos] = { ...line, uses: [...uses.values()], checked: [...checked] };
  }
  return { lines, words: [...resolved.values()], ...(mode === 'final' && { finalReviewed: true }) };
}

// A story owns its frozen defaults. Resaving an older story must not undo a newer library correction.
export function rememberVocabulary(library: Word[], current: Glossary, archived?: Glossary) {
  const stored = new Map(library.map(w => [w.word, w]));
  const previous = new Map(archived?.words.map(w => [w.word, w]));
  for (const w of current.words) {
    if (!ready(w)) continue;
    const old = previous.get(w.word);
    if (old && old.en === w.en && old.reading === w.reading && old.contextual === w.contextual) continue;
    stored.set(w.word, { ...w, reading: w.reading.trim(), en: w.en.trim() });
  }
  return [...stored.values()];
}

export function importReaderWords(value: unknown, library: Word[]) {
  const entries = z.array(wordSchema).safeParse(value);
  if (!entries.success || entries.data.some(w => !wordKey(w.word) || !ready(w))) {
    throw new Error('Choose the vocabulary JSON from the reader. Each entry needs a word, transliteration and English meaning.');
  }
  const merged = new Map(library.map(w => [w.word, w]));
  for (const entry of entries.data) {
    const key = wordKey(entry.word);
    const existing = merged.get(key) || seedMap.get(key);
    if (!merged.has(key) && (existing?.en !== entry.en.trim() || existing?.reading !== entry.reading.trim())) {
      merged.set(key, { word: key, en: entry.en.trim(), reading: entry.reading.trim() });
    }
  }
  return [...merged.values()];
}
