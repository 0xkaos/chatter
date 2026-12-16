'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Copy, Plus } from 'lucide-react';
import { bilingualText, defaultReferences, readerExport, referencesForStage, storyWriteCondition, translationNotesSource, type Story, type StoryReferences, type StoryStage, type StoryWorkspace } from '@/lib/stories';
import { defaultEnglishLayout, formatEnglishLayout, normalizedWording } from '@/lib/story-layout';

import { visualPages, type Illustration } from '@/lib/story-art';
import { StoryCards } from './StoryCards';
import { StoryBriefCards } from './StoryBriefCards';
import { StoryIllustrations } from './StoryIllustrations';
import { StoryVocabulary } from './StoryVocabulary';
import { applyGlossAnswer, completeLookups, finalGlossBatch, importReaderWords, readGlossAnswer, rememberVocabulary, storyGlossary } from '@/lib/story-glossary';
import { exportIllustratedReader, pendingIllustrationPages } from '@/lib/illustrated-reader';
import { useStoryImages, type RunArt } from './StoryImages';
import { input, button, primary, panel } from './story-controls';

type Draft = Story & { brief: string; translatedFrom: string };
type Operation = StoryStage | 'images' | 'glossary' | 'export' | 'saving' | 'savingReferences';
type Feedback = { text: string; error?: boolean; references?: boolean };
type Model = { id: string; label?: string; provider: string };

const referenceFields = [['instructions', 'System prompt'], ['priorStories', 'Prior stories or event notes']] as const;

function blankDraft(): Draft {
  return { id: crypto.randomUUID(), brief: '', translatedFrom: '', title: '', english: '', hebrewTitle: '', hebrew: '', events: '' };
}

function englishSource(story: Pick<Story, 'title' | 'english' | 'englishMode' | 'translationNotes'>) {
  const source = story.title.trim() + '\n' + story.english.trim();
  return story.englishMode === 'paste' && story.translationNotes?.text ? JSON.stringify([source, story.translationNotes.text]) : source;
}

function restoreDraft(key: string): Draft {
  const empty = blankDraft();
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (saved && Object.keys(empty).every(field => typeof saved[field] === 'string')) return saved;
  } catch { /* The editor also works without browser storage. */ }
  return empty;
}

function StoryTextFields({ language, draft, change }: {
  language: 'english' | 'hebrew'; draft: Draft; change: (patch: Partial<Draft>) => void;
}) {
  const hebrew = language === 'hebrew';
  const name = hebrew ? 'Hebrew' : 'English';
  const title = hebrew ? 'hebrewTitle' : 'title';
  const direction = { lang: hebrew ? 'he' : 'en', dir: hebrew ? 'rtl' : 'ltr' };
  return <>
    <div>
      <label htmlFor={language + '-title'} className="block text-sm font-medium">{name} title</label>
      <input id={language + '-title'} className={input} {...direction} value={draft[title]} onChange={e => change({ [title]: e.target.value })} />
    </div>
    <div>
      <label htmlFor={language + '-body'} className="block text-sm font-medium">{name} story</label>
      <textarea id={language + '-body'} className={input + ' leading-7'} rows={9} {...direction} value={draft[language]}
        placeholder={!hebrew && draft.englishMode === 'paste' ? 'Paste the original English text here.' : undefined}
        onChange={e => change({ [language]: e.target.value })} />
    </div>
  </>;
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
  const [readerStatus, setReaderStatus] = useState<Feedback | null>(null);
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
  const wordsReady = (glossary.finalReviewed || !glossary.words.length) && completeLookups(glossary);
  const pendingArt = pendingIllustrationPages(draft);
  const changedReferences = workspace && JSON.stringify(workspace.references) !== JSON.stringify(references);
  const unnamedCard = references.cards?.some(c => !c.name.trim());
  function changeReferences(patch: Partial<StoryReferences>) {
    setReferences(current => ({ ...current, ...patch }));
    setReview(null);
    if (!feedback?.error) setFeedback(null);
  }
  function updatePage(page: Illustration) {
    setReaderStatus(null);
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
  const pasted = draft.englishMode === 'paste';
  const layout: NonNullable<Story['englishLayout']> = draft.englishLayout || defaultEnglishLayout;
  const original = layout.original !== undefined && normalizedWording(layout.original) === normalizedWording(draft.english) ? layout.original : draft.english;
  const notesSource = translationNotesSource(draft);
  const currentNotes = pasted && draft.translationNotes?.source === notesSource ? draft.translationNotes : undefined;
  const canTranslate = Boolean(model && workspace && draft.title.trim() && draft.english.trim());

  function changeDraft(patch: Partial<Draft>) {
    if (['title', 'hebrewTitle', 'english', 'hebrew', 'translationNotes', 'englishMode'].some(key => key in patch)) setReview(null);
    setReaderStatus(null);
    setDraft(current => ({ ...current, ...patch }));
    if (!feedback?.error) setFeedback(null);
  }

  function applyLayout() {
    changeDraft({ english: formatEnglishLayout(original, layout), englishLayout: { ...layout, original } });
  }

  function openDraft(next: Draft) {
    const fields = ['title', 'english', 'hebrewTitle', 'hebrew', 'events', 'brief'] as const;
    const changed = fields.some(key => draft[key] !== (archived?.[key] || ''))
      || (draft.englishMode || 'brief') !== (archived?.englishMode || 'brief')
      || JSON.stringify(draft.englishLayout) !== JSON.stringify(archived?.englishLayout)
      || JSON.stringify(draft.translationNotes) !== JSON.stringify(archived?.translationNotes)
      || (['characters', 'scenes'] as const).some(key => JSON.stringify(draft.briefCards?.[key]) !== JSON.stringify(archived?.briefCards?.[key]))
      || JSON.stringify(draft.illustrations || []) !== JSON.stringify(archived?.illustrations || [])
      || JSON.stringify(draft.glossary) !== JSON.stringify(archived?.glossary)
      || Boolean(archived && draft.illustrationModel !== archived.illustrationModel);
    if (changed && !window.confirm('Replace the unsaved draft in this tab?')) return;
    setReview(null);
    setReaderStatus(null);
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

  async function generate(stage: StoryStage | 'bilingual') {
    if (!workspace || !model || busy || active.current) return;
    const newEnglish = stage === 'english' || stage === 'bilingual';
    if (newEnglish && pasted) return;
    if (newEnglish && (draft.title || draft.english || draft.hebrew || draft.hebrewTitle || draft.events || draft.illustrations?.length)
      && !window.confirm('Replace this draft, its translation, event note and page art? Its images will still be in the gallery.')) return;
    if (stage === 'hebrew' && (draft.hebrew || draft.hebrewTitle || draft.events)
      && !window.confirm('Replace the Hebrew translation and event note using the current English?')) return;
    if (stage === 'art' && draft.illustrations?.some(p => p.prompt) && !window.confirm('Replace the page prompts and card selections? Images for matching pages will be kept.')) return;
    const controller = new AbortController();
    active.current = controller; setBusy(stage === 'bilingual' ? 'english' : stage); setFeedback(null); setReaderStatus(null);
    if (stage !== 'art') setReview(null);
    async function ask<T>(step: StoryStage, payload: Record<string, unknown>): Promise<T> {
      const stageReferences = referencesForStage(step, references, draft.briefCards, draft.englishMode);
      if (stageReferences.cards?.some(card => !card.name.trim())) throw new Error('Give each card used for this step a name in Writing references.');
      const response = await fetch('/api/stories/generate', {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: step, model, references: stageReferences, ...payload }),
      });
      if (!response.ok) throw new Error(await response.text() || 'Generation failed.');
      const result: T = await response.json();
      controller.signal.throwIfAborted();
      return result;
    }
    try {
      let title = draft.title, english = draft.english;
      let notes = currentNotes;
      if (newEnglish) {
        ({ title, english } = await ask<Pick<Story, 'title' | 'english'>>('english', { brief: draft.brief, briefCards: draft.briefCards }));
        setDraft(current => ({ ...current, title, english, translatedFrom: '', hebrewTitle: '', hebrew: '', events: '', illustrations: [], glossary: undefined, englishLayout: undefined, translationNotes: undefined }));
      }
      if (stage === 'notes' || (stage === 'hebrew' && pasted && !notes)) {
        setBusy('notes');
        const result = await ask<{ notes: string[] }>('notes', { title, english });
        const prepared = { source: notesSource, text: result.notes.join('\n') };
        notes = prepared;
        setDraft(current => ({ ...current, translationNotes: prepared }));
      }
      if (stage === 'bilingual' || stage === 'hebrew') {
        setBusy('hebrew');
        const translation = await ask<Pick<Story, 'hebrewTitle' | 'hebrew' | 'events'>>('hebrew', {
          title, english, ...(pasted && { englishMode: 'paste', translationNotes: notes?.text }),
        });
        setDraft(current => ({ ...current, ...translation, translatedFrom: englishSource(current) }));
      } else if (stage === 'art') {
        const { pages } = await ask<{ pages: Pick<Illustration, 'page' | 'prompt' | 'cardIds'>[] }>('art', { title, english });
        const sources = visualPages(title, english);
        setDraft(current => ({ ...current, illustrations: pages.map(p => ({
          ...current.illustrations?.find(old => old.page === p.page && old.source === sources[p.page - 1]),
          ...p, source: sources[p.page - 1],
        })) }));
      } else if (stage === 'review') {
        const { notes } = await ask<{ notes: string[] }>('review', { title, english, id: draft.id, hebrewTitle: draft.hebrewTitle, hebrew: draft.hebrew,
          ...(pasted && { englishMode: 'paste', translationNotes: currentNotes?.text }) });
        setReview(notes);
      }
    } catch (e) { if (!controller.signal.aborted) setFeedback({ text: (e as Error).message, error: true }); }
    finally { active.current = null; setBusy(null); }
  }

  async function generateLookups() {
    if (busy || active.current || !model || !exportFile.text || !glossary.words.length) return;
    const controller = new AbortController();
    active.current = controller; setBusy('glossary'); setReaderStatus(null);
    try {
      const plan = finalGlossBatch(glossary);
      const response = await fetch('/api/stories/glossary', {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, mode: 'final', batch: plan.batch, reviewNotes: [...(review || []), ...(currentNotes?.text ? [currentNotes.text] : [])] }),
      });
      if (!response.ok) throw new Error(await response.text() || 'Word lookup generation failed.');
      const answer = readGlossAnswer(plan.batch, await response.json());
      if (!answer) throw new Error('The returned word lookups were incomplete. Try generating them again.');
      controller.signal.throwIfAborted();
      const result = applyGlossAnswer(glossary, plan, answer, 'final');
      if (!completeLookups(result)) throw new Error('Some word lookups are missing. Try generating them again.');
      setDraft(current => ({ ...current, glossary: result }));
    } catch (error) {
      setReaderStatus(controller.signal.aborted ? { text: 'Word generation canceled.' } : { text: (error as Error).message, error: true });
    } finally { active.current = null; setBusy(null); }
  }

  async function saveStory() {
    if (!workspace || !canSave) return;
    const { translatedFrom, ...fields } = draft;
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
      if (added) await persist({ ...workspace, vocabulary }, `Added ${added} ${added === 1 ? 'word' : 'words'} to your workshop vocabulary.`, 'savingReferences');
      else setFeedback({ text: 'These words are already in your workshop vocabulary.', references: true });
    } catch (error) {
      setFeedback({ text: error instanceof SyntaxError ? 'Choose a vocabulary JSON file from the reader.' : (error as Error).message, error: true, references: true });
    }
  }

  async function removeStory() {
    if (!workspace || !archived || !window.confirm('Delete this story and its event note from your library?')) return;
    if (await persist({ ...workspace, stories: workspace.stories.filter(s => s.id !== draft.id) }, 'Story deleted.')) { setDraft(blankDraft()); setReview(null); }
  }

  async function downloadReader() {
    if (busy || active.current || !wordsReady || !exportFile.text) return;
    const controller = new AbortController();
    active.current = controller; setBusy('export'); setReaderStatus(null);
    try {
      const file = await exportIllustratedReader({ ...draft, glossary }, controller.signal);
      controller.signal.throwIfAborted();
      const url = URL.createObjectURL(file.blob), link = document.createElement('a');
      link.href = url; link.download = file.filename; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setReaderStatus({ text: `Exported ${file.filename}.` });
    } catch (error) {
      setReaderStatus(controller.signal.aborted ? { text: 'Export canceled.' } : { text: (error as Error).message, error: true });
    } finally { active.current = null; setBusy(null); }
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
            onChange={e => changeDraft({ illustrationModel: e.target.value })}>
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
          <details className="sm:col-span-2">
            <summary className="cursor-pointer text-sm font-medium">Import reader vocabulary</summary>
            <label className="mt-2 block text-sm">Saved vocabulary JSON from the reader
              <input type="file" accept=".json,application/json" className="mt-1 block max-w-full text-sm" disabled={needsReload}
                onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void importVocabulary(file); }} />
            </label>
          </details>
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
          <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
            <legend className="mb-2 text-sm font-semibold">English source</legend>
            {(['brief', 'paste'] as const).map(mode => <label key={mode} className="flex items-center gap-2 text-sm">
              <input type="radio" name="english-source" className="accent-teal-700" checked={(draft.englishMode || 'brief') === mode}
                onChange={() => changeDraft({ englishMode: mode })} />
              {mode === 'paste' ? 'Paste an existing story' : 'Write from a brief'}
            </label>)}
          </fieldset>
          {!pasted && <>
            <div>
              <label htmlFor="story-brief" className="block text-sm font-medium">Story brief</label>
              <textarea id="story-brief" className={input} rows={2} dir="auto" placeholder="What should happen in this story?" value={draft.brief} onChange={e => changeDraft({ brief: e.target.value })} />
            </div>
            <StoryBriefCards references={references} selection={draft.briefCards} change={briefCards => changeDraft({ briefCards })} />
            <p className="text-sm text-gray-600 dark:text-gray-300">Read the English draft, translate it to Hebrew, then illustrate the pages. Generate word lookups once the story is final.</p>
          </>}
          <div className="grid gap-5 md:grid-cols-2">
            <div className="space-y-3">
              {!pasted && <button type="button" className={primary} disabled={!model || !workspace || needsReload} onClick={() => generate('english')}>
                {busy === 'english' ? 'Drafting English…' : 'Draft English'}</button>}
              <StoryTextFields language="english" draft={draft} change={changeDraft} />
              {pasted && <fieldset className="space-y-2">
                <legend className="text-sm font-medium">English line and page breaks</legend>
                <div className="flex flex-wrap gap-3">
                  <div>
                    <label htmlFor="english-line-length" className="block text-sm">Line length</label>
                    <select id="english-line-length" className={input} value={layout.wordsPerLine}
                      onChange={e => changeDraft({ englishLayout: { ...layout, wordsPerLine: Number(e.target.value) } })}>
                      <option value={0}>Whole sentences</option>
                      {[8, 12, 16].map(n => <option key={n} value={n}>Up to {n} words</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="english-lines-per-page" className="block text-sm">Lines per page</label>
                    <select id="english-lines-per-page" className={input} value={layout.linesPerPage}
                      onChange={e => changeDraft({ englishLayout: { ...layout, linesPerPage: Number(e.target.value) } })}>
                      {[1, 2, 3, 4, 5, 6].map(n => <option key={n}>{n}</option>)}
                    </select>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" className={button} disabled={!draft.english.trim()} onClick={applyLayout}>Apply line breaks</button>
                  {original !== draft.english && <button type="button" className="text-sm underline" onClick={() => changeDraft({ english: original })}>Restore original breaks</button>}
                </div>
                <p className="text-sm text-gray-600 dark:text-gray-300">You can adjust breaks directly in the English text. A blank line starts a new page.</p>
              </fieldset>}
            </div>
            <div className="space-y-3">
              {pasted && <div className="space-y-2">
                <label htmlFor="translation-notes" className="block text-sm font-medium">Translation notes</label>
                <textarea id="translation-notes" className={input} rows={4} value={draft.translationNotes?.text || ''} dir="auto"
                  placeholder="Hebrew spellings, pronunciations and meanings for names or unfamiliar terms"
                  onChange={e => changeDraft({ translationNotes: { source: notesSource, text: e.target.value } })} />
                <button type="button" className={button} disabled={!model || !workspace || !draft.english.trim()}
                  onClick={() => generate('notes')}>{busy === 'notes' ? 'Preparing notes…' : draft.translationNotes ? 'Regenerate translation notes' : 'Generate translation notes'}</button>
                {currentNotes && !currentNotes.text && <p role="status" className="text-sm">No special terms to carry into the translation.</p>}
                {draft.translationNotes && !currentNotes && <p className="text-sm text-amber-800 dark:text-amber-300">
                  These notes are from an earlier version of the English.{' '}
                  <button type="button" className="underline" onClick={() => changeDraft({ translationNotes: { source: notesSource, text: draft.translationNotes!.text } })}>Keep these notes</button>
                </p>}
              </div>}
              <button type="button" className={pasted ? primary : button} disabled={!canTranslate} onClick={() => generate('hebrew')}>
                {busy === 'hebrew' ? 'Translating…' : pasted && !currentNotes ? 'Prepare notes and translate to Hebrew' : 'Translate to Hebrew'}</button>
              <StoryTextFields language="hebrew" draft={draft} change={changeDraft} />
            </div>
          </div>
          {!pasted && <p className="text-sm text-gray-600 dark:text-gray-300">Use one sentence per line and a blank line between pages in both languages.</p>}
          {draft.translatedFrom && draft.translatedFrom !== englishSource(draft) && <p className="text-sm text-amber-800 dark:text-amber-300">
            {pasted ? 'The English or translation notes have changed.' : 'The English has changed.'} Review the Hebrew and event note before saving.
          </p>}
          <details>
            <summary className="cursor-pointer text-sm font-medium">Story notes and writing tools</summary>
            <div className="mt-3 space-y-3">
              <label className="block text-sm font-medium">Event note
                <textarea className={input} rows={2} value={draft.events} dir="auto" placeholder="Who did what, and how did it end? Future drafts use this note." onChange={e => changeDraft({ events: e.target.value })} />
              </label>
              <div className="flex flex-wrap gap-2">
                {!pasted && <button type="button" className={button} disabled={!model || !workspace || needsReload} onClick={() => generate('bilingual')}>Draft both languages</button>}
                <button type="button" className={button} disabled={!canTranslate || !draft.hebrew.trim()} onClick={() => generate('review')}>{busy === 'review' ? 'Reviewing…' : pasted ? 'Review translation' : 'Review language and repetition'}</button>
                <button type="button" className={button} disabled={!draft.english.trim() || !draft.hebrew.trim()} onClick={copy}><Copy size={15} />Copy bilingual text</button>
                {archived && <button type="button" className={button} disabled={needsReload} onClick={removeStory}>Delete story</button>}
              </div>
              {review && <div role="status" className="rounded-lg bg-gray-50 p-3 text-sm dark:bg-gray-900"><h3 className="font-semibold">Editorial review</h3>
                {review.length ? <ul className="mt-1 list-disc space-y-1 pl-5">{review.map((note, i) => <li key={i}>{note}</li>)}</ul> : <p>The reviewer flagged no issues.</p>}</div>}
            </div>
          </details>
          <button type="button" className={button} disabled={!canSave || !workspace || needsReload} onClick={saveStory}>Save story</button>
          {draft.hebrew.trim() && !draft.events.trim() && <p className="text-sm">Add an event note in Story notes to save this story to the library.</p>}
          {draft.hebrew.trim() && exportFile.error && <p className="text-sm text-amber-800 dark:text-amber-300">{exportFile.error}</p>}
        </fieldset>
        {(busy === 'english' || busy === 'notes' || busy === 'hebrew' || busy === 'review' || busy === 'art' || busy === 'images') && <button type="button" className={button + ' mt-3'} onClick={() => active.current?.abort()}>Cancel generation</button>}
        {!feedback?.references && saveFeedback}
      </section>

      <StoryIllustrations story={draft} references={references} images={images} busy={Boolean(busy)} planning={busy === 'art'} model={model} run={runArt}
        update={updatePage} plan={() => generate('art')} stop={() => active.current?.abort()} />
      {draft.hebrew.trim() && <StoryVocabulary ready={wordsReady} wordCount={glossary.words.length} pendingArt={pendingArt}
        alignmentError={exportFile.error} modelAvailable={Boolean(model)} busy={busy === 'glossary' ? 'generating' : busy === 'export' ? 'exporting' : busy ? 'other' : null}
        status={readerStatus} generate={generateLookups} download={downloadReader} stop={() => active.current?.abort()} />}

      <section className={panel}>
        <h2 className="flex items-center gap-2 font-semibold"><BookOpen size={18} />Story library and event log</h2>
        {workspace?.stories.length ? <ul className="mt-3 divide-y divide-gray-200 dark:divide-gray-700">
          {workspace.stories.map(story => <li key={story.id} className="flex items-start justify-between gap-4 py-3">
            <div><h3 className="font-medium">{story.title}</h3><p className="mt-1 whitespace-pre-line text-sm text-gray-600 dark:text-gray-300">{story.events}</p></div>
            <button type="button" className={button} disabled={Boolean(busy)} aria-label={'Open ' + story.title} onClick={() => openDraft({ ...story, brief: story.brief || '', translatedFrom: englishSource(story) })}>Open</button>
          </li>)}
        </ul> : <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{workspace ? 'Save a story to include its event note in future English drafts.' : needsReload ? 'Story library unavailable.' : 'Loading story library…'}</p>}
      </section>
    </div>
  </div>;
}
