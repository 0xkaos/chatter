import { readerExport, type Story } from './stories';
import { visualPages } from './story-art';
import { completeLookups, storyGlossary, wordKey } from './story-glossary';

function escape(text: string) {
  return text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function pendingIllustrationPages(story: Pick<Story, 'title' | 'english' | 'illustrations'>) {
  const pages = visualPages(story.title, story.english);
  return (story.illustrations || []).filter(art => art.page <= pages.length && (art.prompt.trim() || art.imageId)
    && (!art.imageId || art.source !== pages[art.page - 1])).map(art => art.page);
}

export async function exportIllustratedReader(story: Story, signal: AbortSignal) {
  const content = readerExport(story);
  if (!content.text) throw new Error(content.error);
  const english = visualPages(story.title, story.english);
  const hebrew = visualPages(story.hebrewTitle, story.hebrew);
  const glossary = storyGlossary(story);
  if (!completeLookups(glossary)) throw new Error('Generate word lookups before exporting the reader.');
  const defaults = new Map(glossary.words.map(w => [w.word, w]));
  const lines = new Map(glossary.lines.map(l => [l.page + '/' + l.line, l]));
  const popovers = new Map<string, { id: string; markup: string }>();
  function hebrewRow(text: string, page: number, sentence: number) {
    const line = lines.get(page + '/' + sentence);
    return text.trim().split(/\s+/u).map((token, at) => {
      const word = wordKey(token);
      const use = line?.uses.find(u => u.at === at);
      const entry = use || defaults.get(word);
      if (!entry) return escape(token);
      const key = JSON.stringify([word, entry.reading, entry.en]);
      if (!popovers.has(key)) {
        const id = 'lookup-' + popovers.size;
        popovers.set(key, { id, markup: `<aside id="${id}" popover aria-label="Word lookup"><b lang="he" dir="rtl">${escape(word)}</b><p>${escape(entry.reading)}</p><p>${escape(entry.en)}</p><button type="button" popovertarget="${id}" popovertargetaction="hide">Close</button></aside>` });
      }
      const override = use ? ` data-word-index="${at}" data-reading="${escape(use.reading)}" data-en="${escape(use.en)}"` : '';
      return `<button type="button" class="word" popovertarget="${popovers.get(key)!.id}"${override}>${escape(token)}</button>`;
    }).join(' ');
  }
  const sections = [];
  for (let n = 0; n < english.length; n++) {
    const art = story.illustrations?.find(p => p.page === n + 1 && p.source === english[n]);
    let img = '';
    if (art?.imageId) {
      const response = await fetch('/api/images/view?key=' + encodeURIComponent(art.imageId), { signal });
      if (!response.ok) throw new Error(`Could not download the illustration for page ${n + 1}.`);
      const blob = await response.blob();
      if (!['image/png','image/jpeg','image/webp'].includes(blob.type)) throw new Error('Unsupported illustration format.');
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not embed the illustration.'));
        reader.readAsDataURL(blob);
      });
      img = `<img src="${url}" alt="">`;
    }
    const lines = n === 0 ? [english[n]] : english[n].split('\n');
    const translated = n === 0 ? [hebrew[n]] : hebrew[n].split('\n');
    const rows = lines.map((en, index) => `<div class="pair"><p lang="he" dir="rtl">${hebrewRow(translated[index], n + 1, index + 1)}</p><p lang="en">${escape(en)}</p></div>`).join('');
    sections.push(`<section aria-label="Page ${n + 1}">${img}${rows}<footer>${n + 1}/${english.length}</footer></section>`);
  }
  const entries = [...defaults.values()].map(({ word, reading, en }) => ({ word, reading, en }));
  const embedded = JSON.stringify(entries).replace(/</g, '\\u003c');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(story.title)}</title><style>
  * { box-sizing: border-box }
  body { margin: 0; background: #f1eee6; color: #27251e; font-family: Georgia, serif }
  section { max-width: 48rem; margin: 2rem auto; background: #fffdf7; padding: clamp(1.3rem, 5vw, 3.5rem); break-after: page }
  section:last-child { break-after: auto }
  img { width: 100%; max-height: 48vh; object-fit: contain }
  .pair { padding: .6rem 0; break-inside: avoid }
  .pair p { margin: .2rem 0; line-height: 1.55 }
  .pair [lang=he] { font-size: 1.9rem }
  .pair [lang=en] { font-size: 1.13rem; color: #504c41 }
  .word { display: inline; font: inherit; color: inherit; border: 0; padding: 0; background: none; cursor: pointer }
  .word:hover, .word:focus-visible { text-decoration: underline }
  aside[popover] { max-width: min(24rem, 85vw); padding: 1.25rem; border: 1px solid #827e73; border-radius: .5rem; color: #27251e; background: #fffdf7 }
  aside b { font-size: 1.7rem } aside p { margin: .5rem 0 }
  footer { text-align: center; margin-top: 1rem; color: #605b50 }
  @page { margin: 14mm }
  @media print {
    body { background: white }
    section { margin: 0; padding: 0; max-width: none }
    img { max-height: 42vh }
    aside[popover] { display: none }
  }
  </style></head><body>${sections.join('')}${[...popovers.values()].map(p => p.markup).join('')}<script id="story-glossary" type="application/json">${embedded}</script></body></html>`;
  return { filename: content.filename.replace(/\.txt$/, '.html'), blob: new Blob([html], { type: 'text/html;charset=utf-8' }) };
}
