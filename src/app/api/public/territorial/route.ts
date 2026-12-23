import { NextResponse } from 'next/server';
import { getTerritorialCatalog } from '@/lib/territorial';
import { apiErrorResponse } from '@/lib/apiUtils';

/**
 * GET /api/public/territorial
 * Returns the active hierarchical Scout territorial catalog (Zone -> District -> Group).
 */
export async function GET() {
  try {
    const zones = await getTerritorialCatalog();
    return NextResponse.json(
      { zones },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
        },
      }
    );
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al cargar la estructura territorial',
      500
    );
  }
}
