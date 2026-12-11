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

Open **Stories** and choose a writing model. Under **Writing references**, set the reading level, niqqud and vocabulary guidance in the system prompt. Add individual character and scene cards or paste a group into the corresponding text box and choose **Import character headings** or **Import scene headings**. For example:

```text
# Tamar
She likes to mend things. She asks before touching someone else's tools.
Visual: Short dark curls, a rust-colored coat and a canvas tool bag.

# Noam
Tamar's neighbor. He keeps a small notebook of bird sightings.
```

Importing a matching name updates its writing notes. The optional final `Visual:` section sets its visual details. Omitting it keeps the existing details, and re-importing preserves the selected image. You can also leave notes in the original text boxes. **Save references** keeps the cards, style and earlier story notes in your account’s R2 workspace.

Enter a brief and choose **Draft both languages** for an English draft followed by a Hebrew translation. For a separate English editing pass use **Draft English**, edit, then **Translate edited English**. **Review language and repetition** checks the current bilingual draft against the saved event log and returns editorial suggestions. Edit the sentences and proposed event note, then use **Save story** to add them to the library. Future drafts receive the approved titles and event notes. The current draft survives a refresh in the same tab.

### Illustrating a story

1. Choose an **Illustration model** with room for the style sample and the characters or settings that will appear together. Under **Writing references**, upload a watercolor style sample, choose one from the gallery, or generate one. Give recurring cards short visual details such as a coat color or the shape of a courtyard gate. Upload, choose or generate a reference image for each card that needs to look consistent. Save references once you like them.
2. Choose **Plan page prompts** after editing the English. The plan includes a cover and one illustration per text page. Expand a page to edit its composition, change which cards appear, or inspect the full request. The request includes the same style sample and just the reference images for the selected cards.
3. Illustrate a representative page first. If the character or style needs adjustment, edit its reference before choosing **Illustrate missing pages**. The batch runs in page order and keeps completed pages if it stops. You can regenerate one page, choose a previous image from the gallery, or upload your own. **Save story** keeps the page selections and illustration model with the bilingual text. Image files are stored in your private R2 gallery.
4. **Download illustrated reader** produces an offline HTML book with paired Hebrew and English, embedded artwork, and print styles for saving as PDF. You can proof a book with partial artwork, or download a text-only reader before illustrating it.

The selector shows the reference capacity reported for each Seedream model. The workshop also supports GPT Image and Grok image edits for supported models returned by your configured accounts. The Worker reads the selected private R2 images and sends their contents with the prompt. Reference uploads accept PNG, JPEG and WebP up to 10 MiB each, with a combined request limit of 18 MiB. [getimg.ai model catalog](https://docs.getimg.ai/guides/models) · [getimg.ai image generation](https://docs.getimg.ai/guides/generate-images) · [OpenAI image edits](https://developers.openai.com/api/reference/resources/images/methods/edit) · [Grok multi-image editing](https://docs.grok.com/developers/model-capabilities/images/multi-image-editing)

### Publishing to the existing reader

After editing the translation, open **Word lookups**. The workshop starts with the 92 pointed forms from the reader’s bundled vocabulary and learns additional defaults when you **Save story**. Use **Download saved vocabulary** on the reader’s owner-only **Add a story** page and **Import reader vocabulary** in the workshop library to bring in words from earlier uploads.

Use **Review finished story** once you are happy with the bilingual text. It sends the title and every sentence in reading order in a single request. The model can use the rest of the plot to choose the right pronunciation and meaning for each occurrence. It receives each existing default once and returns a definition for each missing form plus any exceptions. A final pass can revise earlier automatic suggestions and preserves occurrence readings you have edited. The workshop records when the current text has had a whole-story review.

For a cheaper check while drafting, **Fill word lookups** sends only sentences with missing or uncertain targets. Straightforward matches such as a name in the English sentence can be reused locally. Identical bilingual contexts are grouped and completed batches survive a retry. Attached prefixes and different vowel points keep their own entries.

Select a word to edit its default or use **Edit this occurrence** for a different reading on one tap. Changing one occurrence flags that spelling for contextual checks in new sentences. When an article or construct phrase changes the meaning, it can have its own gloss even if the same spelling appears twice in the sentence. Check the fields before saving.

Choose **Download illustrated reader**, or **Download reader HTML** for a text-only story. The HTML works offline, including the finished word lookups. In the Alephbetical library, open **Add a story** and select this HTML to review and publish. The importer reads the word defaults, sentence-specific exceptions, bilingual pairs and embedded images. An incomplete proof can still be exported and its missing entries completed in the uploader. **Export reader text** downloads the bilingual text separately. [Alephbetical story library](https://stories.alephbetical.com/)

## Checks and Cloudflare build

```sh
npm test
npm run lint
npx tsc --noEmit
npm run pages:build
```
