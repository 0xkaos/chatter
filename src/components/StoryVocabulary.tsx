'use client';

import { Fragment, useState } from 'react';
import { changeUse, changeWord, lineKeys, nextGlossBatch, ready, type Glossary, type GlossMode } from '@/lib/story-glossary';
import { button, input, panel, primary } from './story-controls';

export function StoryVocabulary({ glossary, update, fill, disabled, canGenerate, running, status, stop }: {
  glossary: Glossary; update: (value: Glossary) => void; fill: (mode: GlossMode) => void;
  disabled: boolean; canGenerate: boolean; running: boolean; status: string; stop: () => void;
}) {
  const [selected, setSelected] = useState('');
  const [open, setOpen] = useState(false);
  const { words, lines } = glossary;
  if (!words.length) return null;
  const missing = words.filter(w => !ready(w));
  const exceptions = new Set<string>();
  let unfinished = 0;
  for (const line of lines) {
    const keys = lineKeys(line);
    for (const use of line.uses) {
      exceptions.add(keys[use.at]);
      if (!ready(use)) unfinished++;
    }
  }
  const highlighted = words.filter(w => exceptions.has(w.word));
  const word = words.find(w => w.word === selected) || missing[0] || highlighted[0] || words[0];
  const option = (w: typeof word) => <option key={w.word} value={w.word}>{w.word} · {w.en || 'Needs meaning'}{!w.reading && ' · Needs transliteration'}</option>;
  const uses = lines.flatMap((line, n) => lineKeys(line).flatMap((key, at) => key === word.word ? [{ line, n, at }] : []));
  return <details className={panel} open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">Word lookups · {words.length - missing.length}/{words.length} defined{glossary.finalReviewed && ' · whole story checked'}</summary>
    {open && <>
      <fieldset disabled={disabled} className="mt-4 space-y-4">
        <p className="text-sm">Review the finished bilingual story in one pass, or fill only missing and uncertain uses while drafting. Save the story to reuse its vocabulary.</p>
        {unfinished > 0 && <p className="text-sm text-amber-700 dark:text-amber-300">Unfinished sentence-specific readings · {unfinished}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={primary} disabled={!canGenerate}
            onClick={() => fill('final')}>Review finished story</button>
          <button type="button" className={button} disabled={!canGenerate || !nextGlossBatch(glossary).positions.length}
            onClick={() => fill('targeted')}>Fill word lookups</button>
        </div>
        <label className="block text-sm font-medium">Hebrew word
          <select className={input} value={word.word} dir="auto" onChange={e => setSelected(e.target.value)}>
            {highlighted.length > 0 && <optgroup label="Sentence-specific readings">{highlighted.map(option)}</optgroup>}
            <optgroup label="Default readings">{words.filter(w => !exceptions.has(w.word)).map(option)}</optgroup>
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">Default transliteration<input className={input} value={word.reading}
            onChange={e => { setSelected(word.word); update(changeWord(glossary, word.word, { reading: e.target.value })); }} /></label>
          <label className="text-sm font-medium">Default English meaning<input className={input} value={word.en}
            onChange={e => { setSelected(word.word); update(changeWord(glossary, word.word, { en: e.target.value })); }} /></label>
        </div>
        <label className="block text-sm"><input type="checkbox" checked={Boolean(word.contextual)} onChange={e => update(changeWord(glossary, word.word, { contextual: e.target.checked }))} /> Check this word in each new context</label>
        {uses.map(({ line, n, at }) => {
          const use = line.uses.find(u => u.at === at);
          return <div key={n + '/' + at} className="space-y-2 border-t pt-3 text-sm dark:border-gray-600">
            <p className="text-xs">Page {line.page} · line {line.line} · word {at + 1}</p>
            <p lang="he" dir="rtl" className="text-lg">{line.he.split(' ').map((text, i) => <Fragment key={i}>{i > 0 && ' '}{i === at ? <strong className="underline">{text}</strong> : text}</Fragment>)}</p>
            <p>{line.en}</p>
            {use && <div className="grid gap-3 sm:grid-cols-2">
              <label>Transliteration for this use<input className={input} value={use.reading} onChange={e => update(changeUse(glossary, n, at, { ...use, reading: e.target.value }))} /></label>
              <label>English meaning for this use<input className={input} value={use.en} onChange={e => update(changeUse(glossary, n, at, { ...use, en: e.target.value }))} /></label>
            </div>}
            <button type="button" className={button} onClick={() => update(changeUse(glossary, n, at, use ? undefined : { reading: word.reading, en: word.en }))}>
              {use ? 'Use the default here' : 'Edit this occurrence'}
            </button>
          </div>;
        })}
      </fieldset>
      {status && <p className="mt-3 text-sm" role="status">{status}</p>}
      {running && <button type="button" className={button} onClick={stop}>Stop word lookups</button>}
    </>}
  </details>;
}
