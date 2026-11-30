'use client';

import React from 'react';
import { AppShell } from '@/components/AppShell';
import { ExecutiveDashboard } from '@/components/ExecutiveDashboard';

export default function PanelPage() {
  return (
    <AppShell>
      <ExecutiveDashboard />
    </AppShell>
  );
}
