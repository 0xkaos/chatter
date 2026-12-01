import { getRequestContext } from '@cloudflare/next-on-pages';
import { credentials, sessionCookie, sessionUser } from '@/lib/session';

export const runtime = 'edge';

export async function GET(request: Request) {
  const userId = await sessionUser(request, getRequestContext().env);
  return Response.json({ userId }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const { env } = getRequestContext();
  const { username, password } = await request.json() as { username?: string; password?: string };
  if (typeof username !== 'string' || typeof password !== 'string') return new Response('Invalid credentials', { status: 400 });
  const user = username.trim();
  const { admin, users } = credentials(env);
  const match = [admin, ...users.split(',')].some(entry => {
    const separator = entry.indexOf(':');
    return separator > 0 && user === entry.slice(0, separator).trim()
      && password.trim() === entry.slice(separator + 1).trim();
  });
  if (!match) return new Response('Unauthorized', { status: 401 });
  return Response.json({ success: true, userId: user }, { headers: { 'Set-Cookie': await sessionCookie(request, env, user) } });
}

export async function DELETE(request: Request) {
  return Response.json({ success: true }, { headers: { 'Set-Cookie': await sessionCookie(request, getRequestContext().env) } });
}
