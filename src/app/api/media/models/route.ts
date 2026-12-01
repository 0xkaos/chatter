import { withSession } from '@/lib/with-session';
import { listSeedreamModels } from '@/lib/getimg';
import { FLUX_MODEL, getMediaModelInfo, MediaModelInfo } from '@/lib/media';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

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

export const GET = withSession(async (request, userId, env) => {
  const openaiKey = process.env.OPENAI_API_KEY || env.OPENAI_API_KEY;
  const xaiKey = process.env.XAI_API_KEY || env.XAI_API_KEY;

  const models: MediaModelInfo[] = [];

  if (env.GETIMG_API_KEY || process.env.GETIMG_API_KEY) models.push(getMediaModelInfo(FLUX_MODEL)!);
  const seedreamKey = env.GETIMG_V2_API_KEY || process.env.GETIMG_V2_API_KEY;
  let notice = !seedreamKey && (env.GETIMG_API_KEY || process.env.GETIMG_API_KEY)
    ? 'To add Seedream, configure GETIMG_V2_API_KEY with a getimg.ai v2 key.' : '';
  const requests = [
    seedreamKey
      ? listSeedreamModels(seedreamKey).then(items => models.push(...items))
          .catch(error => {
            console.error('Failed to discover Seedream models', error);
            notice = 'Could not load Seedream models. Check the getimg.ai v2 key and reload.';
          })
      : Promise.resolve(),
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
  }), { headers: notice ? { 'X-Media-Notice': notice } : {} });
});
