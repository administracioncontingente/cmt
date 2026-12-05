import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Emergency Medical Profile • AGSCH Chile',
  description: 'Karta Medyczna Ratunkowa / Emergency Medical Profile (QR)',
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

export default function MedicalQrLayout({ children }: { children: ReactNode }) {
  return children;
}
