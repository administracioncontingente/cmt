'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { useToast } from '@/components/ui/ToastProvider';

function PasswordRecoveryContent() {
  const searchParams = useSearchParams();
  const token = (searchParams.get('token') || '').trim();
  const { toast } = useToast();

  // Request-link mode
  const [email, setEmail] = useState('');
  const [requesting, setRequesting] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [requestSentMessage, setRequestSentMessage] = useState<string | null>(
    null
  );
  const [devPreviewUrl, setDevPreviewUrl] = useState<string | null>(null);

  // Reset-password mode (when ?token= is present)
  const [validatingToken, setValidatingToken] = useState(Boolean(token));
  const [tokenValid, setTokenValid] = useState(false);
  const [maskedEmail, setMaskedEmail] = useState('');
  const [tokenError, setTokenError] = useState<string | null>(null);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccessMessage, setResetSuccessMessage] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    async function checkToken() {
      try {
        const res = await fetch(
          `/api/auth/reset-password?token=${encodeURIComponent(token)}`
        );
        const data = (await res.json()) as {
          valid?: boolean;
          maskedEmail?: string;
          error?: string;
        };
        if (cancelled) return;
        if (res.ok && data.valid) {
          setTokenValid(true);
          setMaskedEmail(data.maskedEmail || '');
          setTokenError(null);
        } else {
          setTokenValid(false);
          setTokenError(
            data.error ||
              'El enlace de recuperación es inválido, ya fue utilizado o expiró.'
          );
        }
      } catch {
        if (!cancelled) {
          setTokenValid(false);
          setTokenError('No se pudo verificar el enlace de recuperación.');
        }
      } finally {
        if (!cancelled) {
          setValidatingToken(false);
        }
      }
    }

    void checkToken();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRequestError(null);
    setRequestSentMessage(null);
    setDevPreviewUrl(null);
    setRequesting(true);

    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json()) as {
        message?: string;
        error?: string;
        devPreviewUrl?: string;
      };
      if (!res.ok) {
        throw new Error(
          data.error || 'No se pudo procesar tu solicitud de recuperación.'
        );
      }

      setRequestSentMessage(
        data.message ||
          'Si el correo está registrado, recibirás un enlace para restablecer tu contraseña.'
      );
      if (data.devPreviewUrl) {
        setDevPreviewUrl(data.devPreviewUrl);
      }
      toast.success('Solicitud de recuperación procesada');
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Error al solicitar el enlace de recuperación.';
      setRequestError(msg);
      toast.error(msg);
    } finally {
      setRequesting(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);

    if (password !== confirmPassword) {
      setResetError('Las contraseñas ingresadas no coinciden.');
      return;
    }

    setResetting(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password, confirmPassword }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(
          data.error || 'No se pudo actualizar la contraseña.'
        );
      }

      setResetSuccessMessage(
        data.message ||
          'Tu contraseña ha sido actualizada correctamente. Ya puedes iniciar sesión.'
      );
      toast.success('Contraseña actualizada');
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Error al restablecer contraseña.';
      setResetError(msg);
      toast.error(msg);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F6F8] flex flex-col justify-center items-center px-4 py-10 relative">
      <div className="fixed top-0 inset-x-0 h-1.5 bg-[#001558] z-20">
        <div className="h-full w-1/3 bg-[#FEB135]" />
      </div>

      <div className="w-full max-w-md space-y-5">
        <div className="flex justify-center">
          <Link href="/login" className="relative w-44 h-12 block">
            <Image
              src="/agsch-logo-color.svg"
              alt="Asociación de Guías y Scouts de Chile"
              fill
              priority
              className="object-contain"
            />
          </Link>
        </div>

        <div className="bg-white border border-slate-200 rounded-3xl shadow-xl overflow-hidden">
          <div className="bg-[#001558] px-6 py-5 border-b-4 border-b-[#FEB135] text-white">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-white/10 border border-[#FEB135]/50 text-[#FEB135] flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base font-black leading-tight">
                  {token
                    ? 'Definir Nueva Contraseña'
                    : 'Recuperar Contraseña'}
                </h1>
                <p className="text-xs text-slate-200">
                  Equipo Organizador • Plataforma Multievento
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 sm:p-7 space-y-5">
            {token ? (
              validatingToken ? (
                <div className="py-8 text-center space-y-3 text-slate-600">
                  <Loader2 className="w-7 h-7 animate-spin text-[#001558] mx-auto" />
                  <p className="text-xs font-bold">
                    Verificando enlace de recuperación...
                  </p>
                </div>
              ) : resetSuccessMessage ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="text-xs space-y-1">
                      <p className="font-extrabold">¡Contraseña actualizada!</p>
                      <p>{resetSuccessMessage}</p>
                    </div>
                  </div>
                  <Link
                    href="/login"
                    className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white font-extrabold text-xs uppercase tracking-wider transition-all shadow-md"
                  >
                    <span>Ir a Iniciar Sesión</span>
                    <ArrowRight className="w-4 h-4 text-[#FEB135]" />
                  </Link>
                </div>
              ) : !tokenValid ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 flex items-start gap-3 text-xs">
                    <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-extrabold">Enlace inválido o expirado</p>
                      <p>{tokenError}</p>
                    </div>
                  </div>
                  <Link
                    href="/recuperar-contrasena"
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white font-bold text-xs transition-all"
                  >
                    <span>Solicitar un nuevo enlace</span>
                    <ArrowRight className="w-4 h-4 text-[#FEB135]" />
                  </Link>
                </div>
              ) : (
                <form onSubmit={handleResetSubmit} className="space-y-4">
                  {maskedEmail && (
                    <div className="p-3 rounded-xl bg-[#EEF2FF] border border-[#001558]/15 text-xs text-[#001558] flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>
                        Cuenta verificada: <strong className="font-mono">{maskedEmail}</strong>
                      </span>
                    </div>
                  )}

                  {resetError && (
                    <div
                      role="alert"
                      className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{resetError}</span>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="reset-password"
                      className="block text-xs font-bold text-[#001558] uppercase tracking-wider mb-1.5"
                    >
                      Nueva Contraseña *
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Lock className="w-4 h-4" />
                      </div>
                      <input
                        id="reset-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Mín. 8 caracteres (letras y números)"
                        className="w-full pl-10 pr-11 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={
                          showPassword
                            ? 'Ocultar contraseña'
                            : 'Mostrar contraseña'
                        }
                        className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-[#001558] cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="reset-confirm"
                      className="block text-xs font-bold text-[#001558] uppercase tracking-wider mb-1.5"
                    >
                      Confirmar Contraseña *
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Lock className="w-4 h-4" />
                      </div>
                      <input
                        id="reset-confirm"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repite la nueva contraseña"
                        className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none text-sm"
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Debe tener al menos 8 caracteres, incluyendo letras y números.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={resetting}
                    className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white font-extrabold text-xs uppercase tracking-wider transition-all shadow-md disabled:opacity-50 cursor-pointer"
                  >
                    {resetting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Guardando...</span>
                      </>
                    ) : (
                      <>
                        <span>Actualizar Contraseña</span>
                        <ArrowRight className="w-4 h-4 text-[#FEB135]" />
                      </>
                    )}
                  </button>
                </form>
              )
            ) : requestSentMessage ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-start gap-3 text-xs">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-extrabold">Revisa tu bandeja de entrada</p>
                    <p>{requestSentMessage}</p>
                  </div>
                </div>

                {devPreviewUrl && (
                  <div className="p-3 rounded-xl bg-[#FFFBF0] border border-[#FEB135] text-xs space-y-1.5">
                    <p className="font-bold text-[#001558]">
                      Vista previa en desarrollo (sin correo saliente):
                    </p>
                    <Link
                      href={devPreviewUrl}
                      className="block font-mono text-[11px] text-[#001558] underline break-all"
                    >
                      {devPreviewUrl}
                    </Link>
                  </div>
                )}

                <Link
                  href="/login"
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-[#001558] font-bold text-xs transition-all"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Volver a Iniciar Sesión</span>
                </Link>
              </div>
            ) : (
              <form onSubmit={handleRequestSubmit} className="space-y-4">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Ingresa tu correo institucional del equipo organizador y te
                  enviaremos un enlace seguro de un solo uso para definir una
                  nueva contraseña.
                </p>

                {requestError && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{requestError}</span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="recovery-email"
                    className="block text-xs font-bold text-[#001558] uppercase tracking-wider mb-1.5"
                  >
                    Correo Electrónico *
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Mail className="w-4 h-4" />
                    </div>
                    <input
                      id="recovery-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nombre@agsch.cl"
                      className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none text-sm"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={requesting}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white font-extrabold text-xs uppercase tracking-wider transition-all shadow-md disabled:opacity-50 cursor-pointer"
                >
                  {requesting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Enviando enlace...</span>
                    </>
                  ) : (
                    <>
                      <span>Enviar Enlace de Recuperación</span>
                      <ArrowRight className="w-4 h-4 text-[#FEB135]" />
                    </>
                  )}
                </button>

                <div className="pt-2 text-center">
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-[#001558]"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Volver a Iniciar Sesión</span>
                  </Link>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PasswordRecoveryPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F6F8] flex items-center justify-center text-[#001558] font-bold text-sm">
          Cargando recuperación de contraseña...
        </div>
      }
    >
      <PasswordRecoveryContent />
    </Suspense>
  );
}
