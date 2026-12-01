export function supportsWebLookup(model: string) {
  // Hosted search requires a Responses-capable model with the web search tool.
  return /^(grok-[4-9]|gpt-4o(?:-|$)|gpt-4\.1(?:-|$)|gpt-[5-9])/.test(model)
    && !/(nano|multi-agent|chat-latest|search|codex|audio|realtime|image|instruct|transcri|tts)/.test(model);
}

export function webUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch { /* Ignore malformed provider links. */ }
}

export type LookupAnnotation =
  | { type: 'lookup'; id: string; status: string; detail: string }
  | { type: 'source'; url: string; title: string };
