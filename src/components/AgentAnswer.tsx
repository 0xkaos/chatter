import type { Message } from 'ai';
import { Globe } from 'lucide-react';
import { webUrl } from '@/lib/web-lookup';

function linkedText(text: string) {
  return text.split(/(\[(?:\[\d+\]|[^\]\n]+)\]\(https?:\/\/[^\s)]+\))/g).map((part, i) => {
    const match = /^\[(.+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
    const url = webUrl(match?.[2]);
    return match && url ? <a key={i} href={url} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline dark:text-blue-300">{match[1]}</a> : part;
  });
}

export function AgentAnswer({ message }: { message: Message }) {
  const steps = new Map<string, { detail: string; status: string }>();
  const sources = new Map<string, string>();
  for (const note of message.annotations || []) {
    if (!note || typeof note !== 'object' || Array.isArray(note)) continue;
    if (note.type === 'lookup' && typeof note.id === 'string' && typeof note.status === 'string') {
      steps.set(note.id, { detail: typeof note.detail === 'string' ? note.detail : '', status: note.status });
    } else if (note.type === 'source') {
      const url = webUrl(note.url);
      if (url) sources.set(url, typeof note.title === 'string' ? note.title : new URL(url).hostname);
    }
  }

  return <>
    {steps.size > 0 && <details className="mb-2 text-xs text-gray-600 dark:text-gray-300">
      <summary className="cursor-pointer"><Globe size={13} className="mx-1 inline" />Web activity ({steps.size})</summary>
      <ul className="mt-2 space-y-1 pl-4">{Array.from(steps, ([id, step]) =>
        <li key={id}>{step.detail || 'Web lookup'} · {step.status.replace('_', ' ')}</li>)}</ul>
    </details>}
    <div className="whitespace-pre-wrap">{linkedText(message.content)}</div>
    {sources.size > 0 && <div className="mt-3 border-t border-gray-300 pt-2 text-sm dark:border-gray-600">
      <p className="mb-1 text-xs font-medium">Sources</p>
      <ul className="space-y-1">{Array.from(sources, ([url, title]) =>
        <li key={url}><a href={url} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline dark:text-blue-300">{title}</a></li>)}</ul>
    </div>}
  </>;
}
