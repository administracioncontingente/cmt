import type { Metadata, Viewport } from 'next';
import { Nunito_Sans } from 'next/font/google';
import { ToastProvider } from '@/components/ui/ToastProvider';
import './globals.css';

const nunitoSans = Nunito_Sans({
  subsets: ['latin', 'latin-ext'],
  weight: ['200', '300', '400', '600', '700', '800', '900'],
  variable: '--font-nunito-sans',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#001558',
};

export const metadata: Metadata = {
  title: 'AGSCH • Plataforma de Gestión de Eventos y Contingentes',
  description:
    'Plataforma oficial multievento de la Asociación de Guías y Scouts de Chile para la gestión de contingentes, cuotas, salud y comunicaciones',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Portal AGSCH',
  },
  icons: {
    icon: [
      { url: '/favicon.ico' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className={`${nunitoSans.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-[#F5F6F8] text-slate-800 font-sans selection:bg-[#FEB135] selection:text-[#001558]">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
