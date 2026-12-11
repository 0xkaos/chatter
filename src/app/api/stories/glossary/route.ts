import { z } from 'zod';
import { chatProvider } from '@/lib/chat-provider';
import { batchSchema, readGlossAnswer, wordKey } from '@/lib/story-glossary';
import { withSession } from '@/lib/with-session';

export const runtime = 'edge';

const requestSchema = z.object({ model: z.string().trim().min(1), mode: z.enum(['final', 'targeted']).default('targeted'), batch: batchSchema });
const instruction = [
  'Annotate Modern Hebrew for an English-speaking beginner. Each line contains its paired English and Hebrew and targets [tokenIndex, formIndex]. All indices start at zero. Only annotate targets.',
  'For each form with a missing field, return one reusable default [formIndex, transliteration, English meaning]. Preserve any supplied field. Reflect the exact vowels, prefixes, gender and inflection. Use readable Israeli pronunciation, kh for ח/כֿ, ts for צ, and a plain English gloss; for names use e.g. "Itai (a name)".',
  'Check each targeted occurrence against its whole sentence and translation, including idioms, construct phrases and homographs. When the default fits, omit the occurrence from the answer. Where the meaning OR pronunciation differs, give [lineIndex, tokenIndex, transliteration, English meaning] in exceptions. In a phrase explain this word’s contribution briefly. Ordinary paraphrases do not require a new gloss.',
  'Return only JSON {"defaults":[],"exceptions":[]}. Each missing form needs exactly one default. Complete known forms never need a new default.',
].join(' ');

export const POST = withSession(async (request, _user, env) => {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response('Select a writing model and supply aligned sentence targets.', { status: 400 });
  const { model, mode, batch } = parsed.data;
  if (mode === 'targeted' && batch.lines.length > 12) return new Response('Send up to twelve distinct sentences per targeted batch.', { status: 400 });
  for (const line of batch.lines) {
    const tokens = line.he.split(' ').map(wordKey);
    if (line.targets.some(([at, id]) => !batch.forms[id] || tokens[at] !== batch.forms[id].word)) {
      return new Response('A word no longer matches its sentence. Refresh the word lookups.', { status: 400 });
    }
  }
  const provider = chatProvider(model, env);
  if (!provider) return new Response('The writing model is unavailable.', { status: 503 });
  try {
    const task = mode === 'final' ? instruction + ' This is the entire finished story in reading order. Read it through first. Use prior and later pages, the speaker, named characters and the plot to resolve each target. Items in fixed are the editor’s readings [tokenIndex, transliteration, English meaning]; preserve them.' : instruction;
    const result = await provider.client.chat.completions.create({
      model: provider.modelId, messages: [{ role: 'system', content: task }, { role: 'user', content: JSON.stringify(batch) }],
    }, { signal: request.signal });
    const raw = result.choices[0]?.message.content?.trim() || '';
    const response = readGlossAnswer(batch, JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/gi, '')));
    if (response) return Response.json(response);
  } catch (error) {
    if (!(error instanceof SyntaxError)) return new Response('The writing model could not complete the lookups. Retry to continue from the last completed batch.', { status: 502 });
  }
  return new Response('The model returned incomplete or mismatched lookups. Retry the remaining words or edit their fields.', { status: 502 });
});
