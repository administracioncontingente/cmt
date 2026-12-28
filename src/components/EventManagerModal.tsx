'use client';

import React, { useState, useEffect, useCallback, useId, useRef } from 'react';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import {
  X,
  Users,
  PlusCircle,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Pencil,
  UserCheck,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Save,
} from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/ToastProvider';
import {
  WSJ_2027_CUSTOM_FIELDS_SCHEMA,
  parseCustomFieldsSchema,
  type EventCustomFieldDefinition,
  type EventCustomFieldType,
} from '@/lib/eventData';
import type { EventSummary, TeamMemberDTO, UserSessionDTO } from '@/types/domain';

export interface EventManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeEvent: EventSummary | null;
  currentUser: UserSessionDTO | null;
  onEventCreated?: () => void;
}

const INPUT_CLASS =
  'w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none transition-all';

export function EventManagerModal({
  isOpen,
  onClose,
  activeEvent,
  currentUser,
  onEventCreated,
}: EventManagerModalProps) {
  const { toast } = useToast();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  const [activeTab, setActiveTab] = useState<'team' | 'fields' | 'newEvent'>('team');
  const [loading, setLoading] = useState(false);
  const [teamMembers, setTeamMembers] = useState<TeamMemberDTO[]>([]);
  const [canManageTeam, setCanManageTeam] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<{
    userId: string;
    userName: string;
  } | null>(null);
  const [removingMember, setRemovingMember] = useState(false);

  // Form para campos JSON específicos del evento
  const [schemaFields, setSchemaFields] = useState<EventCustomFieldDefinition[]>(() =>
    parseCustomFieldsSchema(activeEvent?.customFieldsSchema)
  );
  const [savingSchema, setSavingSchema] = useState(false);
  const [newFieldKey, setNewFieldKey] = useState('');
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldSection, setNewFieldSection] = useState('Datos del Evento');
  const [newFieldType, setNewFieldType] = useState<EventCustomFieldType>('text');
  const [newFieldOptions, setNewFieldOptions] = useState('');
  const [newFieldPortalEditable, setNewFieldPortalEditable] = useState(true);

  // Form para nuevo miembro
  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState('COORDINATOR');
  const [newMemberTitle, setNewMemberTitle] = useState('');
  const [newMemberPassword, setNewMemberPassword] = useState('');

  // Form para editar usuario existente
  const [editingMember, setEditingMember] = useState<TeamMemberDTO | null>(null);
  const [editUserName, setEditUserName] = useState('');
  const [editUserEmail, setEditUserEmail] = useState('');
  const [editUserRole, setEditUserRole] = useState('COORDINATOR');
  const [editUserTitle, setEditUserTitle] = useState('');
  const [editUserPassword, setEditUserPassword] = useState('');
  const [editUserGlobalRole, setEditUserGlobalRole] = useState('USER');
  const [savingEditUser, setSavingEditUser] = useState(false);

  // Form para nuevo evento
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newShortName, setNewShortName] = useState('');
  const [newCountry, setNewCountry] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newFlag, setNewFlag] = useState('🏕️');
  const [newCurrency, setNewCurrency] = useState('USD');
  const [newStartDate, setNewStartDate] = useState('');
  const [newEndDate, setNewEndDate] = useState('');

  const [message, setMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const isSuperAdmin = currentUser?.role === 'SUPER_ADMIN';

  const loadTeam = async () => {
    if (!activeEvent?.id) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/events/${activeEvent.id}/team`);
      if (res.ok) {
        const data = await res.json();
        setTeamMembers(data.members || []);
        setCanManageTeam(Boolean(data.canManageTeam) || isSuperAdmin);
      }
    } catch (err) {
      console.error('Error loading team:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !activeEvent?.id) return;
    let cancelled = false;

    async function fetchInitialTeam() {
      try {
        await Promise.resolve();
        if (!cancelled) {
          setSchemaFields(parseCustomFieldsSchema(activeEvent?.customFieldsSchema));
        }
        const res = await fetch(`/api/events/${activeEvent!.id}/team`);
        if (!cancelled && res.ok) {
          const data = await res.json();
          setTeamMembers(data.members || []);
          setCanManageTeam(Boolean(data.canManageTeam) || isSuperAdmin);
        }
      } catch (err) {
        console.error('Error loading team:', err);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    fetchInitialTeam();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeEvent, isSuperAdmin]);

  const canManageFields =
    isSuperAdmin ||
    activeEvent?.userRole === 'EVENT_ADMIN' ||
    canManageTeam;

  const handleAddSchemaField = () => {
    const cleanKey = newFieldKey.trim().replace(/[^a-zA-Z0-9_]/g, '');
    const cleanLabel = newFieldLabel.trim();
    if (!cleanKey || !/^[a-zA-Z]/.test(cleanKey) || !cleanLabel) {
      toast.error('Ingresa una clave válida (iniciando con letra) y una etiqueta.');
      return;
    }
    if (schemaFields.some((f) => f.key === cleanKey)) {
      toast.error(`Ya existe un campo con la clave "${cleanKey}".`);
      return;
    }
    const opts =
      newFieldType === 'select'
        ? newFieldOptions
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
    const nextField: EventCustomFieldDefinition = {
      key: cleanKey,
      label: cleanLabel,
      section: newFieldSection.trim() || 'Datos del Evento',
      type: newFieldType,
      ...(opts && opts.length > 0 ? { options: opts, allowCustom: true } : {}),
      portalEditable: newFieldPortalEditable,
    };
    setSchemaFields((prev) => [...prev, nextField]);
    setNewFieldKey('');
    setNewFieldLabel('');
    setNewFieldOptions('');
  };

  const handleMoveSchemaField = (index: number, direction: -1 | 1) => {
    setSchemaFields((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleSaveSchema = async () => {
    if (!activeEvent?.id) return;
    setSavingSchema(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/events/${activeEvent.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customFieldsSchema: schemaFields }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Error al guardar esquema de campos');
      }
      setMessage({
        type: 'success',
        text: 'Esquema de campos JSON del evento actualizado exitosamente.',
      });
      toast.success('Esquema de campos guardado.');
      if (onEventCreated) onEventCreated();
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Error al guardar campos del evento';
      setMessage({ type: 'error', text: msg });
      toast.error(msg);
    } finally {
      setSavingSchema(false);
    }
  };

  const handleClose = useCallback(() => {
    setMessage(null);
    setMemberToRemove(null);
    onClose();
  }, [onClose]);

  useDialogA11y({
    isOpen,
    onClose: handleClose,
    containerRef: dialogRef,
    disabled: loading || removingMember || Boolean(memberToRemove),
  });

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEvent?.id) return;
    setMessage(null);
    setLoading(true);

    try {
      const res = await fetch(`/api/events/${activeEvent.id}/team`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: newMemberEmail,
          name: newMemberName,
          role: newMemberRole,
          title: newMemberTitle,
          password: newMemberPassword || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al asignar miembro');

      const successText = `Usuario ${newMemberEmail} asignado exitosamente como ${newMemberRole}.`;
      setMessage({
        type: 'success',
        text: successText,
      });
      toast.success(successText);
      setNewMemberEmail('');
      setNewMemberName('');
      setNewMemberTitle('');
      setNewMemberPassword('');
      await loadTeam();
    } catch (err: unknown) {
      const errorText =
        err instanceof Error ? err.message : 'Error al asignar miembro';
      setMessage({
        type: 'error',
        text: errorText,
      });
      toast.error(errorText);
    } finally {
      setLoading(false);
    }
  };

  const handleRemoveMember = (userId: string, userName: string) => {
    if (!activeEvent?.id) return;
    setMemberToRemove({ userId, userName });
  };

  const openEditMember = (m: TeamMemberDTO) => {
    setEditingMember(m);
    setEditUserName(m.user?.name || '');
    setEditUserEmail(m.user?.email || '');
    setEditUserRole(m.role || 'COORDINATOR');
    setEditUserTitle(m.title || '');
    setEditUserPassword('');
    setEditUserGlobalRole(m.user?.role || 'USER');
  };

  const handleSaveEditMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEvent?.id || !editingMember) return;
    setMessage(null);
    setSavingEditUser(true);
    try {
      const res = await fetch(`/api/events/${activeEvent.id}/team`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: editingMember.userId,
          name: editUserName,
          email: editUserEmail,
          role: editUserRole,
          title: editUserTitle,
          password: editUserPassword || undefined,
          globalRole:
            currentUser?.role === 'SUPER_ADMIN' ? editUserGlobalRole : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al actualizar usuario');
      toast.success('Usuario actualizado exitosamente');
      setMessage({ type: 'success', text: 'Datos del usuario actualizados.' });
      setEditingMember(null);
      await loadTeam();
    } catch (err: unknown) {
      const errorText =
        err instanceof Error ? err.message : 'Error al actualizar usuario';
      setMessage({ type: 'error', text: errorText });
      toast.error(errorText);
    } finally {
      setSavingEditUser(false);
    }
  };

  const confirmRemoveMember = async () => {
    if (!activeEvent?.id || !memberToRemove) return;

    setMessage(null);
    setRemovingMember(true);
    try {
      const res = await fetch(
        `/api/events/${activeEvent.id}/team?userId=${memberToRemove.userId}`,
        {
          method: 'DELETE',
        }
      );
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Error al remover miembro');
      }
      setMessage({ type: 'success', text: 'Miembro removido del evento.' });
      toast.success('Miembro removido del evento.');
      setMemberToRemove(null);
      await loadTeam();
    } catch (err: unknown) {
      const errorText =
        err instanceof Error ? err.message : 'Error al remover miembro';
      setMessage({
        type: 'error',
        text: errorText,
      });
      toast.error(errorText);
    } finally {
      setRemovingMember(false);
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setLoading(true);

    try {
      const res = await fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: newCode,
          name: newName,
          shortName: newShortName,
          country: newCountry,
          city: newCity,
          flagEmoji: newFlag,
          currency: newCurrency,
          startDate: newStartDate || undefined,
          endDate: newEndDate || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al crear evento');

      const successText = `¡Evento "${newName}" creado con éxito!`;
      setMessage({
        type: 'success',
        text: successText,
      });
      toast.success(successText);
      setNewCode('');
      setNewName('');
      setNewShortName('');
      setNewCountry('');
      setNewCity('');
      if (onEventCreated) onEventCreated();
    } catch (err: unknown) {
      const errorText =
        err instanceof Error ? err.message : 'Error al crear evento';
      setMessage({
        type: 'error',
        text: errorText,
      });
      toast.error(errorText);
    } finally {
      setLoading(false);
    }
  };

  const getRolePillClass = (role: string) => {
    if (role === 'EVENT_ADMIN') {
      return 'bg-[#FFF8E1] text-[#001558] border-[#FEB135]';
    }
    if (role === 'TREASURER') {
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    }
    if (role === 'MEDICAL_STAFF') {
      return 'bg-red-50 text-red-700 border-red-200';
    }
    return 'bg-[#EEF2FF] text-[#001558] border-[#001558]/20';
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#001558]/40 backdrop-blur-xs"
      onClick={(e) => {
        if (
          e.target === e.currentTarget &&
          !loading &&
          !removingMember &&
          !memberToRemove
        ) {
          handleClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white border border-slate-200 w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="bg-[#001558] text-white px-6 py-4 border-b-4 border-b-[#FEB135] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-2xl">{activeEvent?.flagEmoji || '🏕️'}</span>
            <div>
              <h2 id={titleId} className="text-lg font-extrabold text-white">
                Gestión de Eventos y Permisos AGSCH
              </h2>
              <p className="text-xs text-slate-200">
                Evento activo:{' '}
                <span className="font-bold text-[#FEB135]">
                  {activeEvent?.name || 'Sin evento'}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar modal"
            className="text-white/75 hover:text-white p-2 rounded-lg hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Selector */}
        <div className="flex border-b border-slate-200 bg-[#F5F6F8] overflow-x-auto whitespace-nowrap">
          <button
            type="button"
            onClick={() => {
              setActiveTab('team');
              setMessage(null);
            }}
            className={`flex items-center gap-2 px-5 py-3 text-xs font-bold uppercase tracking-wider transition border-b-2 cursor-pointer shrink-0 ${
              activeTab === 'team'
                ? 'border-[#001558] text-[#001558] bg-white'
                : 'border-transparent text-slate-500 hover:text-[#001558]'
            }`}
          >
            <Users className="w-4 h-4" />
            Equipo y Permisos del Evento
          </button>

          {canManageFields && activeEvent && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('fields');
                setMessage(null);
              }}
              className={`flex items-center gap-2 px-5 py-3 text-xs font-bold uppercase tracking-wider transition border-b-2 cursor-pointer shrink-0 ${
                activeTab === 'fields'
                  ? 'border-[#001558] text-[#001558] bg-white'
                  : 'border-transparent text-slate-500 hover:text-[#001558]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              Campos del Evento (JSON)
            </button>
          )}

          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('newEvent');
                setMessage(null);
              }}
              className={`flex items-center gap-2 px-5 py-3 text-xs font-bold uppercase tracking-wider transition border-b-2 cursor-pointer shrink-0 ${
                activeTab === 'newEvent'
                  ? 'border-[#001558] text-[#001558] bg-white'
                  : 'border-transparent text-slate-500 hover:text-[#001558]'
              }`}
            >
              <PlusCircle className="w-4 h-4" />
              Crear Nuevo Evento (Super Admin)
            </button>
          )}
        </div>

        {/* Status Message */}
        {message && (
          <div
            className={`px-6 py-3 text-xs flex items-center gap-2 border-b ${
              message.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            {message.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            )}
            <span className="font-medium">{message.text}</span>
          </div>
        )}

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-6 bg-white">
          {activeTab === 'team' && (
            <div className="space-y-6">
              {/* Info banner roles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-[#FFFBF0] border border-[#FEB135]/40 border-l-4 border-l-[#FEB135] p-3 rounded-xl text-[11px]">
                  <span className="font-extrabold text-[#001558] block mb-1">
                    EVENT_ADMIN
                  </span>
                  <span className="text-slate-600">
                    Control total del evento, cupos, planes y gestión del equipo.
                  </span>
                </div>
                <div className="bg-emerald-50/70 border border-emerald-200 border-l-4 border-l-emerald-500 p-3 rounded-xl text-[11px]">
                  <span className="font-extrabold text-emerald-800 block mb-1">
                    TREASURER
                  </span>
                  <span className="text-slate-600">
                    Gestión de cuotas, registro de pagos y conciliación financiera.
                  </span>
                </div>
                <div className="bg-red-50/70 border border-red-200 border-l-4 border-l-red-500 p-3 rounded-xl text-[11px]">
                  <span className="font-extrabold text-red-700 block mb-1">
                    MEDICAL_STAFF
                  </span>
                  <span className="text-slate-600">
                    Acceso clínico, revisión de fichas médicas, alergias severas y EpiPen.
                  </span>
                </div>
                <div className="bg-[#EEF2FF] border border-[#001558]/20 border-l-4 border-l-[#001558] p-3 rounded-xl text-[11px]">
                  <span className="font-extrabold text-[#001558] block mb-1">
                    COORDINATOR
                  </span>
                  <span className="text-slate-600">
                    Coordinación de patrullas, unidades y nómina de participantes.
                  </span>
                </div>
              </div>

              {/* Members Table */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-[#F5F6F8] border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#001558] uppercase tracking-wider">
                    Miembros Actuales del Equipo ({teamMembers.length})
                  </span>
                  {loading && (
                    <Loader2 className="w-4 h-4 animate-spin text-[#001558]" />
                  )}
                </div>

                <div className="divide-y divide-slate-200">
                  {teamMembers.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      No hay miembros asignados directamente a este evento aún.
                    </div>
                  ) : (
                    teamMembers.map((m) => (
                      <div key={m.id}>
                      <div
                        className="p-4 flex items-center justify-between gap-4 hover:bg-[#FFFBF0]/50 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-[#EEF2FF] border border-[#001558]/20 flex items-center justify-center text-sm font-black text-[#001558] shrink-0">
                            {m.user?.name?.[0] || 'U'}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-[#001558] truncate">
                                {m.user?.name}
                              </span>
                              {m.user?.role === 'SUPER_ADMIN' && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-purple-50 text-purple-800 border border-purple-200">
                                  SUPER ADMIN
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 flex items-center gap-2 truncate">
                              <span>{m.user?.email}</span>
                              {m.title && (
                                <span className="text-slate-500">
                                  • {m.title}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${getRolePillClass(
                              m.role
                            )}`}
                          >
                            {m.role}
                          </span>

                          {canManageTeam && (
                            <button
                              type="button"
                              onClick={() => openEditMember(m)}
                              aria-label={`Editar a ${m.user?.name || 'usuario'}`}
                              className="text-slate-500 hover:text-[#001558] p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                              title="Editar usuario"
                            >
                              <Pencil className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}

                          {canManageTeam && m.user?.id !== currentUser?.id && (
                            <button
                              type="button"
                              onClick={() =>
                                handleRemoveMember(m.userId, m.user?.name)
                              }
                              aria-label={`Remover a ${m.user?.name || 'miembro'} del evento`}
                              className="text-slate-500 hover:text-red-700 p-1.5 rounded-lg hover:bg-red-50 transition cursor-pointer"
                              title="Remover del evento"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                      {editingMember?.id === m.id && (
                        <form
                          onSubmit={handleSaveEditMember}
                          className="px-4 pb-4 pt-2 bg-[#F8FAFC] border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                        >
                          <input
                            value={editUserName}
                            onChange={(e) => setEditUserName(e.target.value)}
                            placeholder="Nombre completo *"
                            required
                            className={INPUT_CLASS}
                          />
                          <input
                            type="email"
                            value={editUserEmail}
                            onChange={(e) => setEditUserEmail(e.target.value)}
                            placeholder="Correo electrónico *"
                            required
                            className={INPUT_CLASS}
                          />
                          <select
                            value={editUserRole}
                            onChange={(e) => setEditUserRole(e.target.value)}
                            className={INPUT_CLASS}
                          >
                            <option value="EVENT_ADMIN">EVENT_ADMIN (Administrador)</option>
                            <option value="TREASURER">TREASURER (Tesorería)</option>
                            <option value="MEDICAL_STAFF">MEDICAL_STAFF (Equipo Salud)</option>
                            <option value="COORDINATOR">COORDINATOR (Coordinador)</option>
                            <option value="VIEWER">VIEWER (Solo Lectura)</option>
                          </select>
                          <input
                            value={editUserTitle}
                            onChange={(e) => setEditUserTitle(e.target.value)}
                            placeholder="Cargo / Título (ej. Tesorero General)"
                            className={INPUT_CLASS}
                          />
                          <input
                            type="password"
                            value={editUserPassword}
                            onChange={(e) => setEditUserPassword(e.target.value)}
                            placeholder="Nueva contraseña (opcional, mín. 6 car.)"
                            className={INPUT_CLASS}
                          />
                          {currentUser?.role === 'SUPER_ADMIN' && (
                            <select
                              value={editUserGlobalRole}
                              onChange={(e) => setEditUserGlobalRole(e.target.value)}
                              className={INPUT_CLASS}
                            >
                              <option value="USER">Rol Global: USER</option>
                              <option value="ADMIN">Rol Global: ADMIN</option>
                              <option value="SUPER_ADMIN">Rol Global: SUPER_ADMIN</option>
                            </select>
                          )}
                          <div className="sm:col-span-2 flex justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setEditingMember(null)}
                              className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="submit"
                              disabled={savingEditUser}
                              className="px-3.5 py-1.5 rounded-lg bg-[#001558] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              {savingEditUser ? 'Guardando...' : 'Guardar Cambios'}
                            </button>
                          </div>
                        </form>
                      )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Add Member Form */}
              {canManageTeam && (
                <div className="bg-[#F5F6F8] border border-slate-200 p-5 rounded-xl space-y-4">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-[#001558] uppercase tracking-wider">
                    <UserCheck className="w-4 h-4 text-[#FEB135]" />
                    Asignar o Invitar Nuevo Miembro al Equipo
                  </div>

                  <form
                    onSubmit={handleAddMember}
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
                  >
                    <div>
                      <label
                        htmlFor="em-member-email"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        Correo Electrónico *
                      </label>
                      <input
                        id="em-member-email"
                        type="email"
                        required
                        placeholder="ejemplo@agsch.cl"
                        value={newMemberEmail}
                        onChange={(e) => setNewMemberEmail(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="em-member-name"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        Nombre Completo
                      </label>
                      <input
                        id="em-member-name"
                        type="text"
                        placeholder="Ej: Claudia Morales"
                        value={newMemberName}
                        onChange={(e) => setNewMemberName(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="em-member-role"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        Rol en este Evento *
                      </label>
                      <select
                        id="em-member-role"
                        value={newMemberRole}
                        onChange={(e) => setNewMemberRole(e.target.value)}
                        className={INPUT_CLASS}
                      >
                        <option value="EVENT_ADMIN">
                          EVENT_ADMIN (Administrador)
                        </option>
                        <option value="TREASURER">
                          TREASURER (Tesorero/a)
                        </option>
                        <option value="MEDICAL_STAFF">
                          MEDICAL_STAFF (Equipo Médico)
                        </option>
                        <option value="COORDINATOR">
                          COORDINATOR (Coordinador)
                        </option>
                        <option value="VIEWER">VIEWER (Solo Consulta)</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="em-member-title"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        Cargo / Título Oficial
                      </label>
                      <input
                        id="em-member-title"
                        type="text"
                        placeholder="Ej: Jefa de Unidad Tropa Cóndor"
                        value={newMemberTitle}
                        onChange={(e) => setNewMemberTitle(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="em-member-password"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        Contraseña Inicial (si es nuevo)
                      </label>
                      <input
                        id="em-member-password"
                        type="password"
                        placeholder="Mín. 6 caracteres (si es nuevo)"
                        value={newMemberPassword}
                        onChange={(e) => setNewMemberPassword(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>

                    <div className="flex items-end">
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full bg-[#001558] hover:bg-[#0b2370] text-white font-bold text-xs py-2 px-4 rounded-lg transition flex items-center justify-center gap-2 shadow-xs disabled:opacity-50 cursor-pointer"
                      >
                        {loading ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <PlusCircle className="w-4 h-4 text-[#FEB135]" />
                        )}
                        Guardar Miembro
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}

          {activeTab === 'fields' && canManageFields && activeEvent && (
            <div className="space-y-5">
              <div className="bg-[#FFFBF0] border border-[#FEB135]/40 border-l-4 border-l-[#FEB135] p-4 rounded-xl text-xs text-[#001558] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <strong className="block mb-0.5">
                    Esquema configurable para {activeEvent.shortName || activeEvent.name}
                  </strong>
                  <span className="text-slate-600">
                    Define los campos JSON específicos de este evento (se almacenan en <code className="font-mono text-[#001558]">Participant.eventData</code>). Cada evento tiene su propio esquema independiente.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSchemaFields(
                      WSJ_2027_CUSTOM_FIELDS_SCHEMA.map((f) => ({ ...f }))
                    );
                    toast.success('Plantilla WSJ (24 campos) cargada. Presiona Guardar para aplicar.');
                  }}
                  className="px-3 py-2 rounded-lg bg-white hover:bg-[#EEF2FF] border border-[#001558]/25 text-[#001558] text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  Cargar plantilla WSJ (24 campos)
                </button>
              </div>

              {/* Lista de campos */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-[#F5F6F8] border-b border-slate-200 flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#001558] uppercase tracking-wider">
                    Campos configurados ({schemaFields.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleSaveSchema()}
                    disabled={savingSchema}
                    className="px-4 py-1.5 rounded-lg bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {savingSchema ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5 text-[#FEB135]" />
                    )}
                    Guardar Esquema del Evento
                  </button>
                </div>

                {schemaFields.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Este evento aún no tiene campos JSON configurados. Agrega campos abajo o carga la plantilla WSJ.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 max-h-80 overflow-y-auto">
                    {schemaFields.map((field, idx) => (
                      <div
                        key={field.key}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#FFFBF0]/40 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-[#001558]">
                              {field.label}
                            </span>
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                              {field.key}
                            </span>
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#EEF2FF] text-[#001558] border border-[#001558]/15">
                              {field.type}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                            <span>Sección: {field.section}</span>
                            {field.options && field.options.length > 0 && (
                              <span>• Opciones: {field.options.join(', ')}</span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer mr-1">
                            <input
                              type="checkbox"
                              checked={field.portalEditable !== false}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setSchemaFields((prev) =>
                                  prev.map((f, i) =>
                                    i === idx ? { ...f, portalEditable: checked } : f
                                  )
                                );
                              }}
                            />
                            Portal
                          </label>
                          <button
                            type="button"
                            onClick={() => handleMoveSchemaField(idx, -1)}
                            disabled={idx === 0}
                            title="Subir"
                            className="p-1 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveSchemaField(idx, 1)}
                            disabled={idx === schemaFields.length - 1}
                            title="Bajar"
                            className="p-1 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSchemaFields((prev) => prev.filter((_, i) => i !== idx))
                            }
                            title="Eliminar campo"
                            className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Agregar nuevo campo */}
              <div className="bg-[#F5F6F8] border border-slate-200 p-4 rounded-xl space-y-3">
                <div className="text-xs font-extrabold text-[#001558] uppercase tracking-wider">
                  Agregar Nuevo Campo JSON
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="em-field-key" className="block text-[11px] font-bold text-slate-700 mb-1">
                      Clave técnica * (camelCase)
                    </label>
                    <input
                      id="em-field-key"
                      type="text"
                      value={newFieldKey}
                      onChange={(e) => setNewFieldKey(e.target.value)}
                      placeholder="Ej: visaStatus"
                      className={`${INPUT_CLASS} font-mono`}
                    />
                  </div>
                  <div>
                    <label htmlFor="em-field-label" className="block text-[11px] font-bold text-slate-700 mb-1">
                      Etiqueta visible *
                    </label>
                    <input
                      id="em-field-label"
                      type="text"
                      value={newFieldLabel}
                      onChange={(e) => setNewFieldLabel(e.target.value)}
                      placeholder="Ej: Estado de Visa"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label htmlFor="em-field-section" className="block text-[11px] font-bold text-slate-700 mb-1">
                      Sección
                    </label>
                    <input
                      id="em-field-section"
                      type="text"
                      value={newFieldSection}
                      onChange={(e) => setNewFieldSection(e.target.value)}
                      placeholder="Datos del Evento"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label htmlFor="em-field-type" className="block text-[11px] font-bold text-slate-700 mb-1">
                      Tipo de dato
                    </label>
                    <select
                      id="em-field-type"
                      value={newFieldType}
                      onChange={(e) => setNewFieldType(e.target.value as EventCustomFieldType)}
                      className={INPUT_CLASS}
                    >
                      <option value="text">Texto corto</option>
                      <option value="textarea">Texto largo</option>
                      <option value="select">Lista desplegable</option>
                      <option value="email">Correo electrónico</option>
                      <option value="date">Fecha</option>
                      <option value="boolean">Sí / No</option>
                      <option value="language_matrix">Matriz idioma MCER (4 habilidades)</option>
                    </select>
                  </div>
                  {newFieldType === 'select' && (
                    <div className="sm:col-span-2">
                      <label htmlFor="em-field-opts" className="block text-[11px] font-bold text-slate-700 mb-1">
                        Opciones (separadas por coma)
                      </label>
                      <input
                        id="em-field-opts"
                        type="text"
                        value={newFieldOptions}
                        onChange={(e) => setNewFieldOptions(e.target.value)}
                        placeholder="Opción 1, Opción 2, Otro"
                        className={INPUT_CLASS}
                      />
                    </div>
                  )}
                  <div className="flex items-end justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 pb-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newFieldPortalEditable}
                        onChange={(e) => setNewFieldPortalEditable(e.target.checked)}
                      />
                      Editable en Portal
                    </label>
                    <button
                      type="button"
                      onClick={handleAddSchemaField}
                      className="px-4 py-2 rounded-lg bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <PlusCircle className="w-3.5 h-3.5 text-[#FEB135]" />
                      Agregar
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'newEvent' && isSuperAdmin && (
            <form
              onSubmit={handleCreateEvent}
              className="space-y-4 max-w-2xl mx-auto"
            >
              <div className="bg-[#FFFBF0] border border-[#FEB135]/40 border-l-4 border-l-[#FEB135] p-4 rounded-xl text-xs text-[#001558]">
                Como <strong>SUPER_ADMIN</strong>, puedes crear nuevos eventos
                institucionales para la Asociación (Jamborees Mundiales, Moots,
                Paxtu Nacionales, Encuentros de Guiadoras). Cada evento tendrá
                sus propios participantes, cuotas y equipo de gestión
                independiente.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="em-ev-code"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Código Único * (Ej: MOOT-2029)
                  </label>
                  <input
                    id="em-ev-code"
                    type="text"
                    required
                    placeholder="JAMBOREE-2031"
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="em-ev-flag"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Bandera / Emoji *
                  </label>
                  <input
                    id="em-ev-flag"
                    type="text"
                    required
                    placeholder="🇵🇹"
                    value={newFlag}
                    onChange={(e) => setNewFlag(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="em-ev-name"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Nombre Oficial del Evento *
                  </label>
                  <input
                    id="em-ev-name"
                    type="text"
                    required
                    placeholder="27° World Scout Jamboree • Dinamarca 2031"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="em-ev-short-name"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Nombre Corto
                  </label>
                  <input
                    id="em-ev-short-name"
                    type="text"
                    placeholder="Dinamarca 2031"
                    value={newShortName}
                    onChange={(e) => setNewShortName(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="em-ev-currency"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Moneda de Pago Oficial *
                  </label>
                  <select
                    id="em-ev-currency"
                    value={newCurrency}
                    onChange={(e) => setNewCurrency(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="USD">USD (Dólares Americanos)</option>
                    <option value="EUR">EUR (Euros)</option>
                    <option value="CLP">CLP (Pesos Chilenos)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="em-ev-country"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    País Sede
                  </label>
                  <input
                    id="em-ev-country"
                    type="text"
                    placeholder="Dinamarca"
                    value={newCountry}
                    onChange={(e) => setNewCountry(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="em-ev-city"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Ciudad / Lugar
                  </label>
                  <input
                    id="em-ev-city"
                    type="text"
                    placeholder="Copenhague"
                    value={newCity}
                    onChange={(e) => setNewCity(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="em-ev-start-date"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Fecha de Inicio
                  </label>
                  <input
                    id="em-ev-start-date"
                    type="date"
                    value={newStartDate}
                    onChange={(e) => setNewStartDate(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="em-ev-end-date"
                    className="block text-xs font-bold text-slate-700 mb-1"
                  >
                    Fecha de Término
                  </label>
                  <input
                    id="em-ev-end-date"
                    type="date"
                    value={newEndDate}
                    onChange={(e) => setNewEndDate(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('team')}
                  className="px-4 py-2 rounded-lg text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="bg-[#FEB135] hover:bg-[#e59c22] text-[#001558] font-extrabold text-xs py-2 px-6 rounded-lg transition flex items-center gap-2 shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <PlusCircle className="w-4 h-4" />
                  )}
                  Crear Evento Institucional
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      <ConfirmDialog
        isOpen={memberToRemove !== null}
        title="Remover miembro del equipo"
        description={`¿Estás seguro de remover a ${memberToRemove?.userName || 'este usuario'} del equipo de este evento?`}
        confirmLabel="Sí, remover"
        cancelLabel="Cancelar"
        variant="danger"
        loading={removingMember}
        onCancel={() => setMemberToRemove(null)}
        onConfirm={confirmRemoveMember}
      />
    </div>
  );
}
