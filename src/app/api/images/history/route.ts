import { withSession } from '@/lib/with-session';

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
    const images = objects.map(obj => {
      // Extract timestamp from key: users/userId/images/TIMESTAMP_ID.png
      const filename = obj.key.split('/').pop() || '';
      const timestamp = parseInt(filename.split('_')[0]) || 0;
      
      return {
        id: obj.key,
        url: `/api/images/view?key=${encodeURIComponent(obj.key)}`,
        prompt: obj.customMetadata?.prompt || 'No prompt',
        createdAt: timestamp
      };
    });

    // Sort by newest first
    images.sort((a, b) => b.createdAt - a.createdAt);

    return Response.json(images);
  } catch (error) {
    console.error('Error listing images:', error);
    return new Response('Failed to list images', { status: 500 });
  }
});
