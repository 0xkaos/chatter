import { withSession } from '@/lib/with-session';
import { galleryImage } from '@/lib/image-storage';

export const runtime = 'edge';

export const GET = withSession(async (request, userId, env) => {

  if (!userId) {
    return new Response('User ID required', { status: 400 });
  }

  if (!env.CHATTER_DATA) {
    console.error('CHATTER_DATA R2 binding missing in history route');
    return new Response('R2 binding not found', { status: 500 });
  }

  try {
    const objects = [];
    let cursor: string | undefined;
    do {
      const page = await env.CHATTER_DATA.list({ prefix: `users/${userId}/images/`, include: ['customMetadata'], cursor });
      objects.push(...page.objects);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    const images = objects.map(obj => galleryImage(obj.key, obj.customMetadata));

    // Sort by newest first
    images.sort((a, b) => b.createdAt - a.createdAt);

    return Response.json(images);
  } catch (error) {
    console.error('Error listing images:', error);
    return new Response('Failed to list images', { status: 500 });
  }
});
