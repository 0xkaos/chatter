'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';

export function PromptSnippets({ userId, onInsert }: { userId: string; onInsert: (text: string) => void }) {
  const [snippets, setSnippets] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/images/snippets?userId=' + encodeURIComponent(userId), { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        setSnippets(await response.json());
        setReady(true);
      })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load saved snippets.'); });
    return () => controller.abort();
  }, [userId]);

  async function save(next: string[]) {
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/images/snippets', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId, snippets: next }),
      });
      if (!response.ok) throw new Error();
      setSnippets(next);
      return true;
    } catch {
      setError('Could not save snippets. Try again.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="mt-3 border-t border-gray-200 pt-3 text-sm dark:border-gray-700">
      <summary className="w-fit cursor-pointer font-medium">Prompt snippets</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        {snippets.map((snippet, index) => (
          <div key={index} className="flex max-w-full items-center rounded-lg border px-2 dark:border-gray-600">
            <button type="button" onClick={() => onInsert(snippet)} className="truncate py-2">{snippet}</button>
            <button type="button" disabled={saving} aria-label={`Delete snippet ${snippet}`} className="p-2" onClick={() => save(snippets.filter((_, i) => i !== index))}><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
      <form className="mt-2 flex gap-2" onSubmit={async e => {
        e.preventDefault();
        if (ready && !saving && draft.trim() && await save([...snippets, draft.trim()])) setDraft('');
      }}>
        <input value={draft} disabled={!ready || saving} onChange={e => setDraft(e.target.value)} aria-label="New snippet" placeholder="New snippet…" className="min-w-0 flex-1 rounded-md border bg-transparent px-2 dark:border-gray-600" />
        <button disabled={!ready || saving || !draft.trim()} className="flex items-center gap-1 rounded-md p-2 disabled:opacity-40"><Plus size={16} /> Save</button>
      </form>
      {error && <p role="alert" className="mt-2 text-red-600">{error}</p>}
    </details>
  );
}
