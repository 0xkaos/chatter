'use client';

import { useState, type ReactNode } from 'react';
import { groupCards, illustrationRequest, importCards, replaceCard, styleSampleRequest, watercolorStyle, type StoryCard } from '@/lib/story-art';
import type { StoryReferences } from '@/lib/stories';
import { ImagePicker, type RunArt, type StoryImages } from './StoryImages';
import { button, input } from './story-controls';

const labels = { character: 'Character', scene: 'Scene', prop: 'Prop' };
const studyPrompts = {
  character: 'Paint a clear full-body character study on a plain background.',
  scene: 'Paint a setting study showing its permanent landmarks.',
  prop: 'Paint this single object on a plain background, showing its shape, colors and distinctive details.',
};

export function StoryCards({ references, change, images, run }: {
  references: StoryReferences; change: (patch: Partial<StoryReferences>) => void; images: StoryImages; run: RunArt;
}) {
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState('');
  const cards = references.cards || [];
  const { characters, scenes, unassignedProps } = groupCards(cards);
  const expandedScene = cards.find(card => card.id === expanded)?.sceneId;
  const styleSample = styleSampleRequest(references);

  function add(kind: StoryCard['kind'], sceneId?: string) {
    const id = crypto.randomUUID();
    change({ cards: [...cards, { id, kind, name: '', notes: '', visual: '', sceneId }] });
    setExpanded(id);
  }

  function cardEditor(card: StoryCard, children?: ReactNode) {
    const { id, kind } = card;
    const label = labels[kind];
    const open = expanded === id || expandedScene === id;
    function update(patch: Partial<StoryCard>) {
      change({ cards: replaceCard(cards, id, { ...card, ...patch }) });
    }
    return <details key={id} open={open} className="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
      <summary className="cursor-pointer font-medium" onClick={e => {
        e.preventDefault(); setExpanded(open ? card.sceneId || '' : id);
      }}>{card.name || 'Untitled ' + kind}</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm">{label} name<input className={input} value={card.name} dir="auto" onChange={e => update({ name: e.target.value })} /></label>
        {kind === 'prop' && <label className="text-sm">Home scene
          <select className={input} value={card.sceneId || ''} onChange={e => update({ sceneId: e.target.value || undefined })}>
            <option value="">Unassigned</option>
            {scenes.map(({ scene }) => <option key={scene.id} value={scene.id}>{scene.name || 'Untitled scene'}</option>)}
          </select>
        </label>}
        <label className="text-sm">Visual details<textarea className={input} rows={2} value={card.visual} dir="auto" onChange={e => update({ visual: e.target.value })} /></label>
        <label className="text-sm">{kind === 'prop' ? 'Prop notes' : 'Writing notes'}<textarea className={input} rows={3} value={card.notes} dir="auto" onChange={e => update({ notes: e.target.value })} /></label>
        <ImagePicker label={label + ' reference image'} value={card.imageId} onChange={imageId => update({ imageId })} images={images} run={run} />
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button type="button" className={button} disabled={!images.model || !card.name.trim()} onClick={() => run(async signal => {
            const request = illustrationRequest(studyPrompts[kind], [id], references);
            update({ imageId: await images.render(request, signal, true) });
          }, true)}>Generate {kind} reference</button>
          {kind !== 'character' && <button type="button" className={button} onClick={() => {
            update({ kind: kind === 'scene' ? 'prop' : 'scene', sceneId: undefined });
            setExpanded(id);
          }}>{kind === 'scene' ? 'Use as prop' : 'Use as scene'}</button>}
          <button type="button" className={button} onClick={() => {
            if (card.name && !window.confirm('Remove this card from your references?')) return;
            change({ cards: replaceCard(cards, id) }); setExpanded(card.sceneId || '');
          }}>Remove card</button>
        </div>
      </div>
      {children}
    </details>;
  }

  function propEditors(props: StoryCard[], sceneId?: string) {
    return <fieldset className="mt-3 space-y-2 border-l-2 border-gray-200 pl-3 dark:border-gray-600">
      <legend className="text-sm font-medium">{sceneId ? 'Props' : 'Unassigned props'}</legend>
      {props.map(prop => cardEditor(prop))}
      <button type="button" className={button} onClick={() => add('prop', sceneId)}>Add prop</button>
    </fieldset>;
  }

  return <div className="space-y-4 sm:col-span-2">
    {(['character', 'scene'] as const).map(kind => {
      const field = kind === 'character' ? 'characters' : 'scenes';
      const label = labels[kind];
      return <section key={kind} className="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-gray-600">
        <label className="block text-sm font-medium">{label} cards
          <textarea className={input} rows={3} dir="auto" value={references[field]}
            placeholder={'# ' + (kind === 'character' ? 'Tamar\nTamar repairs clocks.' : 'Courtyard\nA fig tree beside the blue gate.')}
            onChange={e => change({ [field]: e.target.value })} />
        </label>
        <p className="text-xs text-gray-600 dark:text-gray-300">{kind === 'scene' ? 'To use these notes in a draft, check General scene notes under Story brief.' : 'Freeform notes guide the writer.'} To import cards, start each with a # heading. End with an optional <code>Visual:</code> line for the illustrator. Matching names update existing cards.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => add(kind)}>Add {kind}</button>
          <button type="button" className={button} disabled={!references[field].trim()} onClick={() => {
            try { change({ cards: importCards(references[field], kind, cards), [field]: '' }); setError(''); }
            catch (e) { setError((e as Error).message); }
          }}>Import {kind} headings</button>
        </div>
        {kind === 'character' ? characters.map(card => cardEditor(card)) : <>
          {scenes.map(({ scene, props }) => cardEditor(scene, propEditors(props, scene.id)))}
          {propEditors(unassignedProps)}
        </>}
      </section>;
    })}
    {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
    <div className="grid gap-3 rounded-lg border border-gray-200 p-3 dark:border-gray-600 sm:grid-cols-2">
      <label className="text-sm font-medium">Illustration style<textarea className={input} rows={4} value={references.style ?? watercolorStyle}
        onChange={e => change({ style: e.target.value })} /></label>
      <ImagePicker label="Style reference image" value={references.styleImageId} onChange={styleImageId => change({ styleImageId })} images={images} run={run} />
      <div className="sm:col-span-2">
        <label htmlFor="style-sample-prompt" className="block text-sm font-medium">Style sample prompt</label>
        <textarea id="style-sample-prompt" className={input} rows={5} dir="auto" aria-describedby="style-sample-help"
          value={references.styleSamplePrompt ?? styleSample.prompt} onChange={e => change({ styleSamplePrompt: e.target.value })} />
        <p id="style-sample-help" className="mt-1 text-xs text-gray-600 dark:text-gray-300">
          This is the full prompt for the sample.{references.styleImageId && ' The selected style image is attached.'}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={button} disabled={!images.model || !styleSample.prompt} onClick={() => run(async signal => {
            change({ styleImageId: await images.render(styleSample, signal, true) });
          }, true)}>Generate style sample</button>
          {references.styleSamplePrompt !== undefined && <button type="button" className={button}
            onClick={() => change({ styleSamplePrompt: undefined })}>Restore suggested prompt</button>}
        </div>
      </div>
    </div>
  </div>;
}
