'use client';

import type { BriefCards, StoryReferences } from '@/lib/stories';

export function StoryBriefCards({ references, selection, change }: {
  references: StoryReferences; selection?: BriefCards; change: (selection?: BriefCards) => void;
}) {
  return <div className="grid gap-2 empty:hidden sm:grid-cols-2">
    {(['characters', 'scenes'] as const).map(group => {
      const kind = group === 'characters' ? 'character' : 'scene';
      const label = group === 'characters' ? 'Characters' : 'Scenes';
      const cards = (references.cards || []).filter(card => card.kind === kind && card.name.trim());
      const hasNotes = Boolean(references[group].trim());
      const choice = selection?.[group];
      if (!cards.length && !hasNotes && !choice) return null;

      const selectedIds = new Set(choice?.ids);
      const selected = cards.filter(card => selectedIds.has(card.id));
      const notesChecked = hasNotes && Boolean(choice?.includeNotes);
      const names = selected.map(card => card.name);
      if (notesChecked) names.push('General notes');
      const defaultLabel = group === 'scenes' ? 'From story brief' : 'Writer’s choice';
      const emptyLabel = group === 'characters' && choice ? 'None' : defaultLabel;
      const summary = names.length > 2 ? names.length + ' selected' : names.join(', ') || emptyLabel;
      function update(value?: BriefCards[typeof group]) {
        const useBrief = group === 'scenes' && !value?.ids.length && !value?.includeNotes;
        const next = { ...selection, [group]: useBrief ? undefined : value };
        change(next.characters || next.scenes ? next : undefined);
      }
      return <details key={group} className="min-w-0 self-start rounded-lg border border-gray-200 px-3 text-sm dark:border-gray-600">
        <summary className="cursor-pointer py-2 font-medium">{label}{' '}
          <span className="ml-2 break-words font-normal text-gray-600 dark:text-gray-300">{summary}</span>
        </summary>
        <fieldset aria-label={label + ' for this brief'} className="space-y-2 border-t py-2 dark:border-gray-600">
          <p className="text-xs">{group === 'scenes' ? 'Choose a saved setting to use in the English draft.' : 'Check the characters to feature in the English draft.'}</p>
          <div className="flex flex-wrap gap-x-4 text-xs">
            <button type="button" className="py-1 underline" onClick={() => update()}>{group === 'scenes' ? 'Use story brief' : 'Writer’s choice'}</button>
            <button type="button" className="py-1 underline" onClick={() => update({ ids: cards.map(c => c.id), includeNotes: hasNotes })}>Select all</button>
            {group === 'characters' && <button type="button" className="py-1 underline" onClick={() => update({ ids: [], includeNotes: false })}>None</button>}
          </div>
          <div className="max-h-56 space-y-1 overflow-y-auto">
            {cards.map(card => <label key={card.id} className="flex items-baseline gap-2 py-1">
              <input type="checkbox" className="accent-teal-700" checked={selectedIds.has(card.id)} onChange={e => {
                const ids = cards.filter(c => c.id === card.id ? e.target.checked : selectedIds.has(c.id)).map(c => c.id);
                update({ ids, includeNotes: notesChecked });
              }} />{card.name}
            </label>)}
            {hasNotes && <label className="flex items-baseline gap-2 py-1">
              <input type="checkbox" className="accent-teal-700" checked={notesChecked}
                onChange={e => update({ ids: selected.map(c => c.id), includeNotes: e.target.checked })} />General {kind} notes
            </label>}
          </div>
        </fieldset>
      </details>;
    })}
  </div>;
}
