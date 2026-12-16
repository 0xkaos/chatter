export const defaultEnglishLayout = { wordsPerLine: 12, linesPerPage: 3 };

export function normalizedWording(text: string) {
  return text.trim().replace(/\s+/gu, ' ');
}

function isAbbreviation(word: string) {
  return /^(?:Mr|Mrs|Ms|Dr|St|Sr|Jr|Prof|Rev|(?:[a-z]\.)*[a-z])\.$/i.test(word.replace(/^[“‘"'(]+/u, ''));
}

function endsSentence(word: string, next: string) {
  if (!/[.!?…][”’"')\]]*$/u.test(word)) return false;
  if (isAbbreviation(word)) return false;
  // Keep a speech tag on the same line as the quotation it follows.
  return !(/[”’"']$/u.test(word) && /^[a-z]/.test(next));
}

function phraseBreak(words: string[], start: number, target: number) {
  const end = Math.min(start + target, words.length - 2);
  const earliest = start + Math.floor(target / 2);
  for (let i = end; i >= earliest; i--) {
    if (/[,;:—–][”’"')\]]*$/u.test(words[i - 1].trimEnd()) || /^(?:and|but|or|when|while|because)\b/i.test(words[i])) return i;
  }
  return isAbbreviation(words[end - 1].trimEnd()) ? end - 1 : end;
}

// Tokens carry their following spaces so reflow changes only the whitespace at breaks.
export function formatEnglishLayout(text: string, { wordsPerLine, linesPerPage }: typeof defaultEnglishLayout) {
  const lines: string[] = [];
  const paragraphs = text.trim().replace(/\r\n?/g, '\n').split(/\n(?:[^\S\n]*\n)+/u);
  for (const paragraph of paragraphs) {
    const words = paragraph.replace(/[^\S\n]*\n[^\S\n]*/gu, ' ').match(/\S+\s*/gu) || [];
    let start = 0;
    for (let i = 0; i < words.length; i++) {
      if (i + 1 < words.length && !endsSentence(words[i].trimEnd(), words[i + 1])) continue;
      const sentence = words.slice(start, i + 1);
      let from = 0;
      while (wordsPerLine >= 4 && sentence.length - from > wordsPerLine) {
        const to = phraseBreak(sentence, from, wordsPerLine);
        lines.push(sentence.slice(from, to).join('').trimEnd());
        from = to;
      }
      lines.push(sentence.slice(from).join('').trimEnd());
      start = i + 1;
    }
  }
  return lines.map((line, i) => (i === 0 ? '' : i % linesPerPage === 0 ? '\n\n' : '\n') + line).join('');
}
