import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// 1x1 transparent GIF (43 bytes)
const TRANSPARENT_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

const GIF_HEADERS = {
  'Content-Type': 'image/gif',
  'Content-Length': String(TRANSPARENT_GIF.length),
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
};

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token: rawToken } = await params;
    const cleanToken = rawToken.replace(/\.gif$/i, '').trim();

    if (cleanToken && cleanToken.length <= 128) {
      const delivery = await prisma.bulkEmailDelivery.findUnique({
        where: { openToken: cleanToken },
        select: { id: true, campaignId: true, status: true },
      });

      if (delivery && delivery.status === 'SENT') {
        const now = new Date();
        const firstOpenResult = await prisma.bulkEmailDelivery.updateMany({
          where: { id: delivery.id, openedAt: null },
          data: {
            openedAt: now,
            lastOpenedAt: now,
            openCount: { increment: 1 },
          },
        });

        if (firstOpenResult.count === 1) {
          await prisma.bulkEmailCampaign.update({
            where: { id: delivery.campaignId },
            data: { openedCount: { increment: 1 } },
          });
        } else {
          await prisma.bulkEmailDelivery.update({
            where: { id: delivery.id },
            data: {
              lastOpenedAt: now,
              openCount: { increment: 1 },
            },
          });
        }
      }
    }
  } catch (err) {
    console.error('Error recording email open pixel:', err);
  }

  return new NextResponse(TRANSPARENT_GIF, {
    status: 200,
    headers: GIF_HEADERS,
  });
}
