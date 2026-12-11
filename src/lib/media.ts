export type MediaKind = 'image' | 'video';
export type MediaProvider = 'OpenAI' | 'xAI' | 'getimg.ai';

export interface MediaModelInfo {
  id: string;
  label?: string;
  kind: MediaKind;
  provider: MediaProvider;
  aspectRatios?: string[];
  resolutions?: string[];
  qualities?: string[];
  pricePerSecondFrom?: number;
  referenceLimit?: number;
}

export const FLUX_MODEL = 'flux-schnell';

export function isSeedream(model: string) {
  return /^seedream-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(model);
}

export function getMediaModelInfo(model: string): MediaModelInfo | null {
  if (model === FLUX_MODEL || isSeedream(model)) {
    return { id: model, label: model === FLUX_MODEL ? 'FLUX.1 Schnell' : undefined, kind: 'image', provider: 'getimg.ai' };
  }
  if (/^grok-imagine-image(?:-|$)/.test(model)) {
    return { id: model, kind: 'image', provider: 'xAI', referenceLimit: 5 };
  }

  const videoRates: Record<string, number> = {
    'grok-imagine-video': 0.05,
    'grok-imagine-video-1.5': 0.08,
    'grok-imagine-video-1.5-lite': 0.02,
  };
  if (Object.hasOwn(videoRates, model)) {
    return {
      id: model, kind: 'video', provider: 'xAI', pricePerSecondFrom: videoRates[model],
      resolutions: model === 'grok-imagine-video' ? ['480p', '720p'] : ['480p', '720p', '1080p'],
    };
  }

  if (/^(?:gpt-image-|dall-e-)/.test(model) && !/-\d{4}-\d{2}-\d{2}$/.test(model)) {
    if (model.startsWith('dall-e-')) {
      const third = model === 'dall-e-3';
      return { id: model, kind: 'image', provider: 'OpenAI', aspectRatios: third ? ['1:1', '7:4', '4:7'] : ['1:1'], qualities: third ? ['standard', 'hd'] : [] };
    }
    return { id: model, kind: 'image', provider: 'OpenAI', referenceLimit: 16, aspectRatios: ['1:1', '3:2', '2:3'], qualities: ['low', 'medium', 'high'] };
  }

  if (/^sora-2(?:-pro)?$/.test(model)) {
    return { id: model, kind: 'video', provider: 'OpenAI' };
  }
  return null;
}

export function isSafeMediaJobId(id: string) {
  return /^[A-Za-z0-9_-]{1,200}$/.test(id);
}
