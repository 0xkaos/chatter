import { imageFormat, storeImageBytes } from '@/lib/image-storage';
import { referenceByteLimit } from '@/lib/reference-images';
import { withSession } from '@/lib/with-session';

export const runtime = 'edge';

export const POST = withSession(async (request, user, env) => {
  if (!env.CHATTER_DATA) return new Response('Image storage is unavailable.', { status: 503 });
  const size = Number(request.headers.get('Content-Length'));
  if (size > referenceByteLimit) return new Response('Choose an image under 10 MiB.', { status: 413 });
  // Read bounded chunks even when the client omits the length.
  const reader = request.body?.getReader();
  if (!reader) return new Response('Choose a reference image.', { status: 400 });
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > referenceByteLimit) { await reader.cancel(); return new Response('Choose an image under 10 MiB.', { status: 413 }); }
    chunks.push(new Uint8Array(value));
  }
  const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
  if (!imageFormat(bytes)) return new Response('Choose a PNG, JPEG or WebP reference.', { status: 400 });
  const label = new URL(request.url).searchParams.get('name')?.trim() || 'Reference image';
  return storeImageBytes(env.CHATTER_DATA, user, { provider: 'Upload', model: 'Reference image', prompt: label }, bytes);
});
