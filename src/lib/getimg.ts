import { FLUX_MODEL, isSeedream, type MediaModelInfo } from './media';

export async function listSeedreamModels(key: string): Promise<MediaModelInfo[]> {
  const response = await fetch('https://api.getimg.ai/v2/models?type=image', {
    headers: { Authorization: `Bearer ${key}` },
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`getimg.ai model discovery failed (${response.status})`);
  const models: {
    id: string; name: string; type: string; status: string;
    supported_aspect_ratios: string[]; supported_resolutions: string[];
  }[] = await response.json();
  return models.filter(m => m.type === 'image' && isSeedream(m.id) && m.status !== 'retired').map(m => ({
    id: m.id, label: m.name, provider: 'getimg.ai', kind: 'image',
    aspectRatios: m.supported_aspect_ratios, resolutions: m.supported_resolutions,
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
  if (flux && !env.CHATTER_DATA) return new Response('Image storage is unavailable', { status: 503 });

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
  if (!flux) {
    const data = await response.json() as { data?: { url?: string }[] };
    const url = data.data?.[0]?.url;
    if (!url || !url.startsWith('https://')) return new Response('getimg.ai returned no image URL', { status: 502 });
    return Response.json({ kind: 'image', provider: 'getimg.ai', model, url });
  }

  const { image } = await response.json() as { image?: string };
  if (!image) return new Response('getimg.ai returned no image', { status: 502 });
  const bytes = Uint8Array.from(atob(image), c => c.charCodeAt(0));
  const createdAt = Date.now();
  const id = `users/${userId}/images/${createdAt}_${crypto.randomUUID()}.png`;
  // R2 custom metadata has a 2 KiB limit, including keys.
  const storedPrompt = new TextDecoder().decode(new TextEncoder().encode(prompt).slice(0, 1800));
  await env.CHATTER_DATA!.put(id, bytes, {
    httpMetadata: { contentType: 'image/png' }, customMetadata: { prompt: storedPrompt },
  });
  return Response.json({
    kind: 'image', provider: 'getimg.ai', model, id, createdAt, prompt,
    url: `/api/images/view?key=${encodeURIComponent(id)}`,
  });
}
