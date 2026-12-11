import { FLUX_MODEL, type MediaProvider } from './media';

export interface ProviderImage {
  b64_json?: string;
  url?: string;
}

export function galleryImage(id: string, metadata: Record<string, string> = {}) {
  const filename = id.slice(id.lastIndexOf('/') + 1);
  return {
    kind: 'image' as const,
    id,
    url: `/api/images/view?key=${encodeURIComponent(id)}`,
    createdAt: parseInt(filename, 10) || 0,
    prompt: metadata.prompt || 'No prompt',
    model: metadata.model || FLUX_MODEL,
    provider: metadata.provider || 'getimg.ai',
  };
}

export function imageFormat(bytes: Uint8Array) {
  const header = String.fromCharCode(...Array.from(bytes.subarray(0, 12)));
  if (header.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (header.startsWith('\xff\xd8\xff')) return 'jpeg';
  if (header.startsWith('RIFF') && header.slice(8) === 'WEBP') return 'webp';
}

export async function saveGeneratedImage(
  bucket: NonNullable<CloudflareEnv['CHATTER_DATA']>,
  userId: string,
  details: { provider: MediaProvider; model: string; prompt: string },
  image: ProviderImage | undefined,
  signal: AbortSignal,
) {
  let bytes: Uint8Array;
  try {
    if (image?.b64_json) {
      const decoded = atob(image.b64_json);
      bytes = new Uint8Array(decoded.length);
      for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
    } else if (image?.url?.startsWith('https://')) {
      const download = await fetch(image.url, { signal });
      if (!download.ok) return new Response(`Image download failed (${download.status})`, { status: 502 });
      bytes = new Uint8Array(await download.arrayBuffer());
    } else {
      return new Response('The provider returned no image', { status: 502 });
    }
  } catch {
    return new Response('Could not read the generated image from the provider', { status: 502 });
  }

  return storeImageBytes(bucket, userId, details, bytes);
}

export async function storeImageBytes(
  bucket: NonNullable<CloudflareEnv['CHATTER_DATA']>, userId: string,
  details: { provider: MediaProvider | 'Upload'; model: string; prompt: string }, bytes: Uint8Array,
) {
  const format = imageFormat(bytes);
  if (!format) return new Response('The provider returned an unsupported image format', { status: 502 });
  const id = `users/${userId}/images/${Date.now()}_${crypto.randomUUID()}.${format === 'jpeg' ? 'jpg' : format}`;
  // Leave room for the model and provider in R2's 2 KiB metadata budget.
  const promptBytes = new Uint8Array(1800);
  const { written } = new TextEncoder().encodeInto(details.prompt, promptBytes);
  const metadata = { ...details, prompt: new TextDecoder().decode(promptBytes.subarray(0, written)) };
  try {
    await bucket.put(id, bytes, { httpMetadata: { contentType: `image/${format}` }, customMetadata: metadata });
  } catch (error) {
    console.error('Failed to save image to R2', error);
    return new Response('The image could not be saved to your gallery', { status: 503 });
  }
  return Response.json({ ...galleryImage(id, metadata), prompt: details.prompt });
}
