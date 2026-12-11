'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Copy, Download, Plus } from 'lucide-react';
import { bilingualText, defaultReferences, readerExport, storyWriteCondition, type Story, type StoryReferences, type StoryWorkspace } from '@/lib/stories';

type Draft = Story & { brief: string; translatedFrom: string };
type Operation = 'english' | 'hebrew' | 'saving' | 'savingReferences';
type Feedback = { text: string; error?: boolean; references?: boolean };
type Model = { id: string; label?: string; provider: string };

const input = 'mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base font-normal text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100';
const button = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-100 disabled:opacity-45 dark:border-gray-600 dark:hover:bg-gray-700';
const primary = 'inline-flex min-h-10 items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-45';
const panel = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800 sm:p-5';
const referenceFields = [
  ['instructions', 'System prompt'], ['characters', 'Character cards'],
  ['scenes', 'Scene cards'], ['priorStories', 'Prior stories or event notes'],
] as const;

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
  const [writingModel, setWritingModel] = useState(defaultModel);
  const model = models.some(item => item.id === writingModel) ? writingModel : defaultModel;
  const [workspace, setWorkspace] = useState<StoryWorkspace | null>(null);
  const [references, setReferences] = useState<StoryReferences>(defaultReferences);
  const [writeCondition, setWriteCondition] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState<Operation | null>(null);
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
  const changedReferences = workspace && referenceFields.some(([key]) => workspace.references[key] !== references[key]);
  const exportFile = readerExport(draft);
  const canSave = draft.title.trim() && draft.english.trim() && draft.hebrew.trim() && draft.events.trim();
  function edit(field: keyof Draft, value: string) {
    setDraft(current => ({ ...current, [field]: value }));
    if (!feedback?.error) setFeedback(null);
  }

  function openDraft(next: Draft) {
    const fields = ['title', 'english', 'hebrewTitle', 'hebrew', 'events'] as const;
    const changed = fields.some(key => draft[key] !== (archived?.[key] || '')) || Boolean(draft.brief && !archived);
    if (changed && !window.confirm('Replace the unsaved draft in this tab?')) return;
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

  async function generate(stage: 'english' | 'hebrew') {
    if (!workspace || !model || busy) return;
    if (stage === 'english' && (draft.title || draft.english || draft.hebrew || draft.hebrewTitle || draft.events)
      && !window.confirm('Replace this draft with a new English story and clear its translation and event note?')) return;
    if (stage === 'hebrew' && (draft.hebrew || draft.hebrewTitle || draft.events)
      && !window.confirm('Replace the Hebrew translation and event note using the current English?')) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(stage); setFeedback(null);
    try {
      const payload = stage === 'english'
        ? { brief: draft.brief }
        : { title: draft.title, english: draft.english };
      const response = await fetch('/api/stories/generate', {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage, model, references, ...payload }),
      });
      if (!response.ok) throw new Error(await response.text() || 'Generation failed.');
      if (stage === 'english') {
        const { title, english } = await response.json() as Pick<Story, 'title' | 'english'>;
        setDraft(current => ({ ...current, title, english, translatedFrom: '', hebrewTitle: '', hebrew: '', events: '' }));
      } else {
        const { hebrewTitle, hebrew, events } = await response.json() as Pick<Story, 'hebrewTitle' | 'hebrew' | 'events'>;
        setDraft(current => ({ ...current, hebrewTitle, hebrew, events, translatedFrom: englishSource(current) }));
      }
    } catch (e) { if (!controller.signal.aborted) setFeedback({ text: (e as Error).message, error: true }); }
    finally { active.current = null; setBusy(null); }
  }

  async function saveStory() {
    if (!workspace || !canSave) return;
    const { brief, translatedFrom, ...story } = draft;
    const stories = archived ? workspace.stories.map(s => s.id === story.id ? story : s) : [story, ...workspace.stories];
    if (await persist({ ...workspace, stories }, 'Saved to the library and event log.')) {
      setDraft(current => ({ ...current, translatedFrom: englishSource(current) }));
    }
  }

  async function removeStory() {
    if (!workspace || !archived || !window.confirm('Delete this story and its event note from your library?')) return;
    if (await persist({ ...workspace, stories: workspace.stories.filter(s => s.id !== draft.id) }, 'Story deleted.')) setDraft(blankDraft());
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
        <button type="button" className={button} disabled={Boolean(busy)} onClick={() => openDraft(blankDraft())}><Plus size={16} />New story</button>
      </div>

      <details className={panel}>
        <summary className="cursor-pointer font-semibold">Writing references</summary>
        {workspace ? <fieldset disabled={Boolean(busy)} className="mt-4 grid gap-4 sm:grid-cols-2">
          {referenceFields.map(([key, label]) => <label key={key} className="text-sm font-medium">{label}
            <textarea className={input} rows={4} dir="auto" value={references[key]}
              onChange={e => {
                const value = e.currentTarget.value;
                setReferences(current => ({ ...current, [key]: value }));
                if (!feedback?.error) setFeedback(null);
              }} />
          </label>)}
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <button type="button" className={button} disabled={!changedReferences || needsReload}
              onClick={() => persist({ ...workspace, references }, 'Writing references saved.', 'savingReferences')}>
              {busy === 'savingReferences' ? 'Saving references…' : 'Save references'}
            </button>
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
            <button type="button" className={primary} disabled={!canSave || !workspace || needsReload} onClick={saveStory}>Save story</button>
            <button type="button" className={button} disabled={!draft.english.trim() || !draft.hebrew.trim()} onClick={copy}><Copy size={15} />Copy bilingual text</button>
            <button type="button" className={button} disabled={!exportFile.text} onClick={download}><Download size={15} />Export reader text</button>
            {archived && <button type="button" className={button} disabled={needsReload} onClick={removeStory}>Delete story</button>}
          </div>
          {draft.hebrew.trim() && exportFile.error && <p className="text-sm text-amber-800 dark:text-amber-300">{exportFile.error}</p>}
        </fieldset>
        {(busy === 'english' || busy === 'hebrew') && <button type="button" className={button + ' mt-3'} onClick={() => active.current?.abort()}>Cancel generation</button>}
      </section>

      {!feedback?.references && saveFeedback}

      <section className={panel}>
        <h2 className="flex items-center gap-2 font-semibold"><BookOpen size={18} />Story library and event log</h2>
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
