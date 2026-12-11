import { imageFormat, saveGeneratedImage, type ProviderImage } from './image-storage';
import { getMediaModelInfo, isSeedream } from './media';
import { Buffer } from 'node:buffer';

export const referenceByteLimit = 10 * 1024 * 1024;

export async function generateWithReferences(
  model: string, prompt: string, ids: string[], ratio: string, env: CloudflareEnv, user: string, signal: AbortSignal,
) {
  const bucket = env.CHATTER_DATA;
  if (!bucket) return new Response('Image storage is unavailable.', { status: 503 });
  const info = getMediaModelInfo(model);
  const seedream = isSeedream(model);
  const xai = info?.provider === 'xAI';
  if (!info || info.kind !== 'image' || !(seedream || info.referenceLimit)) return new Response('Choose an image model that accepts references.', { status: 400 });
  if (!ids.length || ids.length > (info.referenceLimit ?? 20) || new Set(ids).size !== ids.length ||
      !ids.every(id => typeof id === 'string' && id.startsWith(`users/${user}/images/`))) {
    return new Response('Invalid reference images or too many references for this model.', { status: 400 });
  }
  const key = seedream ? env.GETIMG_V2_API_KEY || process.env.GETIMG_V2_API_KEY : xai ? env.XAI_API_KEY || process.env.XAI_API_KEY : env.OPENAI_API_KEY || process.env.OPENAI_API_KEY;
  if (!key) return new Response('The selected image provider is not configured.', { status: 503 });
  const headers = new Headers({ Authorization: `Bearer ${key}` });
  const form = new FormData();
  const images = [];
  let size = 0;
  for (const id of ids) {
    const file = await bucket.get(id);
    if (!file) return new Response('A reference image is missing from your gallery. Choose another image.', { status: 404 });
    size += file.size;
    if (file.size > referenceByteLimit || size > 18 * 1024 * 1024) return new Response('Use smaller reference images (10 MiB each, 18 MiB combined).', { status: 413 });
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const format = imageFormat(bytes);
    if (!format) return new Response('References must be PNG, JPEG or WebP.', { status: 400 });
    const mime = 'image/' + format;
    if (seedream || xai) images.push({ url: `data:${mime};base64,${Buffer.from(buffer).toString('base64')}`, ...(xai && { type: 'image_url' }) });
    else form.append('image[]', new Blob([buffer], { type: mime }), `reference-${form.getAll('image[]').length + 1}.${format}`);
  }

  let endpoint: string, body: BodyInit;
  if (seedream || xai) {
    headers.set('Content-Type', 'application/json');
    endpoint = seedream ? 'https://api.getimg.ai/v2/images/generations' : 'https://api.x.ai/v1/images/edits';
    body = JSON.stringify({ model, prompt, aspect_ratio: ratio, ...(xai && images.length === 1 ? { image: images[0] } : { images }) });
  } else {
    endpoint = 'https://api.openai.com/v1/images/edits';
    form.set('model', model); form.set('prompt', prompt); form.set('output_format', 'jpeg');
    form.set('size', ratio === '3:2' ? '1536x1024' : ratio === '2:3' ? '1024x1536' : '1024x1024');
    body = form;
  }
  const response = await fetch(endpoint, { method: 'POST', headers, body, signal });
  if (!response.ok) return new Response(`${info.provider} could not illustrate this page (HTTP ${response.status}). Check the model and its reference limits.`, { status: response.status });
  const result = await response.json() as { data?: ProviderImage[] };
  return saveGeneratedImage(bucket, user, { model, prompt, provider: info.provider }, result.data?.[0], signal);
}
