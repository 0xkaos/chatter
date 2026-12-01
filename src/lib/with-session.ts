import { getRequestContext } from '@cloudflare/next-on-pages';
import { sessionUser } from './session';

export function withSession(handle: (request: Request, user: string, env: CloudflareEnv) => Promise<Response>) {
  return async (request: Request) => {
    const { env } = getRequestContext();
    const user = await sessionUser(request, env);
    if (!user) return new Response('Sign in to continue', { status: 401 });
    const response = await handle(request, user, env);
    if (!response.headers.has('Cache-Control')) response.headers.set('Cache-Control', 'private, no-store');
    return response;
  };
}
