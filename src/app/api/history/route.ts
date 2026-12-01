import type { ChatSession } from '@/lib/types';
import { withSession } from '@/lib/with-session';

export const runtime = 'edge';

export const GET = withSession(async (request, userId, env) => {

  if (!userId) {
    return new Response('User ID required', { status: 400 });
  }

  if (!env.CHATTER_DATA) {
    return new Response('R2 binding not found', { status: 500 });
  }

  try {
    const bucket = env.CHATTER_DATA;
    const list = await bucket.list({ prefix: `users/${userId}/chats/` });
    const chats = await Promise.all(list.objects.map(async (obj) => {
      const file = await bucket.get(obj.key);
      if (!file) return null;
      const data = await file.json<ChatSession>();
      return data;
    }));

    return Response.json(chats.filter((chat): chat is ChatSession => chat !== null).sort((a, b) => b.createdAt - a.createdAt));
  } catch (error) {
    console.error('Error listing chats:', error);
    return new Response('Failed to list chats', { status: 500 });
  }
});

export const POST = withSession(async (request, userId, env) => {
  const input = await request.json() as { id: string; userId?: string };
  if (input.userId && input.userId !== userId) return new Response('Account changed', { status: 403 });
  const chat = { ...input, userId };

  if (!chat.userId || !chat.id) {
    return new Response('Invalid chat data', { status: 400 });
  }

  if (!env.CHATTER_DATA) {
    return new Response('R2 binding not found', { status: 500 });
  }

  try {
    const key = `users/${chat.userId}/chats/${chat.id}.json`;
    await env.CHATTER_DATA.put(key, JSON.stringify(chat));
    return Response.json({ success: true });
  } catch (error) {
    console.error('Error saving chat:', error);
    return new Response('Failed to save chat', { status: 500 });
  }
});

export const DELETE = withSession(async (request, userId, env) => {
  const url = new URL(request.url);
  const chatId = url.searchParams.get('chatId');

  if (!userId || !chatId) {
    return new Response('User ID and Chat ID required', { status: 400 });
  }

  if (!env.CHATTER_DATA) {
    return new Response('R2 binding not found', { status: 500 });
  }

  try {
    const key = `users/${userId}/chats/${chatId}.json`;
    await env.CHATTER_DATA.delete(key);
    return Response.json({ success: true });
  } catch (error) {
    console.error('Error deleting chat:', error);
    return new Response('Failed to delete chat', { status: 500 });
  }
});
