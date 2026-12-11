'use client';

import { useState } from 'react';
import { illustrationRequest, importCards, watercolorStyle, type StoryCard } from '@/lib/story-art';
import type { StoryReferences } from '@/lib/stories';
import { ImagePicker, type RunArt, type StoryImages } from './StoryImages';
import { button, input } from './story-controls';

export function StoryCards({ references, change, images, run }: {
  references: StoryReferences; change: (patch: Partial<StoryReferences>) => void; images: StoryImages; run: RunArt;
}) {
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState('');
  const cards = references.cards || [];
  function update(id: string, patch: Partial<StoryCard>) {
    change({ cards: cards.map(c => c.id === id ? { ...c, ...patch } : c) });
  }
  return <div className="space-y-4 sm:col-span-2">
    {(['character', 'scene'] as const).map(kind => {
      const field = kind === 'character' ? 'characters' : 'scenes';
      const label = kind === 'character' ? 'Character' : 'Scene';
      return <section key={kind} className="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-gray-600">
        <label className="block text-sm font-medium">{label} cards
          <textarea className={input} rows={3} dir="auto" value={references[field]}
            placeholder={'# ' + (kind === 'character' ? 'Tamar\nTamar repairs clocks.' : 'Courtyard\nA fig tree beside the blue gate.')}
            onChange={e => change({ [field]: e.target.value })} />
        </label>
        <p className="text-xs text-gray-600 dark:text-gray-300">Freeform notes go to the writer as typed. To import cards, start each with a # heading. End with an optional <code>Visual:</code> line for the illustrator. Matching names update existing cards.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => {
            const id = crypto.randomUUID();
            change({ cards: [...cards, { id, name: '', kind, notes: '', visual: '' }] });
            setExpanded(id);
          }}>Add {kind}</button>
          <button type="button" className={button} disabled={!references[field].trim()} onClick={() => {
            try { change({ cards: importCards(references[field], kind, cards), [field]: '' }); setError(''); }
            catch (e) { setError((e as Error).message); }
          }}>Import {kind} headings</button>
        </div>
        {cards.filter(c => c.kind === kind).map(card => <details key={card.id} open={expanded === card.id} className="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
          <summary className="cursor-pointer font-medium" onClick={e => { e.preventDefault(); setExpanded(expanded === card.id ? '' : card.id); }}>{card.name || 'Untitled ' + kind}</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm">{label} name<input className={input} value={card.name} dir="auto" onChange={e => update(card.id, { name: e.target.value })} /></label>
            <label className="text-sm">Visual details<textarea className={input} rows={2} value={card.visual} dir="auto" onChange={e => update(card.id, { visual: e.target.value })} /></label>
            <label className="text-sm">Writing notes<textarea className={input} rows={3} value={card.notes} dir="auto" onChange={e => update(card.id, { notes: e.target.value })} /></label>
            <ImagePicker label={label + ' reference image'} value={card.imageId} onChange={imageId => update(card.id, { imageId })} images={images} run={run} />
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <button type="button" className={button} disabled={!images.model || !card.name.trim()} onClick={() => run(async signal => {
                const request = illustrationRequest(kind === 'character' ? 'Paint a clear full-body character study on a plain background.' : 'Paint a setting study showing its permanent landmarks.', [card.id], references);
                update(card.id, { imageId: await images.render(request, signal, true) });
              }, true)}>Generate {kind} reference</button>
              <button type="button" className={button} onClick={() => { if (!card.name || window.confirm('Remove this card from your references?')) change({ cards: cards.filter(c => c.id !== card.id) }); }}>Remove card</button>
            </div>
          </div>
        </details>)}
      </section>;
    })}
    {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
    <div className="grid gap-3 rounded-lg border border-gray-200 p-3 dark:border-gray-600 sm:grid-cols-2">
      <label className="text-sm font-medium">Illustration style<textarea className={input} rows={4} value={references.style ?? watercolorStyle}
        onChange={e => change({ style: e.target.value })} /></label>
      <ImagePicker label="Style reference image" value={references.styleImageId} onChange={styleImageId => change({ styleImageId })} images={images} run={run} />
      <div><button type="button" className={button} disabled={!images.model} onClick={() => run(async signal => {
        const request = illustrationRequest('A style study: a blue cup, two oranges and a small leafy branch on a wooden table.', [], references);
        change({ styleImageId: await images.render(request, signal, true) });
      }, true)}>Generate style sample</button></div>
    </div>
  </div>;
}
