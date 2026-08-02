import { getRequestContext } from '@cloudflare/next-on-pages';
import { isSafeMediaJobId, MediaProvider } from '@/lib/media';

export const runtime = 'edge';

export async function GET(request: Request) {
  const { env } = getRequestContext();
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';
  const provider = url.searchParams.get('provider') as MediaProvider | null;

  if (!isSafeMediaJobId(id)) return new Response('Invalid job ID', { status: 400 });
  if (provider !== 'xAI' && provider !== 'OpenAI') return new Response('Invalid provider', { status: 400 });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const apiKey = provider === 'xAI'
    ? process.env.XAI_API_KEY || (env as any).XAI_API_KEY
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    : process.env.OPENAI_API_KEY || (env as any).OPENAI_API_KEY;

  if (!apiKey) return new Response(`${provider} is not configured`, { status: 500 });

  const response = await fetch(
    provider === 'xAI'
      ? `https://api.x.ai/v1/videos/${encodeURIComponent(id)}`
      : `https://api.openai.com/v1/videos/${encodeURIComponent(id)}`,
    { headers: { Authorization: `Bearer ${apiKey}` } },
  );

  if (!response.ok) {
    return new Response(`${provider} video status failed: ${await response.text()}`, { status: response.status });
  }

  if (provider === 'xAI') {
    const data = await response.json() as {
      status?: string;
      progress?: number;
      video?: { url?: string; duration?: number; respect_moderation?: boolean };
    };
    const status = data.status === 'done'
      ? 'completed'
      : data.status === 'failed' || data.status === 'expired'
        ? 'failed'
        : 'pending';

    return Response.json({
      status,
      progress: data.progress || 0,
      url: status === 'completed' ? data.video?.url : undefined,
      duration: data.video?.duration,
      error: status === 'failed' ? `Video job ${data.status}` : undefined,
    });
  }

  const data = await response.json() as {
    status?: string;
    progress?: number;
    error?: { message?: string };
  };
  const status = data.status === 'completed'
    ? 'completed'
    : data.status === 'failed'
      ? 'failed'
      : 'pending';

  return Response.json({
    status,
    progress: data.progress || 0,
    url: status === 'completed'
      ? `/api/media/content?provider=OpenAI&id=${encodeURIComponent(id)}`
      : undefined,
    error: data.error?.message,
  });
}
