import { getRequestContext } from '@cloudflare/next-on-pages';
import { isSafeMediaJobId } from '@/lib/media';

export const runtime = 'edge';

export async function GET(request: Request) {
  const { env } = getRequestContext();
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';

  if (url.searchParams.get('provider') !== 'OpenAI' || !isSafeMediaJobId(id)) {
    return new Response('Invalid video request', { status: 400 });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const apiKey = process.env.OPENAI_API_KEY || (env as any).OPENAI_API_KEY;
  if (!apiKey) return new Response('OpenAI is not configured', { status: 500 });

  const headers = new Headers({ Authorization: `Bearer ${apiKey}` });
  const range = request.headers.get('range');
  if (range) headers.set('Range', range);

  const response = await fetch(`https://api.openai.com/v1/videos/${encodeURIComponent(id)}/content`, { headers });
  if (!response.ok || !response.body) {
    return new Response('Unable to load video content', { status: response.status || 502 });
  }

  const responseHeaders = new Headers();
  for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
    const value = response.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  responseHeaders.set('Cache-Control', 'private, max-age=300');

  return new Response(response.body, {
    status: response.status,
    headers: responseHeaders,
  });
}
