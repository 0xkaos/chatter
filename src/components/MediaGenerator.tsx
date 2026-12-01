'use client';

import { useEffect, useRef, useState } from 'react';
import { Copy, Download, ExternalLink, Film, Image as ImageIcon, Send, Square, Trash2 } from 'lucide-react';

import { FLUX_MODEL, type MediaKind, type MediaProvider, type MediaModelInfo } from '@/lib/media';
import { PromptSnippets } from './PromptSnippets';

interface MediaResult {
  id: string;
  kind: MediaKind;
  model: string;
  prompt: string;
  provider: MediaProvider;
  url: string;
}

interface VideoStatus {
  status: 'pending' | 'completed' | 'failed';
  progress?: number;
  url?: string;
  error?: string;
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const handleAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Generation canceled', 'AbortError'));
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', handleAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', handleAbort, { once: true });
  });
}

export function MediaGenerator({ userId }: { userId: string }) {
  const [catalogNotice, setCatalogNotice] = useState('');
  const [models, setModels] = useState<MediaModelInfo[]>([]);
  const [width, setWidth] = useState(1024);
  const [height, setHeight] = useState(1024);
  const [steps, setSteps] = useState(4);
  const [historyError, setHistoryError] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [model, setModel] = useState('');
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [resolution, setResolution] = useState('1k');
  const [quality, setQuality] = useState('medium');
  const [duration, setDuration] = useState(4);
  const [results, setResults] = useState<MediaResult[]>([]);
  const [loadingModels, setLoadingModels] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    fetch('/api/media/models', { signal })
      .then(async response => {
        if (!response.ok) throw new Error(await response.text());
        setCatalogNotice(response.headers.get('X-Media-Notice') || '');
        const items: MediaModelInfo[] = await response.json();
        setModels(items);
        setModel(items[0]?.id || '');
      })
      .catch(err => { if (!signal.aborted) setError(err.message || 'Unable to load models'); })
      .finally(() => { if (!signal.aborted) setLoadingModels(false); });
    fetch('/api/images/history', { signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const images: MediaResult[] = await response.json();
        setResults(current => [...current, ...images.filter(image => !current.some(r => r.id === image.id))]);
      })
      .catch(() => { if (!signal.aborted) setHistoryError('Could not load saved images.'); })
      .finally(() => { if (!signal.aborted) setLoadingHistory(false); });
    return () => { controller.abort(); controllerRef.current?.abort(); };
  }, [userId]);

  const selectedModel = models.find(item => item.id === model);
  const kind = selectedModel?.kind || 'image';
  const flux = model === FLUX_MODEL;
  const aspectRatios = selectedModel?.aspectRatios ?? (kind === 'image'
    ? ['1:1', '16:9', '9:16', '4:3', '3:4']
    : selectedModel?.provider === 'OpenAI' ? ['16:9', '9:16'] : ['16:9', '9:16', '1:1', '4:3', '3:4']);
  const resolutions = selectedModel?.resolutions ?? (kind === 'image' ? ['1k', '2k'] : selectedModel?.provider === 'OpenAI' ? ['720p'] : ['480p', '720p']);
  const qualities = selectedModel?.qualities || [];
  const qualityValue = qualities.includes(quality) ? quality : qualities[0];
  const ratioValue = aspectRatios.includes(aspectRatio) ? aspectRatio : aspectRatios[0];
  const resolutionValue = resolutions.includes(resolution) ? resolution : resolutions[0];

  function insertPrompt(text: string) {
    setPrompt(prev => prev ? prev + ' ' + text : text);
  }

  async function removeResult(result: MediaResult) {
    if (result.kind === 'image') {
      if (!window.confirm('Delete this saved image?')) return;
      try {
        const params = new URLSearchParams({ key: result.id });
        const response = await fetch('/api/images/delete?' + params, { method: 'DELETE' });
        if (!response.ok) throw new Error();
      } catch {
        setError('Could not delete the saved image.');
        return;
      }
    }
    setResults(current => current.filter(item => item.id !== result.id));
  }

  const pollVideo = async (
    provider: MediaProvider,
    requestId: string,
    signal: AbortSignal,
  ) => {
    for (let attempt = 0; attempt < 120; attempt += 1) {
      await wait(attempt === 0 ? 2500 : 5000, signal);
      const response = await fetch(
        `/api/media/status?provider=${encodeURIComponent(provider)}&id=${encodeURIComponent(requestId)}`,
        { signal },
      );
      if (!response.ok) throw new Error(await response.text());

      const status = await response.json() as VideoStatus;
      setProgress(status.progress || Math.min(95, 5 + attempt));
      if (status.status === 'failed') throw new Error(status.error || 'Video generation failed');
      if (status.status === 'completed') {
        if (!status.url) throw new Error('The provider returned no video URL');
        return status.url;
      }
    }
    throw new Error('Video generation timed out after 10 minutes');
  };

  const handleGenerate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!model || !prompt.trim() || generating || !selectedModel) return;

    const submittedPrompt = prompt.trim();
    const controller = new AbortController();
    controllerRef.current = controller;
    setGenerating(true);
    setProgress(0);
    setError('');

    try {
      const response = await fetch('/api/media/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          prompt: submittedPrompt,
          aspectRatio: ratioValue,
          resolution: resolutionValue,
          ...(flux && { width, height, steps }),
          quality: qualityValue,
          duration,
        }),
      });
      if (!response.ok) throw new Error(await response.text());

      const data = await response.json() as
        | (MediaResult & { kind: 'image' })
        | { kind: 'video'; model: string; provider: MediaProvider; requestId: string };
      let result: MediaResult;
      if (data.kind === 'video') {
        if (!data.requestId) throw new Error('The provider returned no video job ID');
        const url = await pollVideo(data.provider, data.requestId, controller.signal);
        result = { kind: 'video', id: data.requestId, model: data.model, provider: data.provider, prompt: submittedPrompt, url };
      } else {
        if (!data.id || !data.url) throw new Error('The server returned no saved image');
        result = data;
      }
      setResults(current => [result, ...current.filter(item => item.id !== result.id)]);
      setProgress(100);
    } catch (generationError) {
      if (!(generationError instanceof DOMException && generationError.name === 'AbortError')) {
        setError(generationError instanceof Error ? generationError.message : 'Media generation failed');
      }
    } finally {
      controllerRef.current = null;
      setGenerating(false);
    }
  };

  const cancelGeneration = () => {
    controllerRef.current?.abort();
    setError('Generation canceled');
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-white dark:bg-gray-900">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5">
        <div className="mx-auto max-w-6xl space-y-4">
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800/60 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <label className="min-w-0 flex-1 text-xs font-medium text-gray-600 dark:text-gray-300">
                Model
                <select
                  aria-label="Media model"
                  value={model}
                  disabled={loadingModels || generating || models.length === 0}
                  onChange={event => {
                    setModel(event.target.value);
                    setAspectRatio('');
                    setResolution('');
                    setDuration(models.find(m => m.id === event.target.value)?.provider === 'OpenAI' ? 4 : 5);
                    setError('');
                  }}
                  className="mt-1 h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-900 dark:text-white sm:text-sm"
                >
                  {!models.length && <option>{loadingModels ? 'Loading models…' : 'No media models available'}</option>}
                  {(['image', 'video'] as const).map(group => {
                    const items = models.filter(item => item.kind === group);
                    return items.length > 0 && <optgroup key={group} label={group === 'image' ? 'Images' : 'Video'}>
                      {items.map(item => <option key={item.id} value={item.id}>{item.label || item.id} ({item.provider})</option>)}
                    </optgroup>;
                  })}
                </select>
              </label>
            </div>

            {flux && <div className="mt-3 grid grid-cols-3 gap-3">
              {[{ label: 'Width', value: width, set: setWidth }, { label: 'Height', value: height, set: setHeight }, { label: 'Steps', value: steps, set: setSteps }].map(({ label, value, set }) => (
                <label key={label} className="text-xs font-medium">{label} · {value}{label !== 'Steps' && ' px'}
                  <input type="range" min={label === 'Steps' ? 1 : 256} max={label === 'Steps' ? 8 : 1024} step={label === 'Steps' ? 1 : 64} value={value} disabled={generating} onChange={e => set(Number(e.target.value))} className="mt-2 w-full" />
                </label>
              ))}
            </div>}
            {selectedModel && !flux && <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {aspectRatios.length > 0 && <label className="text-xs font-medium text-gray-600 dark:text-gray-300">
                Aspect ratio
                <select aria-label="Aspect ratio" value={ratioValue} disabled={generating} onChange={event => setAspectRatio(event.target.value)} className="mt-1 h-10 w-full rounded-md border border-gray-300 bg-white px-2 dark:border-gray-600 dark:bg-gray-900 dark:text-white">
                  {aspectRatios.map(value => <option key={value}>{value}</option>)}
                </select>
              </label>}

              {kind === 'image' && selectedModel?.provider === 'OpenAI' ? qualities.length > 0 && (
                <label className="text-xs font-medium text-gray-600 dark:text-gray-300">
                  Quality
                  <select value={qualityValue} disabled={generating} onChange={event => setQuality(event.target.value)} className="mt-1 h-10 w-full rounded-md border border-gray-300 bg-white px-2 dark:border-gray-600 dark:bg-gray-900 dark:text-white">
                    {qualities.map(value => <option key={value}>{value}</option>)}
                  </select>
                </label>
              ) : resolutions.length > 0 && (
                <label className="text-xs font-medium text-gray-600 dark:text-gray-300">
                  Resolution
                  <select aria-label="Resolution" value={resolutionValue} disabled={generating} onChange={event => setResolution(event.target.value)} className="mt-1 h-10 w-full rounded-md border border-gray-300 bg-white px-2 dark:border-gray-600 dark:bg-gray-900 dark:text-white">
                    {resolutions.map(value => <option key={value}>{value}</option>)}
                  </select>
                </label>
              )}

              {kind === 'video' && (
                <label className="col-span-2 text-xs font-medium text-gray-600 dark:text-gray-300 sm:col-span-1">
                  Duration: {duration}s
                  {selectedModel?.provider === 'OpenAI' ? (
                    <select value={duration} disabled={generating} onChange={event => setDuration(Number(event.target.value))} className="mt-1 h-10 w-full rounded-md border border-gray-300 bg-white px-2 dark:border-gray-600 dark:bg-gray-900 dark:text-white">
                      <option value={4}>4 seconds</option><option value={8}>8 seconds</option><option value={12}>12 seconds</option>
                    </select>
                  ) : (
                    <input type="range" min="1" max="15" value={duration} disabled={generating} onChange={event => setDuration(Number(event.target.value))} className="mt-3 w-full" />
                  )}
                </label>
              )}
            </div>}

            {selectedModel && <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
              {selectedModel.pricePerSecondFrom && <a href={`https://docs.x.ai/developers/models/${selectedModel.id}`} target="_blank" rel="noopener noreferrer" className="mr-2 underline">
                Estimated cost from ${(selectedModel.pricePerSecondFrom * duration).toFixed(2)}.
              </a>}
              {kind === 'image' ? 'Images are saved to your gallery.' : 'Videos stay in this session. Download them before the provider link expires.'}
            </p>}
            {catalogNotice && <p className="mt-2 text-xs text-gray-500">{catalogNotice}</p>}
            <PromptSnippets userId={userId} onInsert={insertPrompt} />
          </div>

          {historyError && <p role="alert" className="text-sm text-red-600">{historyError}</p>}
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300" role="alert">
              {error}
            </div>
          )}

          {generating && (
            <div className="rounded-xl border border-dashed border-purple-300 bg-purple-50 p-5 dark:border-purple-800 dark:bg-purple-950/20">
              <div className="flex items-center justify-between gap-3 text-sm text-purple-800 dark:text-purple-200">
                <span>{kind === 'video' ? `Generating video… ${progress}%` : 'Generating image…'}</span>
                <button type="button" onClick={cancelGeneration} className="flex min-h-10 items-center gap-2 rounded-md px-3 hover:bg-purple-100 dark:hover:bg-purple-900/40">
                  <Square size={14} fill="currentColor" /> Cancel
                </button>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-purple-100 dark:bg-purple-950">
                <div className={`h-full rounded-full bg-purple-600 transition-all ${kind === 'image' ? 'animate-pulse' : ''}`} style={{ width: kind === 'image' ? '65%' : `${Math.max(3, progress)}%` }} />
              </div>
            </div>
          )}

          {results.length === 0 && !generating ? (
            <div className="flex min-h-64 flex-col items-center justify-center rounded-xl border border-dashed border-gray-300 text-center text-gray-400 dark:border-gray-700">
              {kind === 'image' ? <ImageIcon size={44} className="mb-3 opacity-50" /> : <Film size={44} className="mb-3 opacity-50" />}
              <p>{loadingHistory ? 'Loading gallery…' : 'Your images and videos will appear here.'}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {results.map(result => (
                <article key={result.id} className="group overflow-hidden rounded-xl border border-gray-200 bg-gray-50 shadow-sm dark:border-gray-700 dark:bg-gray-800">
                  <div className="flex min-h-56 items-center justify-center bg-black/5 dark:bg-black/20">
                    {result.kind === 'image' ? (
                      <img loading="lazy" src={result.url} alt={result.prompt} className="max-h-[70dvh] w-full object-contain" />
                    ) : (
                      <video src={result.url} controls playsInline preload="metadata" className="max-h-[70dvh] w-full bg-black" />
                    )}
                  </div>
                  <div className="p-3">
                    <p className="line-clamp-3 text-sm text-gray-700 dark:text-gray-200">{result.prompt}</p>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-xs text-gray-500">{models.find(item => item.id === result.model)?.label || result.model} · {result.provider}</span>
                      <div className="flex shrink-0 gap-1">
                        <button type="button" onClick={() => insertPrompt(result.prompt)} className="p-2" title="Use prompt" aria-label="Use prompt"><Copy size={16} /></button>
                        {result.kind === 'image' && <a href={result.url} download={result.id.split('/').pop()} className="flex h-10 w-10 items-center justify-center rounded-md text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-700" aria-label="Download image">
                          <Download size={17} />
                        </a>}
                        <a href={result.url} target="_blank" rel="noopener noreferrer" className="flex h-10 w-10 items-center justify-center rounded-md text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-700" aria-label="Open media in new tab">
                          <ExternalLink size={17} />
                        </a>
                        <button type="button" onClick={() => removeResult(result)} className="flex h-10 w-10 items-center justify-center rounded-md text-gray-500 hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-950/40" aria-label={result.kind === 'image' ? "Delete saved image" : "Remove from session"}>
                          <Trash2 size={17} />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>

      <form onSubmit={handleGenerate} className="safe-area-bottom shrink-0 border-t border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900 sm:p-4">
        <div className="mx-auto flex max-w-5xl gap-2">
          <textarea
            value={prompt}
            onChange={event => setPrompt(event.target.value)}
            disabled={generating || !model}
            maxLength={flux ? undefined : selectedModel?.provider === 'xAI' && kind === 'image' ? 1024 : 4000}
            placeholder={kind === 'image' ? 'Describe the image you want…' : 'Describe the video you want…'}
            className="max-h-40 min-h-12 min-w-0 flex-1 resize-y rounded-lg border border-gray-300 bg-transparent p-3 text-base focus:outline-none focus:ring-2 focus:ring-purple-500 disabled:opacity-60 dark:border-gray-700 dark:text-white"
            rows={2}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <button type="submit" aria-label="Generate media" disabled={!prompt.trim() || !model || generating} className="flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-lg bg-purple-600 px-4 text-white transition-colors hover:bg-purple-700 disabled:cursor-not-allowed disabled:opacity-50">
            <Send size={18} /><span className="hidden sm:inline">Generate</span>
          </button>
        </div>
      </form>
    </div>
  );
}
