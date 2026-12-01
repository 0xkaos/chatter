import { withSession } from '@/lib/with-session';

export const runtime = 'edge';

export const GET = withSession(async (request, userId, env) => {
  const url = new URL(request.url);
  const key = url.searchParams.get('key');

  if (!key?.startsWith(`users/${userId}/images/`)) {
    return new Response('Key required', { status: 400 });
  }

  if (!env.CHATTER_DATA) {
    return new Response('R2 binding not found', { status: 500 });
  }

  const object = await env.CHATTER_DATA.get(key);

  if (!object) {
    return new Response('Image not found', { status: 404 });
  }

  const headers = new Headers();
  headers.set('Content-Type', object.httpMetadata?.contentType || 'image/png');
  headers.set('Cache-Control', 'private, no-store');
  headers.set('etag', object.httpEtag);

  return new Response(object.body as unknown as ReadableStream<Uint8Array>, {
    headers,
  });
});
