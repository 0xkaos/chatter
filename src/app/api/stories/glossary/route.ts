import { z } from 'zod';
import { chatProvider } from '@/lib/chat-provider';
import { batchSchema, ready, validateGlossAnswer, wordKey } from '@/lib/story-glossary';
import { withSession } from '@/lib/with-session';
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';

export const runtime = 'edge';

const requestSchema = z.object({
  model: z.string().trim().min(1), mode: z.enum(['final', 'targeted']).default('targeted'), batch: batchSchema,
  reviewNotes: z.array(z.string()).optional(),
});
const instruction = [
  'Annotate Modern Hebrew for an English-speaking beginner. Each line contains its paired English and Hebrew and targets [tokenIndex, formIndex]. All indices start at zero. Only annotate targets.',
  'For each form with a missing field, return one reusable default [formIndex, transliteration, English meaning]. Preserve any supplied field. Reflect the exact vowels, prefixes, gender and inflection. Use readable Israeli pronunciation, kh for ח/כֿ, ts for צ, and a plain English gloss; for names use e.g. "Itai (a name)".',
  'Check each targeted occurrence against its whole sentence and translation, including idioms, construct phrases and homographs. When the default fits, omit the occurrence from the answer. Where the meaning OR pronunciation differs, give [lineIndex, tokenIndex, transliteration, English meaning] in exceptions. In a phrase explain this word’s contribution briefly. Ordinary paraphrases do not require a new gloss.',
  'Return only JSON {"defaults":[],"exceptions":[]}. Each missing form needs exactly one default. Complete known forms never need a new default.',
].join(' ');

export const POST = withSession(async (request, _user, env) => {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response('Select a writing model and supply aligned sentence targets.', { status: 400 });
  const { model, mode, batch, reviewNotes } = parsed.data;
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
    const task = mode === 'final' ? instruction + ' This is the entire finished story in reading order. Resolve each target using prior and later pages, speakers, character names and the plot. Use any relevant review notes as clues and define the text as written. Preserve fixed editorial readings [tokenIndex, transliteration, English meaning].' : instruction;
    const context = {
      forms: batch.forms.map((form, id) => ({ id, ...form })),
      lines: batch.lines.map((line, id) => ({ id, ...line })),
      missingFormIds: batch.forms.flatMap((form, id) => ready(form) ? [] : [id]),
      ...(reviewNotes?.length && { reviewNotes }),
    };
    const messages: ChatCompletionMessageParam[] = [{ role: 'system', content: task }, { role: 'user', content: JSON.stringify(context) }];
    for (let attempt = 0; attempt < 2; attempt++) {
      request.signal.throwIfAborted();
      const result = await provider.client.chat.completions.create({ model: provider.modelId, messages }, { signal: request.signal });
      const raw = result.choices[0]?.message.content?.trim() || '';
      let value: unknown;
      try { value = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/gi, '')); } catch { /* The model gets one correction for malformed JSON as well. */ }
      const validation = validateGlossAnswer(batch, value);
      if ('answer' in validation) return Response.json(validation.answer);
      if (attempt === 0) messages.push({ role: 'assistant', content: raw }, { role: 'user', content: validation.error + ' Return the complete corrected JSON.' });
    }
  } catch {
    return new Response('The writing model could not generate the word lookups. Try again.', { status: 502 });
  }
  return new Response('The model returned incomplete word lookups after a correction. Try generating them again.', { status: 502 });
});
