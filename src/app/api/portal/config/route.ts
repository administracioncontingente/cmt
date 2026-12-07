import { NextResponse, connection } from 'next/server';

export async function GET() {
  await connection();
  const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null;
  return NextResponse.json(
    { vapidPublicKey },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
