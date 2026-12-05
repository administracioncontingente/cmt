import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getParticipantSession } from '@/lib/participantAuth';
import { apiErrorResponse } from '@/lib/apiUtils';
import { getRequestBaseUrl } from '@/lib/qr';
import {
  getPatrolMedicalDataset,
  isEligiblePatrolLeader,
} from '@/lib/patrolMedical';
import {
  generatePatrolMedicalPdf,
  type PdfLang,
} from '@/lib/patrolMedicalPdf';

function slugifyFilePart(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function parseLangParam(raw: string | null): PdfLang {
  const normalized = (raw || '').trim().toLowerCase();
  if (normalized === 'pl') return 'pl';
  if (normalized === 'en') return 'en';
  return 'es';
}

export async function GET(req: NextRequest) {
  const session = await getParticipantSession();
  if (!session) {
    return NextResponse.json(
      { error: 'No autorizado. Inicia sesión en el Portal del Participante.' },
      { status: 401 }
    );
  }

  try {
    const leader = await prisma.participant.findUnique({
      where: { id: session.participantId },
      select: {
        id: true,
        eventId: true,
        firstName: true,
        lastName: true,
        secondLastName: true,
        phone: true,
        status: true,
        contingentRole: true,
        isPatrolLeaderAdult: true,
        unitName: true,
        patrolName: true,
        unit: true,
        patrol: true,
      },
    });

    if (!leader) {
      return NextResponse.json(
        { error: 'Participante no encontrado.' },
        { status: 404 }
      );
    }

    if (!isEligiblePatrolLeader(leader)) {
      return NextResponse.json(
        {
          error:
            'Esta descarga es exclusiva para Adultos Responsables de Patrulla activos con patrulla asignada.',
        },
        { status: 403 }
      );
    }

    const dataset = await getPatrolMedicalDataset(leader);
    if (!dataset || dataset.members.length === 0) {
      return NextResponse.json(
        {
          error:
            'No se encontraron integrantes activos asignados a tu patrulla.',
        },
        { status: 404 }
      );
    }

    const lang = parseLangParam(req.nextUrl.searchParams.get('lang'));
    const leaderName = [leader.firstName, leader.lastName, leader.secondLastName]
      .filter((s) => s && s.trim())
      .join(' ');
    const baseUrl = getRequestBaseUrl(req);

    const pdfBytes = await generatePatrolMedicalPdf({
      dataset,
      leaderName,
      leaderPhone: leader.phone,
      baseUrl,
      lang,
    });

    const patrolSlug = slugifyFilePart(dataset.scope.patrolName) || 'patrulla';
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `fichas-medicas-${patrolSlug}-${lang}-${dateStamp}.pdf`;

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String(pdfBytes.byteLength),
        'Cache-Control': 'no-store, private',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
      },
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al generar el PDF médico de la patrulla',
      500
    );
  }
}
