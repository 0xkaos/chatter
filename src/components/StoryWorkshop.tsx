'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Copy, Download, Plus } from 'lucide-react';
import { bilingualText, defaultReferences, readerExport, storyWriteCondition, type Story, type StoryReferences, type StoryWorkspace } from '@/lib/stories';

import { visualPages, type Illustration } from '@/lib/story-art';
import { StoryCards } from './StoryCards';
import { StoryIllustrations } from './StoryIllustrations';
import { StoryVocabulary } from './StoryVocabulary';
import { applyGlossAnswer, finalGlossBatch, importReaderWords, nextGlossBatch, readGlossAnswer, rememberVocabulary, storyGlossary, type Glossary, type GlossMode } from '@/lib/story-glossary';
import { useStoryImages, type RunArt } from './StoryImages';
import { input, button, primary, panel } from './story-controls';

type Draft = Story & { brief: string; translatedFrom: string };
type Operation = 'english' | 'hebrew' | 'art' | 'review' | 'images' | 'glossary' | 'saving' | 'savingReferences';
type Feedback = { text: string; error?: boolean; references?: boolean };
type Model = { id: string; label?: string; provider: string };

const referenceFields = [['instructions', 'System prompt'], ['priorStories', 'Prior stories or event notes']] as const;

function blankDraft(): Draft {
  return { id: crypto.randomUUID(), brief: '', translatedFrom: '', title: '', english: '', hebrewTitle: '', hebrew: '', events: '' };
}

function englishSource(story: Pick<Story, 'title' | 'english'>) {
  return story.title.trim() + '\n' + story.english.trim();
}

function restoreDraft(key: string): Draft {
  const empty = blankDraft();
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (saved && Object.keys(empty).every(field => typeof saved[field] === 'string')) return saved;
  } catch { /* The editor also works without browser storage. */ }
  return empty;
}

export function StoryWorkshop({ userId, models, defaultModel, loadingModels }: {
  userId: string; models: Model[]; defaultModel: string; loadingModels: boolean;
}) {
  const draftKey = 'story-workshop.draft.' + userId;
  const [draft, setDraft] = useState(() => restoreDraft(draftKey));
  const images = useStoryImages(draft.illustrationModel);
  const [review, setReview] = useState<string[] | null>(null);
  const [writingModel, setWritingModel] = useState(defaultModel);
  const model = models.some(item => item.id === writingModel) ? writingModel : defaultModel;
  const [workspace, setWorkspace] = useState<StoryWorkspace | null>(null);
  const [references, setReferences] = useState<StoryReferences>(defaultReferences);
  const [writeCondition, setWriteCondition] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState<Operation | null>(null);
  const [glossStatus, setGlossStatus] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [needsReload, setNeedsReload] = useState(false);
  const active = useRef<AbortController | null>(null);
  const editor = useRef<HTMLElement | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch('/api/stories', { signal, cache: 'no-store' });
      if (!response.ok) throw new Error('Could not load the saved story workspace.');
      const condition = storyWriteCondition(response.headers);
      if (!condition) throw new Error('Could not read the saved workspace version. Reload the workspace to try again.');
      const data: StoryWorkspace = await response.json();
      setWorkspace(data);
      setReferences(data.references);
      setWriteCondition(condition);
      setNeedsReload(false);
      setFeedback(null);
    } catch (e) {
      if (!signal?.aborted) { setFeedback({ text: (e as Error).message, error: true }); setNeedsReload(true); }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => { controller.abort(); active.current?.abort(); };
  }, [load]);

  useEffect(() => {
    try { sessionStorage.setItem(draftKey, JSON.stringify(draft)); } catch { /* Storage is optional. */ }
  }, [draft, draftKey]);

  const archived = workspace?.stories.find(s => s.id === draft.id);
  const glossary = useMemo(() => storyGlossary(draft, workspace?.vocabulary), [draft, workspace?.vocabulary]);
  const changedReferences = workspace && JSON.stringify(workspace.references) !== JSON.stringify(references);
  const unnamedCard = references.cards?.some(c => !c.name.trim());
  function changeReferences(patch: Partial<StoryReferences>) {
    setReferences(current => ({ ...current, ...patch }));
    setReview(null);
    if (!feedback?.error) setFeedback(null);
  }
  function updatePage(page: Illustration) {
    setDraft(current => ({ ...current, illustrationModel: current.illustrationModel || images.model?.id,
      illustrations: [...(current.illustrations || []).filter(p => p.page !== page.page), page].sort((a, b) => a.page - b.page) }));
  }
  const runArt: RunArt = async (work, forReferences) => {
    if (busy) return;
    const controller = new AbortController();
    active.current = controller; setBusy('images');
    setFeedback(forReferences ? { text: 'Preparing reference image…', references: true } : null);
    try {
      await work(controller.signal);
      if (forReferences) setFeedback({ text: 'Reference image selected. Save references to keep this selection.', references: true });
    }
    catch (e) { if (!controller.signal.aborted) setFeedback({ text: (e as Error).message, error: true, references: forReferences }); }
    finally { if (controller.signal.aborted) setFeedback(null); active.current = null; setBusy(null); }
  };
  const exportFile = readerExport(draft);
  const canSave = draft.title.trim() && draft.english.trim() && draft.hebrew.trim() && draft.events.trim();
  function edit(field: Exclude<keyof Draft, 'illustrations' | 'glossary'>, value: string) {
    setReview(null);
    setGlossStatus('');
    setDraft(current => ({ ...current, [field]: value }));
    if (!feedback?.error) setFeedback(null);
  }

  function openDraft(next: Draft) {
    const fields = ['title', 'english', 'hebrewTitle', 'hebrew', 'events'] as const;
    const changed = fields.some(key => draft[key] !== (archived?.[key] || '')) || Boolean(draft.brief && !archived)
      || JSON.stringify(draft.illustrations || []) !== JSON.stringify(archived?.illustrations || [])
      || JSON.stringify(draft.glossary) !== JSON.stringify(archived?.glossary)
      || Boolean(archived && draft.illustrationModel !== archived.illustrationModel);
    if (changed && !window.confirm('Replace the unsaved draft in this tab?')) return;
    setReview(null);
    setGlossStatus('');
    setDraft(next);
    if (!feedback?.error) setFeedback(null);
    editor.current?.scrollIntoView({ block: 'start' });
  }

  async function persist(next: StoryWorkspace, message: string, operation: 'saving' | 'savingReferences' = 'saving') {
    if (!workspace || !writeCondition || busy || needsReload) return;
    const forReferences = operation === 'savingReferences';
    setBusy(operation); setFeedback(null);
    try {
      const headers = { 'Content-Type': 'application/json', ...writeCondition };
      const response = await fetch('/api/stories', { method: 'PUT', headers, body: JSON.stringify(next) });
      if (response.status === 412) setNeedsReload(true);
      if (!response.ok) throw new Error(await response.text() || 'Could not save this workspace.');
      const condition = storyWriteCondition(response.headers);
      setWriteCondition(condition);
      setWorkspace(next);
      setNeedsReload(!condition);
      setFeedback({ text: condition ? message : message + ' Reload the workspace before making further changes.', references: forReferences });
      return true;
    } catch (e) { setFeedback({ text: (e as Error).message, error: true, references: forReferences }); }
    finally { setBusy(null); }
  }

  async function generate(stage: 'english' | 'hebrew' | 'bilingual' | 'art' | 'review') {
    if (!workspace || !model || busy) return;
    if (unnamedCard) { setFeedback({ text: 'Give each card a name before generating.', error: true, references: true }); return; }
    const newEnglish = stage === 'english' || stage === 'bilingual';
    if (newEnglish && (draft.title || draft.english || draft.hebrew || draft.hebrewTitle || draft.events || draft.illustrations?.length)
      && !window.confirm('Replace this draft, its translation, event note and page art? Its images will still be in the gallery.')) return;
    if (stage === 'hebrew' && (draft.hebrew || draft.hebrewTitle || draft.events)
      && !window.confirm('Replace the Hebrew translation and event note using the current English?')) return;
    if (stage === 'art' && draft.illustrations?.some(p => p.prompt) && !window.confirm('Replace the page prompts and card selections? Images for matching pages will be kept.')) return;
    const controller = new AbortController();
    active.current = controller; setBusy(stage === 'bilingual' ? 'english' : stage); setFeedback(null); setReview(null); setGlossStatus('');
    async function ask<T>(step: string, payload: Record<string, unknown>): Promise<T> {
      const response = await fetch('/api/stories/generate', {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: step, model, references, ...payload }),
      });
      if (!response.ok) throw new Error(await response.text() || 'Generation failed.');
      return response.json();
    }
    try {
      let title = draft.title, english = draft.english;
      if (newEnglish) {
        ({ title, english } = await ask<Pick<Story, 'title' | 'english'>>('english', { brief: draft.brief }));
        setDraft(current => ({ ...current, title, english, translatedFrom: '', hebrewTitle: '', hebrew: '', events: '', illustrations: [], glossary: undefined }));
      }
      if (stage === 'bilingual' || stage === 'hebrew') {
        setBusy('hebrew');
        const translation = await ask<Pick<Story, 'hebrewTitle' | 'hebrew' | 'events'>>('hebrew', { title, english });
        setDraft(current => ({ ...current, ...translation, translatedFrom: englishSource({ title, english }) }));
      } else if (stage === 'art') {
        const { pages } = await ask<{ pages: Pick<Illustration, 'page' | 'prompt' | 'cardIds'>[] }>('art', { title, english });
        const sources = visualPages(title, english);
        setDraft(current => ({ ...current, illustrations: pages.map(p => ({
          ...current.illustrations?.find(old => old.page === p.page && old.source === sources[p.page - 1]),
          ...p, source: sources[p.page - 1],
        })) }));
      } else if (stage === 'review') {
        const { notes } = await ask<{ notes: string[] }>('review', { title, english, id: draft.id, hebrewTitle: draft.hebrewTitle, hebrew: draft.hebrew });
        setReview(notes);
      }
    } catch (e) { if (!controller.signal.aborted) setFeedback({ text: (e as Error).message, error: true }); }
    finally { active.current = null; setBusy(null); }
  }

  function updateGlossary(value: Glossary) {
    setDraft(current => ({ ...current, glossary: value }));
  }

  async function fillGlossary(mode: GlossMode) {
    if (busy || !model || !exportFile.text || !workspace) return;
    const controller = new AbortController();
    active.current = controller; setBusy('glossary'); setFeedback(null);
    let current = glossary;
    try {
      for (;;) {
        const next = mode === 'final' ? finalGlossBatch(current) : nextGlossBatch(current);
        if (!next.positions.length) break;
        const count = next.batch.lines.length;
        setGlossStatus(mode === 'final' ? 'Reading the whole story and checking its vocabulary…' : `Checking word lookups in ${count} ${count === 1 ? 'sentence' : 'distinct sentences'}…`);
        const response = await fetch('/api/stories/glossary', {
          method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, mode, batch: next.batch }),
        });
        if (!response.ok) throw new Error(await response.text() || 'Word lookups failed.');
        const answer = readGlossAnswer(next.batch, await response.json());
        if (!answer) throw new Error('The returned lookups did not match the requested words.');
        controller.signal.throwIfAborted();
        current = applyGlossAnswer(current, next, answer, mode);
        updateGlossary(current);
        if (mode === 'final') break;
      }
      setGlossStatus('Word lookups are ready to review.');
    } catch (error) {
      setGlossStatus(controller.signal.aborted ? 'Stopped. Completed lookups are in the draft.' : (error as Error).message);
    } finally { active.current = null; setBusy(null); }
  }

  async function saveStory() {
    if (!workspace || !canSave) return;
    const { brief, translatedFrom, ...fields } = draft;
    const story = { ...fields, glossary };
    const stories = archived ? workspace.stories.map(s => s.id === story.id ? story : s) : [story, ...workspace.stories];
    const vocabulary = rememberVocabulary(workspace.vocabulary || [], glossary, archived?.glossary);
    if (await persist({ ...workspace, stories, vocabulary }, 'Saved to the library and event log.')) {
      setDraft(current => ({ ...current, glossary, translatedFrom: englishSource(current) }));
    }
  }

  async function importVocabulary(file: File) {
    if (!workspace || busy || needsReload) return;
    try {
      const saved = workspace.vocabulary || [];
      const vocabulary = importReaderWords(JSON.parse(await file.text()), saved);
      const added = vocabulary.length - saved.length;
      if (added) await persist({ ...workspace, vocabulary }, `Added ${added} ${added === 1 ? 'word' : 'words'} to your workshop vocabulary.`);
      else setFeedback({ text: 'These words are already in your workshop vocabulary.' });
    } catch (error) {
      setFeedback({ text: error instanceof SyntaxError ? 'Choose a vocabulary JSON file from the reader.' : (error as Error).message, error: true });
    }
  }

  async function removeStory() {
    if (!workspace || !archived || !window.confirm('Delete this story and its event note from your library?')) return;
    if (await persist({ ...workspace, stories: workspace.stories.filter(s => s.id !== draft.id) }, 'Story deleted.')) { setDraft(blankDraft()); setReview(null); }
  }

  function download() {
    if (!exportFile.text) return;
    const url = URL.createObjectURL(new Blob([exportFile.text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url; link.download = exportFile.filename; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copy() {
    try { await navigator.clipboard.writeText(bilingualText(draft)); setFeedback({ text: 'Copied English and Hebrew.' }); }
    catch { setFeedback({ text: 'Clipboard is unavailable. Select and copy the text in the editor.', error: true }); }
  }

  const saveFeedback = <>
    {feedback && <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'text-sm text-red-700 dark:text-red-300' : 'text-sm text-teal-800 dark:text-teal-300'}>{feedback.text}</p>}
    {needsReload && <button type="button" className={button} onClick={() => {
      if (!changedReferences || window.confirm('Reload saved references and library? This replaces your unsaved reference edits.')) void load();
    }}>Reload saved workspace</button>}
  </>;

  return <div className="min-h-0 flex-1 overflow-y-auto bg-gray-50 px-3 py-4 text-gray-900 dark:bg-gray-950 dark:text-gray-100 sm:px-6">
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="min-w-0 text-sm font-medium">Writing model
          <select className={input + ' block max-w-full sm:max-w-xs'} value={model} disabled={Boolean(busy) || !models.length}
            onChange={e => setWritingModel(e.target.value)}>
            {!models.length && <option value="">{loadingModels ? 'Loading models…' : 'No writing models available'}</option>}
            {models.map(m => <option key={m.id} value={m.id}>{m.label || m.id} ({m.provider})</option>)}
          </select>
        </label>
        <label className="min-w-0 text-sm font-medium">Illustration model
          <select className={input + ' block max-w-full sm:max-w-xs'} value={images.model?.id || draft.illustrationModel || ''} disabled={Boolean(busy) || !images.models.length}
            onChange={e => edit('illustrationModel', e.target.value)}>
            {draft.illustrationModel && !images.model && <option value={draft.illustrationModel}>{draft.illustrationModel} · {images.loading ? 'loading…' : 'unavailable'}</option>}
            {!images.models.length && <option value="">{images.loading ? 'Loading models…' : 'No illustration models available'}</option>}
            {images.models.map(m => <option key={m.id} value={m.id}>{m.label || m.id} · {m.referenceLimit ? m.referenceLimit + ' references' : 'text only'}</option>)}
          </select>
        </label>
        <button type="button" className={button} disabled={Boolean(busy)} onClick={() => openDraft(blankDraft())}><Plus size={16} />New story</button>
      </div>

      {images.error && <p role="alert" className="text-sm text-red-700">{images.error}</p>}
      <details className={panel}>
        <summary className="cursor-pointer font-semibold">Writing references</summary>
        {workspace ? <fieldset disabled={Boolean(busy)} className="mt-4 grid gap-4 sm:grid-cols-2">
          {referenceFields.map(([key, label]) => <label key={key} className="text-sm font-medium">{label}
            <textarea className={input} rows={4} dir="auto" value={references[key]}
              onChange={e => {
                changeReferences({ [key]: e.currentTarget.value });
              }} />
          </label>)}
          <StoryCards references={references} change={changeReferences} images={images} run={runArt} />
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <button type="button" className={button} disabled={!changedReferences || needsReload || unnamedCard}
              onClick={() => persist({ ...workspace, references }, 'Writing references saved.', 'savingReferences')}>
              {busy === 'savingReferences' ? 'Saving references…' : 'Save references'}
            </button>
            {unnamedCard && <p className="text-sm">Give each card a name to save references.</p>}
            {feedback?.references && saveFeedback}
          </div>
        </fieldset> : <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">{needsReload ? 'Writing references unavailable.' : 'Loading writing references…'}</p>}
      </details>

      <section ref={editor} className={panel}>
        <fieldset disabled={Boolean(busy)} className="space-y-4">
          <label className="block text-sm font-medium">Story brief
            <textarea className={input} rows={2} dir="auto" placeholder="What should happen in this story?" value={draft.brief} onChange={e => edit('brief', e.target.value)} />
          </label>
          <button type="button" className={primary} disabled={!model || !workspace || needsReload} onClick={() => generate('english')}>
            {busy === 'english' ? 'Drafting English…' : 'Draft English'}
          </button>
          <button type="button" className={button + ' ml-2'} disabled={!model || !workspace || needsReload} onClick={() => generate('bilingual')}>Draft both languages</button>
          <p className="text-sm text-gray-600 dark:text-gray-300">Use one sentence per line and a blank line between pages in both languages.</p>
          <div className="grid gap-5 md:grid-cols-2">
            {(['english', 'hebrew'] as const).map(lang => {
              const he = lang === 'hebrew';
              const name = he ? 'Hebrew' : 'English';
              const title = he ? 'hebrewTitle' : 'title';
              return <div key={lang} className="space-y-3">
                <label className="block text-sm font-medium">{name} title
                  <input className={input} lang={he ? 'he' : 'en'} dir={he ? 'rtl' : 'ltr'} value={draft[title]} onChange={e => edit(title, e.target.value)} />
                </label>
                <label className="block text-sm font-medium">{name} story
                  <textarea className={input + ' leading-7'} rows={9} lang={he ? 'he' : 'en'} dir={he ? 'rtl' : 'ltr'}
                    value={draft[lang]} onChange={e => edit(lang, e.target.value)} />
                </label>
              </div>;
            })}
          </div>
          <button type="button" className={button} disabled={!model || !draft.english.trim() || !draft.title.trim() || !workspace}
            onClick={() => generate('hebrew')}>{busy === 'hebrew' ? 'Translating…' : 'Translate edited English'}</button>
          {draft.translatedFrom && draft.translatedFrom !== englishSource(draft) && <p className="text-sm text-amber-800 dark:text-amber-300">
            The English has changed. Review the Hebrew and event note before saving.
          </p>}
          <label className="block text-sm font-medium">Event note
            <textarea className={input} rows={2} value={draft.events} dir="auto" placeholder="Who did what, and how did it end? Future drafts use this note." onChange={e => edit('events', e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={!model || !draft.english.trim() || !draft.hebrew.trim() || !draft.title.trim()} onClick={() => generate('review')}>{busy === 'review' ? 'Reviewing…' : 'Review language and repetition'}</button>
            <button type="button" className={primary} disabled={!canSave || !workspace || needsReload} onClick={saveStory}>Save story</button>
            <button type="button" className={button} disabled={!draft.english.trim() || !draft.hebrew.trim()} onClick={copy}><Copy size={15} />Copy bilingual text</button>
            <button type="button" className={button} disabled={!exportFile.text} onClick={download}><Download size={15} />Export reader text</button>
            {archived && <button type="button" className={button} disabled={needsReload} onClick={removeStory}>Delete story</button>}
          </div>
          {review && <div role="status" className="rounded-lg bg-gray-50 p-3 text-sm dark:bg-gray-900"><h3 className="font-semibold">Editorial review</h3>
            {review.length ? <ul className="mt-1 list-disc space-y-1 pl-5">{review.map((note, i) => <li key={i}>{note}</li>)}</ul> : <p>The reviewer flagged no issues.</p>}</div>}
          {draft.hebrew.trim() && exportFile.error && <p className="text-sm text-amber-800 dark:text-amber-300">{exportFile.error}</p>}
        </fieldset>
        {(busy && busy !== 'saving' && busy !== 'savingReferences') && <button type="button" className={button + ' mt-3'} onClick={() => active.current?.abort()}>Cancel generation</button>}
      </section>

      <StoryVocabulary key={draft.id} glossary={glossary} update={value => { updateGlossary(value); setGlossStatus(''); }}
        fill={fillGlossary} disabled={Boolean(busy) || !workspace} canGenerate={Boolean(workspace && model && exportFile.text)} running={busy === 'glossary'} status={glossStatus}
        stop={() => active.current?.abort()} />
      <StoryIllustrations story={{ ...draft, glossary }} references={references} images={images} busy={Boolean(busy)} planning={busy === 'art'} model={model} run={runArt}
        update={updatePage} plan={() => generate('art')} stop={() => active.current?.abort()} />
      {!feedback?.references && saveFeedback}

      <section className={panel}>
        <h2 className="flex items-center gap-2 font-semibold"><BookOpen size={18} />Story library and event log</h2>
        <label className="mt-3 block text-sm font-medium">Import reader vocabulary
          <input type="file" accept=".json,application/json" className="mt-1 block max-w-full text-sm" disabled={!workspace || Boolean(busy) || needsReload}
            onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void importVocabulary(file); }} />
        </label>
        <p className="mt-1 text-xs">Use the vocabulary download from the reader’s Add a story page to bring in previously published words. Existing workshop entries keep their meanings.</p>
        {workspace?.stories.length ? <ul className="mt-3 divide-y divide-gray-200 dark:divide-gray-700">
          {workspace.stories.map(story => <li key={story.id} className="flex items-start justify-between gap-4 py-3">
            <div><h3 className="font-medium">{story.title}</h3><p className="mt-1 whitespace-pre-line text-sm text-gray-600 dark:text-gray-300">{story.events}</p></div>
            <button type="button" className={button} disabled={Boolean(busy)} aria-label={'Open ' + story.title} onClick={() => openDraft({ ...story, brief: '', translatedFrom: englishSource(story) })}>Open</button>
          </li>)}
        </ul> : <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{workspace ? 'Save a story to include its event note in future English drafts.' : needsReload ? 'Story library unavailable.' : 'Loading story library…'}</p>}
      </section>
    </div>
  </div>;
}
