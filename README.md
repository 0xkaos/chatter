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

To use a story you already have, open **Stories → Paste an existing story**, enter the English title and paste the body into **English story**. **Apply line breaks** arranges the same words into reader lines and pages. Choose **Whole sentences** or a word limit for shorter phrases, then choose the number of lines per page. You can move breaks directly in the editor or choose **Restore original breaks**.

Choose **Generate translation notes** to review the model’s suggested Hebrew spellings, pronunciations and meanings for names and unfamiliar terms. Edit the notes, then choose **Translate to Hebrew**. **Prepare notes and translate to Hebrew** runs both steps together. Each Hebrew line pairs with its English source. **Save story** keeps the notes and layout with the bilingual text.

Open **Stories** and choose a writing model. Under **Writing references**, set the reading level, niqqud and vocabulary guidance in the system prompt. Add individual character and scene cards or paste a group into the corresponding text box and choose **Import character headings** or **Import scene headings**. For example:

```text
# Tamar
She likes to mend things. She asks before touching someone else's tools.
Visual: Short dark curls, a rust-colored coat and a canvas tool bag.

# Noam
Tamar's neighbor. He keeps a small notebook of bird sightings.
```

Importing a matching name updates its writing notes. The optional final `Visual:` section sets its visual details. Omitting it keeps the existing details, and re-importing preserves the selected image. You can also leave notes in the original text boxes. **Save references** keeps the cards, style and earlier story notes in your account’s R2 workspace.

To organize an existing object such as a bicycle, open its scene card, choose **Use as prop**, choose its **Home scene**, and **Save references**. Its notes, reference image and selections on earlier pages carry over. For a new object, open the scene and choose **Add prop**. Props can also stay under **Unassigned props**, including after their home scene is removed.

Describe the action and setting in **Story brief**, for example “Tamar and Ron look for a quiet seat on the bus.” **Scenes** defaults to **From story brief**. To use a particular saved setting, check its card. The writer receives its name and writing notes. You can also check **General scene notes**. **Characters** defaults to **Writer’s choice** and lets you feature particular characters or choose **None**. **Save story** keeps the brief and its choices.

Choose **Draft English**, read it, then choose **Translate to Hebrew** and read the translation. Both texts stay editable and the draft survives a refresh in the same tab. If you want a second opinion, open **Story notes and writing tools** and choose **Review language and repetition**. It checks the bilingual draft against the saved event log. You can also edit the proposed event note there.

### Illustrating a story

Once the story is written, you can add scene and prop cards for places or objects that recur across its pages. Their visual details and reference images guide the illustrations. Plan the page prompts with the new cards or select them directly under **Cards on this page**.

1. Choose an **Illustration model** with room for the style sample and the characters or settings that will appear together. Under **Writing references**, upload a style sample, choose one from the gallery, or edit the full **Style sample prompt** and choose **Generate style sample**. The suggestion uses your **Illustration style**. A selected style image also guides generation. Give recurring cards short visual details such as a coat color or the shape of a courtyard gate. Upload, choose or generate a reference image for each card that needs to look consistent. **Save references** keeps the cards, sample prompt and selected images.
2. Choose **Plan page prompts** after editing the English. The plan includes a cover and one illustration per text page. Under **Cards on this page**, expand **Characters** for the cast or expand a scene name for its props. Check each scene or prop you want to appear. A bicycle filed under the courtyard can appear on a school page by itself. The full request shows the style sample and reference images for your selections.
3. Illustrate a representative page first. If the character or style needs adjustment, edit its reference before choosing **Illustrate missing pages**. The batch runs in page order and keeps completed pages if it stops. You can regenerate one page, choose a previous image from the gallery, or upload your own. **Save story** keeps the page selections and illustration model with the bilingual text. Image files are stored in your private R2 gallery.

The selector shows the reference capacity reported for each Seedream model. The workshop also supports GPT Image and Grok image edits for supported models returned by your configured accounts. The Worker reads the selected private R2 images and sends their contents with the prompt. Reference uploads accept PNG, JPEG and WebP up to 10 MiB each, with a combined request limit of 18 MiB. [getimg.ai model catalog](https://docs.getimg.ai/guides/models) · [getimg.ai image generation](https://docs.getimg.ai/guides/generate-images) · [OpenAI image edits](https://developers.openai.com/api/reference/resources/images/methods/edit) · [Grok multi-image editing](https://docs.grok.com/developers/model-capabilities/images/multi-image-editing)

### Publishing to the existing reader

After checking the Hebrew and the illustrations, choose **Generate word lookups**. The writing model reads the whole bilingual story and any current editorial review notes. Each Hebrew word gets a transliteration and an English meaning. The model reuses known vocabulary and gives a word a different reading or meaning wherever the story calls for it. If the model misses entries, it gets one automatic correction. Generate lookups again if you edit the bilingual text. Rerolling a picture keeps the completed lookups.

Choose **Export reader HTML** to download the finished book. The file contains the English and Hebrew, the embedded page images, the word glossary and any sentence-specific readings. Export packages the prepared content locally. If a planned illustration is missing or belongs to an earlier draft, the workshop lists the pages that will export as text only. Select the file under **Add a story** in the reader and publish. [Alephbetical story library](https://stories.alephbetical.com/)

**Save story** archives the draft, artwork selections and generated lookups in the workshop library. Future drafts use the saved titles and event notes to avoid repeating plots, and can reuse saved vocabulary. If needed, **Writing references → Import reader vocabulary** can load a saved vocabulary JSON from the reader.

## Checks and Cloudflare build

```sh
npm test
npm run lint
npx tsc --noEmit
npm run pages:build
```
