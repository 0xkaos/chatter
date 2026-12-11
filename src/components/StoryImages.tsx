'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import type { MediaModelInfo } from '@/lib/media';
import type { illustrationRequest } from '@/lib/story-art';
import { button } from './story-controls';

interface GalleryItem { id: string; prompt: string; model: string }
export const imageView = (id: string) => '/api/images/view?key=' + encodeURIComponent(id);
export type RunArt = (work: (signal: AbortSignal) => Promise<void>, references?: boolean) => Promise<void>;

export function useStoryImages(preferredModel?: string) {
  const [models, setModels] = useState<MediaModelInfo[]>([]);
  const [gallery, setGallery] = useState<GalleryItem[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const ac = new AbortController();
    fetch('/api/media/models', { signal: ac.signal }).then(async r => {
      if (!r.ok) throw new Error('Could not load illustration models.');
      const items: MediaModelInfo[] = await r.json();
      setModels(items.filter(m => m.kind === 'image'));
    }).catch(e => { if (!ac.signal.aborted) setError(e.message); }).finally(() => { if (!ac.signal.aborted) setLoading(false); });
    fetch('/api/images/history', { signal: ac.signal }).then(async r => {
      if (!r.ok) throw new Error('Could not load gallery references.');
      const items: GalleryItem[] = await r.json();
      setGallery(current => [...current, ...items.filter(i => !current.some(c => c.id === i.id))]);
    }).catch(e => { if (!ac.signal.aborted) setError(e.message); });
    return () => ac.abort();
  }, []);
  const model = preferredModel ? models.find(m => m.id === preferredModel)
    : models.find(m => m.provider === 'getimg.ai' && m.referenceLimit) || models.find(m => m.referenceLimit) || models[0];

  async function record(response: Response) {
    if (!response.ok) throw new Error((await response.text()) || 'The image request failed.');
    const item: GalleryItem = await response.json();
    if (!item.id) throw new Error('The image was not saved to the gallery.');
    setGallery(current => [item, ...current.filter(i => i.id !== item.id)]);
    return item.id;
  }
  function validate(request: ReturnType<typeof illustrationRequest>) {
    if (!model) throw new Error('Select an illustration model.');
    if (request.referenceIds.length > (model.referenceLimit || 0)) {
      throw new Error(`${model.label || model.id} accepts ${model.referenceLimit || 0} reference images. Select a different model or fewer visual references.`);
    }
    const limit = model.id === 'flux-schnell' ? Infinity : model.provider === 'xAI' ? 1024 : 4000;
    if (request.prompt.length > limit) throw new Error(`The assembled prompt is ${request.prompt.length} characters. Shorten the page prompt or card visual details to fit ${limit} characters.`);
    return model;
  }
  async function render(request: ReturnType<typeof illustrationRequest>, signal: AbortSignal, square = false) {
    const model = validate(request);
    const ratio = square ? '1:1' : '3:2';
    const aspectRatio = model.aspectRatios?.length && !model.aspectRatios.includes(ratio) ? model.aspectRatios[0] : ratio;
    const response = await fetch('/api/media/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ model: model.id, aspectRatio, ...request }) });
    return record(response);
  }
  async function upload(file: File, signal: AbortSignal) {
    if (file.size > 10 * 1024 * 1024) throw new Error('Choose a reference image of 10 MiB or less.');
    return record(await fetch('/api/images/reference?name=' + encodeURIComponent(file.name), { method: 'POST', body: file, signal }));
  }
  return { models, model, gallery, upload, validate, render, error, loading };
}
export type StoryImages = ReturnType<typeof useStoryImages>;

export function ImagePicker({ label, value, onChange, images, run, pageArt = false }: {
  label: string; value?: string; onChange: (id: string) => void; images: StoryImages; run: RunArt; pageArt?: boolean;
}) {
  const [showGallery, setShowGallery] = useState(false);
  return <div className="space-y-2">
    <p className="text-sm font-medium">{label}</p>
    {value && !pageArt && <Image unoptimized width={96} height={96} src={imageView(value)} alt={label} className="h-24 w-24 rounded-md border object-contain dark:border-gray-600" />}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} aria-expanded={showGallery} aria-label={'Choose ' + label.toLowerCase() + ' from gallery'}
        onClick={() => setShowGallery(!showGallery)}>Choose from gallery</button>
      <label className={button + ' relative cursor-pointer overflow-hidden focus-within:ring-2 focus-within:ring-teal-600'}>Upload image
        <input type="file" aria-label={'Upload ' + label.toLowerCase()} accept="image/png,image/jpeg,image/webp" className="absolute inset-0 w-full cursor-pointer opacity-0"
          onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void run(async signal => onChange(await images.upload(file, signal)), !pageArt); }} />
      </label>
      {value && <button type="button" className={button} onClick={() => onChange('')}>Clear selection</button>}
    </div>
    {showGallery && <div className="grid max-h-64 grid-cols-3 gap-2 overflow-auto rounded-lg border p-2 dark:border-gray-600">
      {images.gallery.length ? images.gallery.map(i => <button type="button" key={i.id} aria-pressed={i.id === value} title={i.prompt}
        className={'rounded border p-1 text-left ' + (i.id === value ? 'border-teal-500' : 'border-transparent')}
        onClick={() => { onChange(i.id); setShowGallery(false); }}>
        <Image unoptimized width={120} height={120} src={imageView(i.id)} alt="" className="aspect-square w-full rounded object-cover" />
        <span className="block truncate text-xs">{i.prompt}</span>
      </button>) : <p className="col-span-3 text-sm">Your gallery has no images yet.</p>}
    </div>}
  </div>;
}
