'use client';

import React, { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AppShell, useAppShell } from '@/components/AppShell';
import { CrmWorkspace } from '@/components/InboxAndIncidentsModal';
import { ParticipantDetailModal } from '@/components/ParticipantDetailModal';

function CrmPageContent() {
  const searchParams = useSearchParams();
  const initialFilter = searchParams.get('filter');
  const initialTicketId = searchParams.get('ticketId');
  const initialMessageId = searchParams.get('messageId');
  const initialThreadId = searchParams.get('threadId');
  const { user, activeEvent, permissions, currency, refreshStats } =
    useAppShell();
  const [selectedParticipantId, setSelectedParticipantId] = useState<
    string | null
  >(null);

  return (
    <div className="space-y-6">
      <CrmWorkspace
        key={initialFilter || 'default'}
        embedded
        initialFilter={initialFilter}
        initialTicketId={initialTicketId}
        initialMessageId={initialMessageId}
        initialThreadId={initialThreadId}
        activeEvent={activeEvent}
        currentUser={user}
        permissions={permissions}
        onSelectParticipant={(id) => setSelectedParticipantId(id)}
      />

      {selectedParticipantId && (
        <ParticipantDetailModal
          participantId={selectedParticipantId}
          currency={currency}
          permissions={permissions}
          onClose={() => setSelectedParticipantId(null)}
          onParticipantUpdated={() => {
            void refreshStats();
          }}
        />
      )}
    </div>
  );
}

export default function CrmPage() {
  return (
    <AppShell>
      <Suspense fallback={null}>
        <CrmPageContent />
      </Suspense>
    </AppShell>
  );
}
