import OpenAI from 'openai';
import { chatProvider } from '@/lib/chat-provider';
import { readStoryOutput, storyMessages, storyRequest, storyWorkspaceKey, type StoryWorkspace } from '@/lib/stories';
import { withSession } from '@/lib/with-session';

export const runtime = 'edge';

export const POST = withSession(async (request, user, env) => {
  const parsed = storyRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response('The story request is incomplete.', { status: 400 });
  const input = parsed.data;
  const provider = chatProvider(input.model, env);
  if (!provider) return new Response('The selected model provider is not configured.', { status: 503 });
  let library: StoryWorkspace['stories'] = [];
  if (input.stage === 'english' || (input.stage === 'review' && input.englishMode !== 'paste')) {
    if (!env.CHATTER_DATA) return new Response('The story event log is unavailable.', { status: 503 });
    try {
      const file = await env.CHATTER_DATA.get(storyWorkspaceKey(user));
      if (file) library = (await file.json<StoryWorkspace>()).stories;
    } catch {
      return new Response('Could not load the story event log.', { status: 503 });
    }
  }
  try {
    const result = await provider.client.chat.completions.create({
      model: provider.modelId, messages: storyMessages(input, library),
    }, { signal: request.signal });
    const output = readStoryOutput(input.stage, result.choices[0]?.message.content || '', input);
    if (!output && input.stage === 'hebrew' && input.englishMode === 'paste') {
      return new Response('The model did not return a complete translation matching the English pages and lines. Your draft was kept. Try translating again.', { status: 502 });
    }
    if (!output && input.stage === 'notes') return new Response('The model did not return translation notes. Try again or enter your own notes.', { status: 502 });
    if (!output) return new Response('The model returned an incomplete draft. Try again or edit the story manually.', { status: 502 });
    return Response.json(output);
  } catch (error) {
    const status = error instanceof OpenAI.APIError && error.status ? error.status : 502;
    return new Response(`Story generation failed (${status}). Check the selected model and the size of the supplied context.`, { status });
  }
});
