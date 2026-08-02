export type MediaKind = 'image' | 'video';
export type MediaProvider = 'OpenAI' | 'xAI';

export interface MediaModelInfo {
  id: string;
  kind: MediaKind;
  provider: MediaProvider;
}

export function getMediaModelInfo(model: string): MediaModelInfo | null {
  if (/^grok-imagine-image(?:-|$)/.test(model)) {
    return { id: model, kind: 'image', provider: 'xAI' };
  }

  // grok-imagine-video-1.5 currently requires an input image. This workspace
  // intentionally exposes prompt-only generation models.
  if (model === 'grok-imagine-video') {
    return { id: model, kind: 'video', provider: 'xAI' };
  }

  if (/^(?:gpt-image-|dall-e-)/.test(model) && !/-\d{4}-\d{2}-\d{2}$/.test(model)) {
    return { id: model, kind: 'image', provider: 'OpenAI' };
  }

  if (/^sora-2(?:-pro)?$/.test(model)) {
    return { id: model, kind: 'video', provider: 'OpenAI' };
  }

  return null;
}

export function isSafeMediaJobId(id: string) {
  return /^[A-Za-z0-9_-]{1,200}$/.test(id);
}
