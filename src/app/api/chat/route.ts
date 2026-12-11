import { OpenAIStream, StreamingTextResponse, type Message } from 'ai';
import OpenAI from 'openai';
import { withSession } from '@/lib/with-session';
import { chatProvider } from '@/lib/chat-provider';
import { runWebAgent } from '@/lib/web-agent';
import { supportsWebLookup } from '@/lib/web-lookup';

export const runtime = 'edge';

interface ChatRequest {
  messages: Message[];
  model?: string;
  systemPrompt?: string;
  webLookup?: boolean;
  data?: { images?: string[] };
}

export const POST = withSession(async (req, userId, env) => {
  const body = await req.json().catch(() => null) as ChatRequest | null;
  if (!Array.isArray(body?.messages) || !body.messages.length) return new Response('Messages are required', { status: 400 });
  const { messages, data, systemPrompt, model = 'gpt-4o', webLookup } = body;

  if (typeof model !== 'string' || !messages.every(m => m && typeof m.content === 'string')) {
    return new Response('Invalid model or messages', { status: 400 });
  }
  const provider = chatProvider(model, env);
  if (!provider) return new Response('The selected model provider is not configured', { status: 503 });
  if (webLookup && !supportsWebLookup(model)) return new Response('Choose a web-search-capable OpenAI or Grok model', { status: 400 });

  const { client, modelId } = provider;
  const turns = messages.filter(m => m.role === 'user' || m.role === 'assistant').map(m => {
    const attached = m.experimental_attachments?.filter(a => a.contentType?.startsWith('image/')).map(a => a.url);
    const legacy = (m.data as { images?: string[] } | undefined)?.images;
    const images = attached?.length ? attached : legacy?.length ? legacy : m === messages[messages.length - 1] ? data?.images : undefined;
    return { role: m.role as 'user' | 'assistant', text: m.content, images: m.role === 'user' ? images : undefined };
  });

  try {
    if (webLookup) {
      return await runWebAgent({
        client, model, instructions: systemPrompt, signal: req.signal,
        input: turns.map(m => ({
          role: m.role, content: m.images?.length ? [
            { type: 'input_text', text: m.text },
            ...m.images.map(image_url => ({ type: 'input_image' as const, image_url, detail: 'auto' as const })),
          ] : m.text,
        })),
      });
    }
    const history: OpenAI.Chat.ChatCompletionMessageParam[] = turns.map(m =>
      m.role === 'user' && m.images?.length ? {
        role: 'user', content: [
          { type: 'text', text: m.text },
          ...m.images.map(url => ({ type: 'image_url' as const, image_url: { url } })),
        ],
      } : { role: m.role, content: m.text }
    );
    if (systemPrompt) history.unshift({ role: 'system', content: systemPrompt });
    const response = await client.chat.completions.create({
      model: modelId, stream: true, messages: history,
    }, { signal: req.signal }).asResponse();
    return new StreamingTextResponse(OpenAIStream(response));
  } catch (error) {
    const status = error instanceof OpenAI.APIError && error.status ? error.status : 502;
    return new Response(webLookup
      ? `Web lookup failed (${status}). Check that this model supports web search and the provider account has access.`
      : `Chat request failed (${status}). Check the selected model and provider access.`, { status });
  }
});
