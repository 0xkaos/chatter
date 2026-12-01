import type { Message } from 'ai';
import { Globe } from 'lucide-react';
import React, { type ComponentProps } from 'react';
import Markdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { webUrl } from '@/lib/web-lookup';

function MarkdownLink({ href, children, node, ...props }: ComponentProps<'a'> & ExtraProps) {
  if (href?.startsWith('#')) return <a href={href} {...props}>{children}</a>;
  const url = webUrl(href);
  return url ? <a href={url} target="_blank" rel="noopener noreferrer" {...props}>{children}</a> : <>{children}</>;
}

const markdownComponents: Components = {
  a: MarkdownLink,
  img: ({ src, alt }) => <MarkdownLink href={src}>{alt || 'Image'}</MarkdownLink>,
  table: ({ children }) => <div className="overflow-x-auto"><table>{children}</table></div>,
};

export const AgentAnswer = React.memo(function AgentAnswer({ message }: { message: Message }) {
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
    <div className="chat-markdown">
      <Markdown remarkPlugins={[remarkGfm]} remarkRehypeOptions={{ clobberPrefix: `answer-${message.id}-` }} components={markdownComponents}>
        {message.content}
      </Markdown>
    </div>
    {sources.size > 0 && <div className="mt-3 border-t border-gray-300 pt-2 text-sm dark:border-gray-600">
      <p className="mb-1 text-xs font-medium">Sources</p>
      <ul className="space-y-1">{Array.from(sources, ([url, title]) =>
        <li key={url}><a href={url} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline dark:text-blue-300">{title}</a></li>)}</ul>
    </div>}
  </>;
});
