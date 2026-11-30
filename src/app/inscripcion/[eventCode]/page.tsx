import React, { Suspense } from 'react';
import { PublicRegistrationClient } from '@/components/PublicRegistrationClient';

export default function PublicRegistrationByEventPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F6F8] flex items-center justify-center text-[#001558] font-bold font-sans text-sm">
          Cargando formulario de inscripción...
        </div>
      }
    >
      <PublicRegistrationClient />
    </Suspense>
  );
}
