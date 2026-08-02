import { getRequestContext } from '@cloudflare/next-on-pages';
import { getMediaModelInfo } from '@/lib/media';

export const runtime = 'edge';

interface GenerateRequest {
  model?: string;
  prompt?: string;
  aspectRatio?: string;
  resolution?: string;
  quality?: string;
  duration?: number;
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

function openAIImageSize(aspectRatio: string) {
  if (aspectRatio === '9:16' || aspectRatio === '3:4' || aspectRatio === '2:3') return '1024x1536';
  if (aspectRatio === '16:9' || aspectRatio === '4:3' || aspectRatio === '3:2') return '1536x1024';
  return '1024x1024';
}

function openAIVideoSize(aspectRatio: string) {
  return aspectRatio === '9:16' ? '720x1280' : '1280x720';
}

export async function POST(request: Request) {
  const { env } = getRequestContext();
  const body = await request.json() as GenerateRequest;
  const model = body.model?.trim() || '';
  const prompt = body.prompt?.trim() || '';
  const modelInfo = getMediaModelInfo(model);

  if (!modelInfo) return new Response('Unsupported media model', { status: 400 });
  if (!prompt) return new Response('Prompt is required', { status: 400 });
  if (prompt.length > 4000) return new Response('Prompt is too long', { status: 400 });
  if (modelInfo.provider === 'xAI' && modelInfo.kind === 'image' && prompt.length > 1024) {
    return new Response('xAI image prompts are limited to 1024 characters', { status: 400 });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const apiKey = modelInfo.provider === 'xAI'
    ? process.env.XAI_API_KEY || (env as any).XAI_API_KEY
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    : process.env.OPENAI_API_KEY || (env as any).OPENAI_API_KEY;

  if (!apiKey) return new Response(`${modelInfo.provider} is not configured`, { status: 500 });

  const aspectRatio = body.aspectRatio || '1:1';

  if (modelInfo.kind === 'image') {
    const isXAI = modelInfo.provider === 'xAI';
    const response = await fetch(
      isXAI ? 'https://api.x.ai/v1/images/generations' : 'https://api.openai.com/v1/images/generations',
      {
        method: 'POST',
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
          output_format: 'jpeg',
          size: openAIImageSize(aspectRatio),
          quality: ['low', 'medium', 'high'].includes(body.quality || '') ? body.quality : 'medium',
        }),
      },
    );

    if (!response.ok) {
      const error = await getUpstreamError(response);
      return new Response(`${modelInfo.provider} image generation failed: ${error}`, { status: response.status });
    }

    const data = await response.json() as {
      data?: Array<{ url?: string; b64_json?: string }>;
      output_format?: string;
    };
    const image = data.data?.[0];
    const url = image?.url || (image?.b64_json
      ? `data:image/${data.output_format || 'jpeg'};base64,${image.b64_json}`
      : '');

    if (!url) return new Response('The provider returned no image', { status: 502 });
    return Response.json({ kind: 'image', provider: modelInfo.provider, model, url });
  }

  const duration = Math.max(1, Math.min(15, Math.round(body.duration || 5)));

  if (modelInfo.provider === 'xAI') {
    const response = await fetch('https://api.x.ai/v1/videos/generations', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        prompt,
        duration,
        aspect_ratio: aspectRatio,
        resolution: body.resolution === '720p' ? '720p' : '480p',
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
    method: 'POST',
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
}
