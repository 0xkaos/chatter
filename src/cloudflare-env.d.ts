import type { R2Bucket } from '@cloudflare/workers-types/2023-07-01';

declare global {
  interface CloudflareEnv {
    CHATTER_DATA?: R2Bucket;
    AUTH_ADMIN?: string;
    AUTH_USERS?: string;
    GETIMG_API_KEY?: string;
    GETIMG_V2_API_KEY?: string;
    OPENAI_API_KEY?: string;
    XAI_API_KEY?: string;
    HF_TOKEN?: string;
    HF_ENDPOINT_URL?: string;
  }
}
