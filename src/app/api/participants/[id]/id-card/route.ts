import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getEventPermissions } from '@/lib/auth';
import { getParticipantSession } from '@/lib/participantAuth';
import { apiErrorResponse } from '@/lib/apiUtils';

/**
 * GET /api/participants/[id]/id-card
 * Serves the uploaded Cédula de Identidad image/PDF strictly to authorized staff
 * (canView on the participant's event) or the owning participant portal session.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const [adminUser, participantSession] = await Promise.all([
    getCurrentUser(),
    getParticipantSession(),
  ]);

  if (!adminUser && !participantSession) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const idCard = await prisma.participantIdCard.findUnique({
      where: { participantId: id },
      select: {
        id: true,
        eventId: true,
        participantId: true,
        fileName: true,
        mimeType: true,
        sizeBytes: true,
        content: true,
      },
    });

    if (!idCard) {
      return NextResponse.json(
        { error: 'Cédula de identidad no encontrada' },
        { status: 404 }
      );
    }

    const hasAdminAccess = Boolean(
      adminUser && getEventPermissions(adminUser, idCard.eventId).canView
    );
    const hasParticipantAccess = Boolean(
      participantSession && participantSession.participantId === idCard.participantId
    );

    if (!hasAdminAccess && !hasParticipantAccess) {
      return NextResponse.json(
        { error: 'No tienes permisos para ver este documento' },
        { status: 403 }
      );
    }

    const safeFileName = idCard.fileName.replace(/[\r\n"\\]/g, '_');

    return new NextResponse(new Uint8Array(idCard.content), {
      status: 200,
      headers: {
        'Content-Type': idCard.mimeType,
        'Content-Length': String(idCard.sizeBytes),
        'Content-Disposition': `inline; filename="${safeFileName}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al descargar la cédula de identidad',
      500
    );
  }
}
