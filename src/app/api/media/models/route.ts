import { getRequestContext } from '@cloudflare/next-on-pages';
import { getMediaModelInfo, MediaModelInfo } from '@/lib/media';

export const runtime = 'edge';

interface ProviderModel {
  id: string;
}

async function listProviderModels(url: string, apiKey: string) {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });

  if (!response.ok) {
    throw new Error(`Model discovery failed with ${response.status}`);
  }

  const data = await response.json() as { data?: ProviderModel[] };
  return data.data || [];
}

export async function GET() {
  const { env } = getRequestContext();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const openaiKey = process.env.OPENAI_API_KEY || (env as any).OPENAI_API_KEY;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const xaiKey = process.env.XAI_API_KEY || (env as any).XAI_API_KEY;

  const models: MediaModelInfo[] = [];

  const requests = [
    openaiKey
      ? listProviderModels('https://api.openai.com/v1/models', openaiKey)
          .then(items => items.forEach(item => {
            const info = getMediaModelInfo(item.id);
            if (info?.provider === 'OpenAI') models.push(info);
          }))
          .catch(error => console.error('Failed to discover OpenAI media models', error))
      : Promise.resolve(),
    xaiKey
      ? listProviderModels('https://api.x.ai/v1/models', xaiKey)
          .then(items => items.forEach(item => {
            const info = getMediaModelInfo(item.id);
            if (info?.provider === 'xAI') models.push(info);
          }))
          .catch(error => console.error('Failed to discover xAI media models', error))
      : Promise.resolve(),
  ];

  await Promise.all(requests);

  return Response.json(models.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'image' ? -1 : 1;
    if (a.provider !== b.provider) return a.provider.localeCompare(b.provider);
    return b.id.localeCompare(a.id, undefined, { numeric: true });
  }));
}
