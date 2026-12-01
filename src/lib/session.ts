const encoder = new TextEncoder();
const cookieName = 'chatter_session';
const maxAge = 60 * 60 * 24 * 7;

export function credentials(env: CloudflareEnv) {
  const admin = env.AUTH_ADMIN || process.env.AUTH_ADMIN || '';
  const users = env.AUTH_USERS || process.env.AUTH_USERS || '';
  return { admin, users };
}

async function signingKey(env: CloudflareEnv) {
  const { admin, users } = credentials(env);
  return crypto.subtle.importKey('raw', encoder.encode(JSON.stringify([admin, users])),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function toBase64Url(bytes: Uint8Array) {
  return btoa(Array.from(bytes, n => String.fromCharCode(n)).join(''))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decode(value: string) {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
}

export async function sessionCookie(request: Request, env: CloudflareEnv, user?: string) {
  let value = '';
  if (user) {
    const payload = toBase64Url(encoder.encode(JSON.stringify([user, Date.now() + maxAge * 1000])));
    const signature = await crypto.subtle.sign('HMAC', await signingKey(env), encoder.encode(payload));
    value = `${payload}.${toBase64Url(new Uint8Array(signature))}`;
  }
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${user ? maxAge : 0}${secure}`;
}

export async function sessionUser(request: Request, env: CloudflareEnv): Promise<string | null> {
  const token = request.headers.get('cookie')?.split(';').map(s => s.trim()).find(s => s.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  const { admin, users } = credentials(env);
  if (!token || (!admin && !users)) return null;
  try {
    const [payload, signature] = token.split('.');
    if (!await crypto.subtle.verify('HMAC', await signingKey(env), decode(signature), encoder.encode(payload))) return null;
    const [username, expires] = JSON.parse(new TextDecoder().decode(decode(payload)));
    if (typeof username !== 'string' || expires <= Date.now()) return null;
    const configured = [admin, ...users.split(',')].some(entry => entry.includes(':') && entry.split(':', 1)[0].trim() === username);
    return configured ? username : null;
  } catch {
    return null;
  }
}
