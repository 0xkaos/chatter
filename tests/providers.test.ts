import assert from 'node:assert/strict';
import test from 'node:test';
import OpenAI from 'openai';
import { listSeedreamModels, generateGetimg } from '../src/lib/getimg';
import { runWebAgent } from '../src/lib/web-agent';
import { sessionCookie, sessionUser } from '../src/lib/session';

test('Seedream uses the project catalog, model parameters and v2 credential', async t => {
  const calls: { url: string; key: string | null; payload?: Record<string, unknown> }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, opts: RequestInit) => {
    calls.push({ url, key: new Headers(opts.headers).get('Authorization'), payload: opts.body && JSON.parse(String(opts.body)) });
    return url.includes('/models') ? Response.json([
      { id: 'seedream-4-5', type: 'image', status: 'active', name: 'Seedream 4.5', supported_aspect_ratios: ['2:3'], supported_resolutions: ['2K', '4K'] },
      { id: 'seedream-old', type: 'image', status: 'retired' }, { id: 'other', type: 'image' },
    ]) : Response.json({ status: 'completed', data: [{ url: 'https://example.org/generated' }] });
  });
  const models = await listSeedreamModels('v2-test');
  assert.deepEqual(models, [{ id: 'seedream-4-5', label: 'Seedream 4.5', kind: 'image', provider: 'getimg.ai', aspectRatios: ['2:3'], resolutions: ['2K', '4K'] }]);
  const result = await generateGetimg({ model: models[0].id, prompt: 'landscape', resolution: '4K', aspectRatio: '2:3' },
    { GETIMG_API_KEY: 'legacy-test', GETIMG_V2_API_KEY: 'v2-test' }, 'alice', new AbortController().signal);
  assert.equal(result.status, 200);
  assert.equal(calls[1].url, 'https://api.getimg.ai/v2/images/generations');
  assert.deepEqual(calls[1].payload, { model: 'seedream-4-5', prompt: 'landscape', aspect_ratio: '2:3', resolution: '4K' });
  assert(calls.every(call => call.key === 'Bearer v2-test'));
});

test('FLUX preserves the legacy endpoint, dimensions, and the gallery deletion key', async t => {
  let savedKey = '';
  const bucket = { put: async (key: string) => { savedKey = key; } } as unknown as CloudflareEnv['CHATTER_DATA'];
  t.mock.method(globalThis, 'fetch', async (url: string, opts: RequestInit) => {
    assert.equal(url, 'https://api.getimg.ai/v1/flux-schnell/text-to-image');
    assert.equal(new Headers(opts.headers).get('Authorization'), 'Bearer legacy');
    assert.deepEqual(JSON.parse(String(opts.body)), { prompt: 'clouds', width: 512, height: 768, steps: 3, response_format: 'b64', output_format: 'png' });
    return Response.json({ image: 'AQID' });
  });
  const response = await generateGetimg({ model: 'flux-schnell', prompt: 'clouds', width: 512, height: 768, steps: 3 },
    { GETIMG_API_KEY: 'legacy', CHATTER_DATA: bucket }, 'artist', new AbortController().signal);
  const image = await response.json() as { id: string; url: string };
  assert.match(savedKey, /^users\/artist\/images\/.+\.png$/);
  assert.equal(image.id, savedKey);
  assert.equal(new URL(image.url, 'https://example.org').searchParams.get('key'), savedKey);
});

test('agent translates provider search steps, text, and cited URLs into the chat stream', async () => {
  const url = 'https://www.iana.org/help/example-domains';
  const lookup = { id: 'search1', type: 'web_search_call', status: 'completed', action: { query: 'IANA', sources: [{ url: 'https://example.org/other' }] } };
  const answer = { type: 'message', content: [{ type: 'output_text', text: 'Example Domains.', annotations: [
    { type: 'url_citation', url, title: 'Example Domains' }, { type: 'url_citation', url: 'javascript:bad' },
  ] }] };
  const client = new OpenAI({ apiKey: 'mock', fetch: async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body.tools, [{ type: 'web_search' }]);
    assert.equal(body.max_tool_calls, 3);
    assert.equal(body.store, false);
    const events = [
      { type: 'response.output_item.done', item: lookup },
      { type: 'response.output_text.delta', delta: 'Example Domains.' },
      { type: 'response.completed', response: { output: [lookup, answer] } },
    ];
    return new Response(events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''), { headers: { 'Content-Type': 'text/event-stream' } });
  } });
  const response = await runWebAgent({ client, model: 'gpt-4.1', input: [{ role: 'user', content: 'Look up IANA' }], signal: new AbortController().signal });
  const stream = await response.text();
  assert.match(stream, /0:"Example Domains\."/);
  assert.match(stream, /"detail":"IANA"/);
  assert.match(stream, /"type":"source","url":"https:\/\/www.iana.org/);
  assert.doesNotMatch(stream, /javascript:|example.org\/other|^3:/m);
});

test('signed sessions survive a reload and reject modified cookies', async () => {
  const env = { AUTH_ADMIN: 'artist:sample' };
  const cookie = await sessionCookie(new Request('https://example.org/api/auth'), env, 'artist');
  const request = (value: string) => new Request('https://example.org/api/models', { headers: { cookie: value } });
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  assert.match(cookie, /; Secure$/);
  assert.equal(await sessionUser(request(cookie.split(';')[0]), env), 'artist');
  assert.equal(await sessionUser(request(cookie.replace('chatter_session=', 'chatter_session=tampered')), env), null);
});

test('a web run interrupted before completion reports a stream error', async () => {
  const partial = { type: 'response.output_text.delta', delta: 'Partial answer' };
  const client = new OpenAI({ apiKey: 'mock', fetch: async () =>
    new Response('data: ' + JSON.stringify(partial) + '\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
  });
  const response = await runWebAgent({ client, model: 'grok-4.3', input: [{ role: 'user', content: 'Search' }], signal: new AbortController().signal });
  assert.match(await response.text(), /^3:"The provider could not finish/m);
});

test('canceling a web run aborts the upstream provider request', async () => {
  let providerSignal: AbortSignal | null | undefined;
  const client = new OpenAI({ apiKey: 'mock', fetch: async (_url, init) => {
    providerSignal = init?.signal;
    return new Response(new ReadableStream({
      start(out) { providerSignal?.addEventListener('abort', () => out.error(new DOMException('Aborted', 'AbortError'))); },
    }), { headers: { 'Content-Type': 'text/event-stream' } });
  } });
  const run = await runWebAgent({ client, model: 'grok-4.3', input: [{ role: 'user', content: 'Search' }], signal: new AbortController().signal });
  await run.body!.cancel();
  assert.equal(providerSignal?.aborted, true);
});
