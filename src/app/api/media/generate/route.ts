import { withSession } from '@/lib/with-session';
import { generateGetimg } from '@/lib/getimg';
import { saveGeneratedImage, type ProviderImage } from '@/lib/image-storage';
import { FLUX_MODEL, getMediaModelInfo } from '@/lib/media';
import { generateWithReferences } from '@/lib/reference-images';

export const runtime = 'edge';

interface GenerateRequest {
  model?: string;
  prompt?: string;
  aspectRatio?: string;
  resolution?: string;
  quality?: string;
  duration?: number;
  referenceIds?: string[];
}

async function getUpstreamError(response: Response) {
  const text = await response.text();
  try {
    const data = JSON.parse(text);
    return data.error?.message || data.error || data.message || text;
  } catch {
    return text;
  }
}

function openAIImageSize(aspectRatio: string, model: string) {
  if (model === 'dall-e-2') return '1024x1024';
  if (model === 'dall-e-3') {
    if (aspectRatio === '1:1') return '1024x1024';
    return ['4:7', '9:16', '3:4'].includes(aspectRatio) ? '1024x1792' : '1792x1024';
  }
  if (aspectRatio === '9:16' || aspectRatio === '3:4' || aspectRatio === '2:3') return '1024x1536';
  if (aspectRatio === '16:9' || aspectRatio === '4:3' || aspectRatio === '3:2') return '1536x1024';
  return '1024x1024';
}

function openAIVideoSize(aspectRatio: string) {
  return aspectRatio === '9:16' ? '720x1280' : '1280x720';
}

export const POST = withSession(async (request, userId, env) => {
  const body = await request.json().catch(() => null) as GenerateRequest | null;
  if (typeof body?.model !== 'string' || typeof body.prompt !== 'string') return new Response('Model and prompt are required', { status: 400 });
  const model = body.model?.trim() || '';
  const prompt = body.prompt?.trim() || '';
  const modelInfo = getMediaModelInfo(model);

  if (!modelInfo) return new Response('Unsupported media model', { status: 400 });
  if (!prompt) return new Response('Prompt is required', { status: 400 });
  if (model !== FLUX_MODEL && prompt.length > 4000) return new Response('Prompt is too long', { status: 400 });
  if (modelInfo.provider === 'xAI' && modelInfo.kind === 'image' && prompt.length > 1024) {
    return new Response('xAI image prompts are limited to 1024 characters', { status: 400 });
  }
  if (body.referenceIds !== undefined && !Array.isArray(body.referenceIds)) return new Response('Invalid reference images', { status: 400 });
  if (body.referenceIds?.length) return generateWithReferences(model, prompt, body.referenceIds, body.aspectRatio || '1:1', env, userId, request.signal);

  if (modelInfo.provider === 'getimg.ai') {
    return generateGetimg({ ...body, prompt, model }, env, userId, request.signal);
  }

  const apiKey = modelInfo.provider === 'xAI'
    ? process.env.XAI_API_KEY || env.XAI_API_KEY
    : process.env.OPENAI_API_KEY || env.OPENAI_API_KEY;

  if (!apiKey) return new Response(`${modelInfo.provider} is not configured`, { status: 500 });

  const aspectRatio = body.aspectRatio || '1:1';

  if (modelInfo.kind === 'image') {
    if (!env.CHATTER_DATA) return new Response('Image storage is unavailable', { status: 503 });
    const isXAI = modelInfo.provider === 'xAI';
    const response = await fetch(
      isXAI ? 'https://api.x.ai/v1/images/generations' : 'https://api.openai.com/v1/images/generations',
      {
        method: 'POST', signal: request.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(isXAI ? {
          model,
          prompt,
          n: 1,
          response_format: 'url',
          aspect_ratio: aspectRatio,
          resolution: body.resolution === '2k' ? '2k' : '1k',
        } : {
          model,
          prompt,
          n: 1,
          ...(model.startsWith('dall-e-') ? { response_format: 'url' } : { output_format: 'jpeg' }),
          size: openAIImageSize(aspectRatio, model),
          quality: modelInfo.qualities?.includes(body.quality || '') ? body.quality : undefined,
        }),
      },
    );

    if (!response.ok) {
      const error = await getUpstreamError(response);
      return new Response(`${modelInfo.provider} image generation failed: ${error}`, { status: response.status });
    }

    const data = await response.json() as { data?: ProviderImage[] };
    return saveGeneratedImage(env.CHATTER_DATA, userId, { model, prompt, provider: modelInfo.provider },
      data.data?.[0], request.signal);
  }

  const duration = Math.max(1, Math.min(15, Math.round(body.duration || 5)));

  if (modelInfo.provider === 'xAI') {
    const response = await fetch('https://api.x.ai/v1/videos/generations', {
      method: 'POST', signal: request.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        prompt,
        duration,
        aspect_ratio: aspectRatio,
        resolution: modelInfo.resolutions?.includes(body.resolution || '') ? body.resolution : '480p',
      }),
    });

    if (!response.ok) {
      const error = await getUpstreamError(response);
      return new Response(`xAI video generation failed: ${error}`, { status: response.status });
    }

    const data = await response.json() as { request_id?: string };
    if (!data.request_id) return new Response('xAI returned no video job ID', { status: 502 });
    return Response.json({ kind: 'video', provider: 'xAI', model, requestId: data.request_id });
  }

  const formData = new FormData();
  formData.set('model', model);
  formData.set('prompt', prompt);
  formData.set('seconds', ['4', '8', '12'].includes(String(duration)) ? String(duration) : '4');
  formData.set('size', openAIVideoSize(aspectRatio));

  const response = await fetch('https://api.openai.com/v1/videos', {
    method: 'POST', signal: request.signal,
    headers: { Authorization: `Bearer ${apiKey}` },
    body: formData,
  });

  if (!response.ok) {
    const error = await getUpstreamError(response);
    return new Response(`OpenAI video generation failed: ${error}`, { status: response.status });
  }

  const data = await response.json() as { id?: string };
  if (!data.id) return new Response('OpenAI returned no video job ID', { status: 502 });
  return Response.json({ kind: 'video', provider: 'OpenAI', model, requestId: data.id });
});
