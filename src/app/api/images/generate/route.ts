import { withSession } from '@/lib/with-session';
import { generateGetimg } from '@/lib/getimg';
import { FLUX_MODEL } from '@/lib/media';

export const runtime = 'edge';

// Compatibility with the original image generator.
export const POST = withSession(async (request, userId, env) => {
  const body = await request.json().catch(() => null) as { prompt: string; width?: number; height?: number; steps?: number } | null;
  if (typeof body?.prompt !== 'string' || !body.prompt.trim()) return new Response('Missing prompt', { status: 400 });
  return generateGetimg({ ...body, model: FLUX_MODEL }, env, userId, request.signal);
});
