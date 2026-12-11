import { FLUX_MODEL, isSeedream, type MediaModelInfo } from './media';
import { saveGeneratedImage, type ProviderImage } from './image-storage';

export async function listSeedreamModels(key: string): Promise<MediaModelInfo[]> {
  const response = await fetch('https://api.getimg.ai/v2/models?type=image', {
    headers: { Authorization: `Bearer ${key}` },
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`getimg.ai model discovery failed (${response.status})`);
  const models: {
    id: string; name: string; type: string; status: string;
    supported_aspect_ratios: string[]; supported_resolutions: string[];
    supported_references?: { reference_image?: number };
  }[] = await response.json();
  return models.filter(m => m.type === 'image' && isSeedream(m.id) && m.status !== 'retired').map(m => ({
    id: m.id, label: m.name, provider: 'getimg.ai', kind: 'image',
    aspectRatios: m.supported_aspect_ratios, resolutions: m.supported_resolutions,
    referenceLimit: m.supported_references?.reference_image ?? 0,
  }));
}

interface GetimgRequest {
  model: string;
  prompt: string;
  width?: number;
  height?: number;
  steps?: number;
  aspectRatio?: string;
  resolution?: string;
}

export async function generateGetimg(body: GetimgRequest, env: CloudflareEnv, userId: string, signal: AbortSignal) {
  const { model, prompt } = body;
  const flux = model === FLUX_MODEL;
  const key = flux ? env.GETIMG_API_KEY || process.env.GETIMG_API_KEY : env.GETIMG_V2_API_KEY || process.env.GETIMG_V2_API_KEY;
  if (!key) return new Response(`Configure ${flux ? 'GETIMG_API_KEY' : 'GETIMG_V2_API_KEY'} for this model`, { status: 503 });
  if (!env.CHATTER_DATA) return new Response('Image storage is unavailable', { status: 503 });

  const { width = 1024, height = 1024, steps = 4 } = body;
  if (flux && (![width, height].every(n => Number.isInteger(n) && n >= 256 && n <= 1024 && n % 64 === 0)
    || !Number.isInteger(steps) || steps < 1 || steps > 8)) {
    return new Response('Invalid FLUX dimensions or step count', { status: 400 });
  }

  const response = await fetch(flux ? 'https://api.getimg.ai/v1/flux-schnell/text-to-image' : 'https://api.getimg.ai/v2/images/generations', {
    method: 'POST', signal,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(flux
      ? { prompt, width, height, steps, output_format: 'png', response_format: 'b64' }
      : { model, prompt, aspect_ratio: body.aspectRatio || undefined, resolution: body.resolution || undefined }),
  });
  if (!response.ok) {
    return new Response(`getimg.ai generation failed (${response.status}): ${await response.text()}`, { status: response.status });
  }
  const data = await response.json() as { image?: string; data?: ProviderImage[] };
  return saveGeneratedImage(env.CHATTER_DATA, userId, { model, prompt, provider: 'getimg.ai' },
    flux ? { b64_json: data.image } : data.data?.[0], signal);
}
