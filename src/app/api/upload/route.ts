import { NextResponse } from 'next/server';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { clientIp, rateLimit, requireAdminApi } from '@/lib/auth';
import { loadSettings } from '@/lib/settings';

/**
 * Issues short-lived tokens so the browser can upload large files straight to Vercel Blob
 * (serverless functions cap request bodies at ~4.5 MB, far below room videos).
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as HandleUploadBody | null;
  if (!body) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  try {
    const json = await handleUpload({
      body, request: req,
      onBeforeGenerateToken: async (_pathname, clientPayload) => {
        let kind = '';
        try { kind = JSON.parse(clientPayload ?? '{}').kind; } catch { /* ignore */ }

        if (kind === 'furniture') {
          if (!(await requireAdminApi())) throw new Error('Unauthorized');
          return { allowedContentTypes: ['image/png', 'image/jpeg', 'image/webp'], maximumSizeInBytes: 10 * 1024 * 1024, addRandomSuffix: true };
        }
        if (kind === 'video') {
          if (!(await loadSettings()).acceptingRequests) throw new Error('We are not accepting new requests right now.');
          if (!(await rateLimit(`upload:${clientIp(req)}`, 8, 60 * 60_000))) throw new Error('Too many uploads. Please try again later.');
          return { allowedContentTypes: ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v'], maximumSizeInBytes: 100 * 1024 * 1024, addRandomSuffix: true };
        }
        throw new Error('Invalid upload type.');
      },
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(json);
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Upload not allowed.' }, { status: 400 });
  }
}
