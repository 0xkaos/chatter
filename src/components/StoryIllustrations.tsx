'use client';

import { useState } from 'react';
import Image from 'next/image';
import { illustrationRequest, visualPages, type Illustration } from '@/lib/story-art';
import { readerExport, type Story, type StoryReferences } from '@/lib/stories';
import { exportIllustratedReader } from '@/lib/illustrated-reader';
import { button, input, panel } from './story-controls';
import { ImagePicker, imageView, type RunArt, type StoryImages } from './StoryImages';

export function StoryIllustrations({ story, references, images, busy, planning, model, run, update, plan, stop }: {
  story: Story; references: StoryReferences; images: StoryImages; busy: boolean; planning: boolean; model: string; run: RunArt;
  update: (page: Illustration) => void; plan: () => void; stop: () => void;
}) {
  const sources = visualPages(story.title, story.english);
  const [progress, setProgress] = useState('');
  if (!sources.length) return null;
  const cards = references.cards || [];
  const pages = sources.map((source, i) => story.illustrations?.find(p => p.page === i + 1) ||
    { source, page: i + 1, prompt: '', cardIds: [] } as Illustration);
  const current = pages.filter(p => p.source === sources[p.page - 1]);
  const missing = current.filter(p => !p.imageId && p.prompt.trim());
  const finished = current.filter(p => p.imageId).length;

  function renderPages(selected: Illustration[]) {
    void run(async signal => {
      try {
        const requests = selected.map(page => {
          try {
            const request = illustrationRequest(page.prompt, page.cardIds, references);
            images.validate(request);
            return { page, request };
          } catch (error) { throw new Error(`Page ${page.page} — ${(error as Error).message}`); }
        });
        for (const { page, request } of requests) {
          signal.throwIfAborted();
          setProgress(`Illustrating page ${page.page} of ${pages.length}…`);
          let imageId;
          try { imageId = await images.render(request, signal); }
          catch (error) { throw new Error(`Page ${page.page} — ${(error as Error).message}`); }
          update({ ...page, imageId, renderedPrompt: request.prompt, renderedRefs: request.referenceIds });
        }
      } finally { setProgress(''); }
    });
  }
  return <section className={panel}>
    <h2 className="font-semibold">Page illustrations</h2>
    <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{finished} of {pages.length} pages illustrated, including the cover. Save the story to keep its page art in the library.</p>
    <fieldset disabled={busy} className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={!model} onClick={plan}>{planning ? 'Planning page prompts…' : 'Plan page prompts'}</button>
        <button type="button" className={button} disabled={!images.model || !missing.length} onClick={() => renderPages(missing)}>Illustrate missing pages ({missing.length})</button>
        <button type="button" className={button} disabled={!readerExport(story).text} onClick={() => run(async signal => {
          const file = await exportIllustratedReader(story, signal);
          const url = URL.createObjectURL(file.blob), a = document.createElement('a');
          a.href = url; a.download = file.filename; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        })}>{finished ? 'Download illustrated reader' : 'Download reader HTML'}</button>
      </div>
      {pages.map((page, i) => {
        const stale = page.source !== sources[i];
        const invalidCards = page.cardIds.filter(id => !cards.some(c => c.id === id));
        const request = invalidCards.length ? null : illustrationRequest(page.prompt, page.cardIds, references);
        const changed = page.imageId && page.renderedPrompt !== undefined && request && (page.renderedPrompt !== request.prompt || JSON.stringify(page.renderedRefs) !== JSON.stringify(request.referenceIds));
        return <details key={page.page} className="rounded-lg border border-gray-200 p-3 dark:border-gray-600">
          <summary className="cursor-pointer text-sm font-semibold">{i === 0 ? 'Cover' : 'Page ' + page.page} · {sources[i].slice(0, 65)}</summary>
          <div className="mt-3 space-y-3">
            {page.imageId && <div><Image unoptimized width={720} height={480} className="h-auto max-h-72 w-auto max-w-full rounded-lg object-contain" src={imageView(page.imageId)} alt={'Illustration for page ' + page.page} />
              <a className="text-sm underline" href={imageView(page.imageId)} download={'page-' + page.page + '.' + page.imageId.split('.').pop()}>Download page image</a></div>}
            <p className="whitespace-pre-line text-sm">{sources[i]}</p>
            {stale && <p className="text-sm text-amber-700 dark:text-amber-300">The page text changed. <button type="button" className="underline" onClick={() => update({ ...page, source: sources[i] })}>
              {page.imageId ? 'Keep this artwork with the revised text' : 'Use revised page text'}</button></p>}
            {changed && <p className="text-sm text-amber-700 dark:text-amber-300">The prompt or references have changed since this image was made.</p>}
            <label className="block text-sm font-medium">Page {page.page} image prompt<textarea className={input} rows={3} value={page.prompt} onChange={e => update({ ...page, prompt: e.target.value })} /></label>
            {cards.length > 0 && <fieldset><legend className="text-sm font-medium">Cards on this page</legend>
              <div className="mt-1 flex flex-wrap gap-3">{cards.map(c => <label className="text-sm" key={c.id}><input type="checkbox" checked={page.cardIds.includes(c.id)}
                onChange={e => update({ ...page, cardIds: e.target.checked ? [...page.cardIds, c.id] : page.cardIds.filter(id => id !== c.id) })} /> {c.name}</label>)}</div>
            </fieldset>}
            {invalidCards.length > 0 && <button type="button" className={button} onClick={() => update({ ...page, cardIds: page.cardIds.filter(id => !invalidCards.includes(id)) })}>Remove missing cards</button>}
            {request && page.prompt && <details><summary className="cursor-pointer text-xs">Full request · {request.referenceIds.length} reference images</summary><p className="mt-1 whitespace-pre-line text-xs">{request.prompt}</p></details>}
            <button type="button" className={button} disabled={!images.model || !request || stale || !page.prompt.trim()} onClick={() => renderPages([page])}>{page.imageId ? 'Regenerate' : 'Illustrate'} page {page.page}</button>
            <ImagePicker label={'Page ' + page.page + ' artwork'} pageArt value={page.imageId} images={images} run={run}
              onChange={id => update({ ...page, source: sources[i], imageId: id || undefined, renderedPrompt: undefined, renderedRefs: undefined })} />
          </div>
        </details>;
      })}
    </fieldset>
    {progress && <div className="mt-2 flex items-center gap-3"><span role="status">{progress}</span><button type="button" className={button} onClick={stop}>Stop illustration run</button></div>}
  </section>;
}
