'use client';

import { Download } from 'lucide-react';
import { button, panel, primary } from './story-controls';

export function StoryVocabulary({ ready, wordCount, pendingArt, alignmentError, modelAvailable, busy, status, generate, download, stop }: {
  ready: boolean; wordCount: number; pendingArt: number[]; alignmentError?: string; modelAvailable: boolean;
  busy: 'generating' | 'exporting' | 'other' | null; status: { text: string; error?: boolean } | null;
  generate: () => void; download: () => void; stop: () => void;
}) {
  const running = busy === 'generating' || busy === 'exporting';
  return <section className={panel}>
    <h2 className="font-semibold">Word lookups and export</h2>
    <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
      {alignmentError || (ready ? `Ready to export. Lookups cover ${wordCount} Hebrew word ${wordCount === 1 ? 'form' : 'forms'}.`
        : 'Generate transliterations and English meanings from the finished bilingual story.')}
    </p>
    {!alignmentError && !ready && !modelAvailable && <p className="mt-1 text-sm">Select a writing model to generate the lookups.</p>}
    {pendingArt.length > 0 && <p className="mt-1 text-sm">{pendingArt.length === 1 ? 'Page' : 'Pages'} {pendingArt.join(', ')} will export as text only until the planned artwork is ready.</p>}
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className={ready ? button : primary} disabled={Boolean(busy) || Boolean(alignmentError) || !modelAvailable || !wordCount}
        onClick={generate}>{busy === 'generating' ? 'Generating word lookups…' : ready ? 'Regenerate word lookups' : 'Generate word lookups'}</button>
      <button type="button" className={ready ? primary : button} disabled={Boolean(busy) || Boolean(alignmentError) || !ready}
        onClick={download}><Download size={15} />{busy === 'exporting' ? 'Preparing HTML…' : 'Export reader HTML'}</button>
      {running && <button type="button" className={button} onClick={stop}>Cancel</button>}
    </div>
    {status && <p role={status.error ? 'alert' : 'status'} className={'mt-2 text-sm ' + (status.error ? 'text-red-700 dark:text-red-300' : '')}>{status.text}</p>}
  </section>;
}
