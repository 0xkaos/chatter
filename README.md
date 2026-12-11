# Chatter

Chatter is a private chat and media workspace built with Next.js on Cloudflare Pages. Edge routes handle provider requests. R2 stores conversations, generated images, settings, and prompt snippets.

## Run locally

Use Node 20.19 or later. Create an ignored `.dev.vars` file containing `AUTH_ADMIN=username:password` and the provider keys you want to use. To configure more accounts, set `AUTH_USERS` to a comma-separated list of `username:password` entries. Use strong passwords.

```sh
npm ci
npm run dev
```

Open [the local workspace](http://localhost:3000) and sign in. Wrangler supplies a local R2 bucket for development. Provider calls use the configured accounts and can incur charges. On Cloudflare, configure the same secrets and the `CHATTER_DATA` R2 binding in `wrangler.toml`. The login creates a signed, HTTP-only session valid for seven days. Existing users sign in once after upgrading.

## Chat and web lookup

Configure `OPENAI_API_KEY`, `XAI_API_KEY`, or the private Hugging Face endpoint with `HF_TOKEN` and optional `HF_ENDPOINT_URL`. Plain chat supports streaming, image and PDF attachments, custom system prompts, editing, and regeneration.

Select a web-search-capable OpenAI or Grok model and turn on **Web lookup**. For example, ask “Find the latest Cloudflare Workers release and link to its changelog.” Expand **Web activity** to inspect the model’s searches. The answer and its source links are saved with the conversation.

The Worker starts a Responses API run with the selected model and its hosted web search tool. The provider can refine a search or open a result before answering. The Worker translates tool events and citations into the existing chat stream, forwards cancellation, and enforces a two-minute deadline. The OpenAI request allows three tool calls. The xAI request allows three tool turns, which may contain parallel searches. Search uses the selected provider’s existing key. [OpenAI web search](https://developers.openai.com/api/docs/guides/tools-web-search) · [xAI web search](https://docs.x.ai/developers/tools/web-search)

## Media Studio

The model selector groups available image and video models. Generation settings follow the selected model. Images from every model are saved alongside older FLUX generations in the signed-in user’s R2 gallery. Videos stay available during the session. Download them before reloading or before the provider URL expires.

| Credential | Models | Output |
| --- | --- | --- |
| `GETIMG_API_KEY` | FLUX.1 Schnell on the original getimg.ai v1 endpoint | Saved to the user’s R2 gallery |
| `GETIMG_V2_API_KEY` | Seedream variants returned by the getimg.ai v2 image catalog, with each model’s supported sizes | Saved to the user’s R2 gallery |
| `OPENAI_API_KEY`, `XAI_API_KEY` | Supported prompt-to-image and prompt-to-video models discovered from each account | Images saved to R2. Session preview with polling for video. |

getimg.ai requires a v2 key for Seedream. Keep the existing FLUX key and add the v2 key alongside it. [getimg.ai authentication](https://docs.getimg.ai/guides/authentication) · [Model discovery](https://docs.getimg.ai/guides/models)

## Hebrew story workshop

Open **Stories** and choose a writing model. Under **Writing references**, edit the system prompt, paste character and scene cards, and add earlier stories or plot notes. **Save references** keeps them in your account’s R2 workspace. The default asks for beginner Modern Hebrew with niqqud.

Enter a story brief and choose **Draft English**, or paste your own draft. Edit the English title and sentences, then choose **Translate edited English**. Both languages and the proposed event note are editable. **Save story** archives the full bilingual story in R2. Future English drafts receive the saved titles and event notes along with your references. Open a library entry to revise its text or change what the next draft remembers. Work in progress survives a refresh in the same browser tab.

**Copy bilingual text** gives you the English followed by the Hebrew. **Export reader text** downloads a UTF-8 file for the Alephbetical Hebrew story library’s `content/<slug>.txt`. Page 1 pairs the titles. In the body, a blank line starts a page and each line pairs one Hebrew sentence with its English sentence. The reader’s illustrated publishing process also requires the corresponding PDF, attribution, word lookups and a book entry in its build script.

## Checks and Cloudflare build

```sh
npm test
npm run lint
npx tsc --noEmit
npm run pages:build
```
