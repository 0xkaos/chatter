import OpenAI from 'openai';
import { getHuggingFaceBaseURL, getHuggingFaceModelId, isHuggingFaceSelectorId } from './huggingface';

export function chatProvider(model: string, env: CloudflareEnv) {
  const hf = isHuggingFaceSelectorId(model);
  const xai = !hf && model.startsWith('grok-');
  const key = hf ? env.HF_TOKEN || process.env.HF_TOKEN : xai ? env.XAI_API_KEY || process.env.XAI_API_KEY : env.OPENAI_API_KEY || process.env.OPENAI_API_KEY;
  if (!key) return null;
  const client = new OpenAI({
    apiKey: key,
    baseURL: hf ? getHuggingFaceBaseURL(env.HF_ENDPOINT_URL || process.env.HF_ENDPOINT_URL) : xai ? 'https://api.x.ai/v1' : undefined,
  });
  return { client, modelId: hf ? getHuggingFaceModelId(model) : model };
}
