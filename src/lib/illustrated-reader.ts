import { readerExport, type Story } from './stories';
import { visualPages } from './story-art';

function escape(text: string) {
  return text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export async function exportIllustratedReader(story: Story, signal: AbortSignal) {
  const content = readerExport(story);
  if (!content.text) throw new Error(content.error);
  const english = visualPages(story.title, story.english);
  const hebrew = visualPages(story.hebrewTitle, story.hebrew);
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
    const rows = lines.map((en, index) => `<div class="pair"><p lang="he" dir="rtl">${escape(translated[index])}</p><p lang="en">${escape(en)}</p></div>`).join('');
    sections.push(`<section aria-label="Page ${n + 1}">${img}${rows}<footer>${n + 1}/${english.length}</footer></section>`);
  }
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
  footer { text-align: center; margin-top: 1rem; color: #605b50 }
  @page { margin: 14mm }
  @media print {
    body { background: white }
    section { margin: 0; padding: 0; max-width: none }
    img { max-height: 42vh }
  }
  </style></head><body>${sections.join('')}</body></html>`;
  return { filename: content.filename.replace(/\.txt$/, '.html'), blob: new Blob([html], { type: 'text/html;charset=utf-8' }) };
}
