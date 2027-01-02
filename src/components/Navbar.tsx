'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import Image from 'next/image';
import {
  Bell,
  FileText,
  Flag,
  FolderTree,
  Heart,
  HeartPulse,
  History,
  LayoutDashboard,
  LogOut,
  Mail,
  Plane,
  ShieldCheck,
  Shirt,
  User,
  Users,
  Wallet,
} from 'lucide-react';
import { EventSelector } from './EventSelector';
import type { EventSummary, UserSessionDTO } from '@/types/domain';

interface NavbarProps {
  user: UserSessionDTO | null;
  activeEventId?: string | null;
  onEventChange?: (event: EventSummary) => void;
  onOpenInbox?: () => void;
}

const NAV_ITEMS = [
  { href: '/', label: 'Panel', icon: LayoutDashboard },
  { href: '/nomina', label: 'Nómina', icon: Users },
  { href: '/unidades', label: 'Unidades', icon: Flag },
  { href: '/finanzas', label: 'Tesorería', icon: Wallet },
  { href: '/presupuesto', label: 'Presupuesto', icon: FolderTree },
  { href: '/salud', label: 'Salud', icon: HeartPulse },
  { href: '/seguros', label: 'Seguros', icon: ShieldCheck },
  { href: '/logistica', label: 'Logística', icon: Plane },
  { href: '/kit', label: 'Kit & Tallas', icon: Shirt },
  { href: '/documentos', label: 'Evento & Docs', icon: FileText },
  { href: '/crm', label: 'CRM & Casos', icon: Mail },
] as const;

export function Navbar({ user, activeEventId, onEventChange }: NavbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [myPendingCount, setMyPendingCount] = useState(0);

  useEffect(() => {
    if (!user || !activeEventId) return;
    let cancelled = false;

    const loadMyPending = async () => {
      try {
        const res = await fetch(
          `/api/incidents?eventId=${encodeURIComponent(activeEventId)}&summaryOnly=1`
        );
        if (!res.ok) return;
        const data = (await res.json()) as { myPendingCount?: number };
        if (!cancelled) {
          setMyPendingCount(data.myPendingCount || 0);
        }
      } catch {
        // Ignore silent badge refresh error
      }
    };

    void loadMyPending();

    const handleUpdated = () => {
      void loadMyPending();
    };
    window.addEventListener('agsch:incidents-updated', handleUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('agsch:incidents-updated', handleUpdated);
    };
  }, [user, activeEventId]);

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      router.push('/login');
      router.refresh();
    } catch (error) {
      console.error('Error logging out:', error);
    }
  };

  const isRouteActive = (href: string) => {
    if (href === '/') {
      return pathname === '/';
    }
    return pathname === href || pathname?.startsWith(`${href}/`);
  };

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200 border-t-4 border-t-[#001558] shadow-xs print:hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-14 sm:h-16 gap-2 sm:gap-3">
          {/* Brand Logo */}
          <Link
            href="/"
            className="relative w-28 sm:w-36 lg:w-40 h-9 sm:h-10 shrink-0 block"
            aria-label="Ir al inicio - Contingente AGSCH"
          >
            <Image
              src="/agsch-logo-color.svg"
              alt="Guías y Scouts de Chile"
              fill
              priority
              className="object-contain object-left"
            />
          </Link>

          {/* Right Section: Event Selector, Medical Portal & User Account */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <EventSelector currentUser={user} onEventChange={onEventChange} />

            {user && myPendingCount > 0 && (
              <Link
                href="/crm?filter=my-pending"
                title={`Tienes ${myPendingCount} ticket(s) pendiente(s) asignado(s)`}
                aria-label={`Tienes ${myPendingCount} ticket(s) pendiente(s) asignado(s)`}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-extrabold transition-colors shadow-xs shrink-0 whitespace-nowrap"
              >
                <Bell className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span className="hidden lg:inline">Mis Pendientes</span>
                <span className="px-1.5 py-0.2 rounded-full bg-red-600 text-white text-[10px] font-black leading-tight">
                  {myPendingCount}
                </span>
              </Link>
            )}

            <a
              href="/ficha-medica"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Abrir portal de Ficha Médica"
              className="hidden md:flex items-center gap-1.5 px-2.5 xl:px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-xs font-bold transition-colors shadow-xs shrink-0 whitespace-nowrap"
              title="Abrir portal de Ficha Médica Oficial"
            >
              <Heart className="w-3.5 h-3.5 text-red-600 shrink-0" />
              <span className="hidden xl:inline">Ficha Médica</span>
            </a>

            {user && (
              <div className="flex items-center gap-2 sm:gap-2.5 pl-2 sm:pl-2.5 border-l border-slate-200 shrink-0">
                <div className="flex items-center gap-2 text-right">
                  <div className="w-8 h-8 rounded-xl bg-[#EEF2FF] border border-[#001558]/20 flex items-center justify-center text-[#001558] shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                  <div className="hidden xl:block text-left">
                    <p className="text-xs font-bold text-[#001558] leading-tight">
                      {user.name}
                    </p>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-slate-500 font-mono">
                        {user.email}
                      </span>
                      {user.role === 'SUPER_ADMIN' && (
                        <span className="text-[9px] font-black px-1.5 py-0.2 rounded bg-purple-50 text-purple-800 border border-purple-200">
                          SUPER ADMIN
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleLogout}
                  title="Cerrar sesión"
                  aria-label="Cerrar sesión"
                  className="p-2 rounded-xl text-slate-500 hover:text-red-700 hover:bg-red-50 border border-transparent hover:border-red-200 transition-colors cursor-pointer shrink-0"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Dedicated Full-Width Navigation Bar (prevents overlap with EventSelector at any viewport width) */}
      {user && (
        <nav
          aria-label="Navegación principal"
          className="border-t border-slate-100 bg-[#F8FAFC] overflow-x-auto"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-1.5 flex items-center gap-1.5 min-w-max">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = isRouteActive(href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold whitespace-nowrap transition-colors shrink-0 ${
                    active
                      ? 'bg-[#EEF2FF] text-[#001558] border-[#001558]/25 shadow-xs'
                      : 'bg-white md:bg-transparent text-slate-600 border-slate-200 md:border-transparent hover:text-[#001558] hover:bg-white'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? 'text-[#FEB135]' : 'text-slate-400'
                    }`}
                  />
                  <span>{label}</span>
                  {href === '/crm' && myPendingCount > 0 && (
                    <span
                      title={`${myPendingCount} ticket(s) pendiente(s) asignado(s)`}
                      className="px-1.5 py-0.2 rounded-full bg-red-600 text-white text-[10px] font-black leading-tight"
                    >
                      {myPendingCount}
                    </span>
                  )}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="hidden md:block absolute inset-x-3 -bottom-[1px] h-0.5 rounded-full bg-[#FEB135]"
                    />
                  )}
                </Link>
              );
            })}
            {(user.role === 'SUPER_ADMIN' ||
              Boolean(user.eventRoles?.some((er) => er.role === 'EVENT_ADMIN'))) && (
              <Link
                href="/auditlog"
                aria-current={isRouteActive('/auditlog') ? 'page' : undefined}
                className={`relative flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold whitespace-nowrap transition-colors shrink-0 ${
                  isRouteActive('/auditlog')
                    ? 'bg-[#EEF2FF] text-[#001558] border-[#001558]/25 shadow-xs'
                    : 'bg-white md:bg-transparent text-slate-600 border-slate-200 md:border-transparent hover:text-[#001558] hover:bg-white'
                }`}
              >
                <History
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isRouteActive('/auditlog') ? 'text-[#FEB135]' : 'text-slate-400'
                  }`}
                />
                <span>Auditoría</span>
                {isRouteActive('/auditlog') && (
                  <span
                    aria-hidden="true"
                    className="hidden md:block absolute inset-x-3 -bottom-[1px] h-0.5 rounded-full bg-[#FEB135]"
                  />
                )}
              </Link>
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
