import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AgentAnswer } from '../src/components/AgentAnswer';

test('renders Markdown structure alongside provider citations and web activity', () => {
  const url = 'https://example.org/changelog';
  const content = [
    '## Recent updates', '', '---', '', '- **Workers**', '  - Use `temporal`.',
    '', `Read the changelog.([[1]](${url}))`,
    '', '| Change | Date |', '| --- | --- |', '| Runtime | Monday |',
  ].join('\n');
  const html = renderToStaticMarkup(createElement(AgentAnswer, { message: {
    id: 'answer-1', role: 'assistant', content,
    annotations: [
      { type: 'lookup', id: 'search-1', status: 'completed', detail: 'Workers changelog' },
      { type: 'source', url, title: 'Official changelog' },
    ],
  } }));
  assert.match(html, /<h2>Recent updates<\/h2>/);
  assert.match(html, /<hr\s*\/?>/);
  assert.match(html, /<li>\s*<strong>Workers<\/strong>\s*<ul>\s*<li>Use <code>temporal<\/code>\./);
  assert.match(html, /<a href="https:\/\/example.org\/changelog"[^>]*>\[1\]<\/a>/);
  assert.match(html, /<table>/);
  assert.match(html, /Web activity \(1\)/);
  assert.match(html, />Official changelog<\/a>/);
});

test('keeps HTML and fenced examples inert and only links to remote images', () => {
  const content = [
    '<button>Example</button>', '', '```html', '<button>**literal**</button>', '```', '',
    '![Chart](https://example.org/chart.png)', '', '[Example](data:text/plain,placeholder)',
  ].join('\n');
  const html = renderToStaticMarkup(createElement(AgentAnswer, { message: {
    id: 'answer-2', role: 'assistant', content,
  } }));
  assert.match(html, /<pre><code[^>]*>&lt;button&gt;\*\*literal\*\*&lt;\/button&gt;/);
  assert.match(html, /<a href="https:\/\/example.org\/chart.png"[^>]*>Chart<\/a>/);
  assert.doesNotMatch(html, /<button|<img|href="data:/);
});
