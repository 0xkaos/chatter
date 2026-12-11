import { emptyWorkspace, newWorkspaceVersion, storyVersionHeader, storyWorkspaceKey, workspaceSchema } from '@/lib/stories';
import { withSession } from '@/lib/with-session';
import type { Headers as WorkerHeaders } from '@cloudflare/workers-types/2023-07-01';

export const runtime = 'edge';

export const GET = withSession(async (_request, user, env) => {
  if (!env.CHATTER_DATA) return new Response('Story storage is unavailable.', { status: 503 });
  const stored = await env.CHATTER_DATA.get(storyWorkspaceKey(user));
  if (!stored) return Response.json(emptyWorkspace, { headers: { [storyVersionHeader]: newWorkspaceVersion } });
  return new Response(stored.body as unknown as ReadableStream, {
    headers: { 'Content-Type': 'application/json', ETag: stored.httpEtag, [storyVersionHeader]: stored.httpEtag },
  });
});

export const PUT = withSession(async (request, user, env) => {
  if (!env.CHATTER_DATA) return new Response('Story storage is unavailable.', { status: 503 });
  const version = request.headers.get('If-Match');
  if (!version && request.headers.get('If-None-Match') !== '*') return new Response('Load the workspace before saving.', { status: 428 });
  const parsed = workspaceSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response('A saved story needs a title, both languages and an event note.', { status: 400 });
  const condition = new Headers(version ? { 'If-Match': version } : { 'If-None-Match': '*' });
  const stored = await env.CHATTER_DATA.put(storyWorkspaceKey(user), JSON.stringify(parsed.data), {
    onlyIf: condition as unknown as WorkerHeaders,
    httpMetadata: { contentType: 'application/json' },
  });
  if (!stored) return new Response('A newer version was saved in another tab. Reload the saved workspace before saving again.', { status: 412 });
  return new Response(null, { status: 204, headers: { ETag: stored.httpEtag, [storyVersionHeader]: stored.httpEtag } });
});
