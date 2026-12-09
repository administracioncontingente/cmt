'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import {
  X,
  Mail,
  Ticket,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertTriangle,
  User,
  PlusCircle,
  ArrowLeft,
  BarChart3,
  Link2,
  Send,
  Loader2,
  ArrowRight,
  Bell,
  Unlink,
  ExternalLink,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { BulkEmailPanel } from '@/components/BulkEmailPanel';
import {
  getTicketCategoryLabel,
  PORTAL_TICKET_CATEGORIES,
} from '@/lib/supportTicketMeta';
import type {
  EmailMessageDTO,
  IncidentDTO,
  IncidentReferenceDTO,
  IncidentCommentDTO,
  ParticipantDTO,
  EventSummary,
  UserSessionDTO,
  EventPermissions,
} from '@/types/domain';

export interface CrmWorkspaceProps {
  activeEvent: EventSummary | null;
  currentUser: UserSessionDTO | null;
  permissions?: EventPermissions | null;
  onSelectParticipant?: (participantId: string) => void;
  embedded?: boolean;
  initialFilter?: string | null;
  initialTicketId?: string | null;
  initialMessageId?: string | null;
  initialThreadId?: string | null;
  onClose?: () => void;
}

export interface InboxAndIncidentsModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeEvent: EventSummary | null;
  currentUser: UserSessionDTO | null;
  permissions?: EventPermissions | null;
  onSelectParticipant?: (participantId: string) => void;
}

interface InboxMetrics {
  total: number;
  associated: number;
  unassociated: number;
  tickets: number;
  noTickets: number;
  totalThreads: number;
  associatedThreads: number;
  unassociatedThreads: number;
  ticketThreads: number;
  noTicketThreads: number;
}

interface IncidentMetrics {
  total: number;
  ABIERTA: number;
  EN_PROCESO: number;
  ESPERANDO_RESPUESTA: number;
  RESUELTA: number;
  CERRADA: number;
  myPending?: number;
}

interface AssignableUserDTO {
  id: string;
  name: string;
  email: string;
}

interface GoogleEmailAccountDTO {
  id: string;
  email: string;
  provider: string;
  syncStatus: string;
  lastSyncedAt?: string | null;
  lastError?: string | null;
}

interface GoogleStatusDTO {
  configured: boolean;
  redirectUri: string;
  accounts: GoogleEmailAccountDTO[];
  canConnect: boolean;
  canSync: boolean;
}

const EMPTY_INBOX_METRICS: InboxMetrics = {
  total: 0,
  associated: 0,
  unassociated: 0,
  tickets: 0,
  noTickets: 0,
  totalThreads: 0,
  associatedThreads: 0,
  unassociatedThreads: 0,
  ticketThreads: 0,
  noTicketThreads: 0,
};

function formatConversationEmailPair(threads: number, emails: number): string {
  return `${threads.toLocaleString('es-CL')}/${emails.toLocaleString('es-CL')}`;
}

const EMPTY_INCIDENT_METRICS: IncidentMetrics = {
  total: 0,
  ABIERTA: 0,
  EN_PROCESO: 0,
  ESPERANDO_RESPUESTA: 0,
  RESUELTA: 0,
  CERRADA: 0,
  myPending: 0,
};

export function CrmWorkspace({
  activeEvent,
  currentUser,
  permissions,
  onSelectParticipant,
  embedded = false,
  initialFilter = null,
  initialTicketId = null,
  initialMessageId = null,
  initialThreadId = null,
  onClose,
}: CrmWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<'inbox' | 'incidents' | 'bulk'>(
    initialFilter === 'my-pending' || Boolean(initialTicketId) ? 'incidents' : 'inbox'
  );
  const [loadingInbox, setLoadingInbox] = useState(false);
  const [loadingIncidents, setLoadingIncidents] = useState(false);
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const inboxAbortRef = useRef<AbortController | null>(null);
  const incidentsAbortRef = useRef<AbortController | null>(null);
  const [syncing, setSyncing] = useState(false);

  // Inbox state
  const [messages, setMessages] = useState<EmailMessageDTO[]>([]);
  const [inboxMetrics, setInboxMetrics] = useState<InboxMetrics>(EMPTY_INBOX_METRICS);
  const [inboxFilter, setInboxFilter] = useState<'all' | 'associated' | 'unassociated' | 'tickets' | 'no-tickets'>('all');
  const [inboxSearch, setInboxSearch] = useState('');
  const [selectedMessage, setSelectedMessage] = useState<EmailMessageDTO | null>(null);
  const [threadMessages, setThreadMessages] = useState<EmailMessageDTO[]>([]);
  const [showThreadModal, setShowThreadModal] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [liveFromGmail, setLiveFromGmail] = useState(false);
  const [liveThreadError, setLiveThreadError] = useState<string | null>(null);
  const [gmailThreadUrl, setGmailThreadUrl] = useState<string | null>(null);
  const [threadToDelete, setThreadToDelete] = useState<EmailMessageDTO | null>(null);
  const [deletingThread, setDeletingThread] = useState(false);

  // Incidents state
  const [incidents, setIncidents] = useState<IncidentDTO[]>([]);
  const [assignableUsers, setAssignableUsers] = useState<AssignableUserDTO[]>([]);
  const [incidentMetrics, setIncidentMetrics] = useState<IncidentMetrics>(EMPTY_INCIDENT_METRICS);
  const [incidentFilterStatus, setIncidentFilterStatus] = useState(
    initialFilter === 'my-pending' ? 'PENDING' : 'ALL'
  );
  const [incidentFilterCategory, setIncidentFilterCategory] = useState('ALL');
  const [incidentFilterAssignee, setIncidentFilterAssignee] = useState(
    initialFilter === 'my-pending' ? 'ME' : 'ALL'
  );
  const [incidentSearch, setIncidentSearch] = useState('');
  const [selectedIncident, setSelectedIncident] = useState<IncidentDTO | null>(null);
  const [loadingIncidentDetail, setLoadingIncidentDetail] = useState(false);
  const [updatingAssignee, setUpdatingAssignee] = useState(false);

  // New ticket modal state
  const [showNewTicketModal, setShowNewTicketModal] = useState(false);
  const [ticketFromMessage, setTicketFromMessage] = useState<EmailMessageDTO | null>(null);
  const [newTicketTitle, setNewTicketTitle] = useState('');
  const [newTicketCategory, setNewTicketCategory] = useState('CONSULTA_GENERAL');
  const [newTicketPriority, setNewTicketPriority] = useState('MEDIA');
  const [newTicketAssignedToId, setNewTicketAssignedToId] = useState('');
  const [newTicketDescription, setNewTicketDescription] = useState('');
  const [newTicketParticipantId, setNewTicketParticipantId] = useState('');
  const [selectedNewTicketParticipant, setSelectedNewTicketParticipant] = useState<ParticipantDTO | null>(null);
  const [newTicketParticipantQuery, setNewTicketParticipantQuery] = useState('');
  const [newTicketParticipantCandidates, setNewTicketParticipantCandidates] = useState<ParticipantDTO[]>([]);
  const [searchingTicketCandidates, setSearchingTicketCandidates] = useState(false);
  const [newTicketError, setNewTicketError] = useState<string | null>(null);

  // Comment state
  const [newComment, setNewComment] = useState('');
  const [commentIsPublic, setCommentIsPublic] = useState(false);
  const [submittingComment, setSubmittingComment] = useState(false);

  // Manual Association state
  const [showAssociateModal, setShowAssociateModal] = useState(false);
  const [messageToAssociate, setMessageToAssociate] = useState<EmailMessageDTO | null>(null);
  const [participantSearch, setParticipantSearch] = useState('');
  const [participantCandidates, setParticipantCandidates] = useState<ParticipantDTO[]>([]);
  const [searchingCandidates, setSearchingCandidates] = useState(false);

  // Link Thread to Existing Ticket state
  const [showLinkTicketModal, setShowLinkTicketModal] = useState(false);
  const [messageToLinkTicket, setMessageToLinkTicket] = useState<EmailMessageDTO | null>(null);
  const [linkTicketSearch, setLinkTicketSearch] = useState('');
  const [linkTicketCandidates, setLinkTicketCandidates] = useState<IncidentDTO[]>([]);
  const [searchingLinkTickets, setSearchingLinkTickets] = useState(false);
  const [linkingTicket, setLinkingTicket] = useState(false);

  const [notification, setNotification] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [googleStatus, setGoogleStatus] = useState<GoogleStatusDTO | null>(null);
  const [disconnectingGoogle, setDisconnectingGoogle] = useState(false);

  const threadDialogRef = useRef<HTMLDivElement>(null);
  const newTicketDialogRef = useRef<HTMLDivElement>(null);
  const associateDialogRef = useRef<HTMLDivElement>(null);
  const linkTicketDialogRef = useRef<HTMLDivElement>(null);

  useDialogA11y({
    isOpen: Boolean(showThreadModal && selectedMessage),
    onClose: () => setShowThreadModal(false),
    containerRef: threadDialogRef,
    disabled: showAssociateModal || showLinkTicketModal,
  });

  useDialogA11y({
    isOpen: showNewTicketModal,
    onClose: () => setShowNewTicketModal(false),
    containerRef: newTicketDialogRef,
    disabled: submittingTicket,
  });

  useDialogA11y({
    isOpen: showAssociateModal,
    onClose: () => setShowAssociateModal(false),
    containerRef: associateDialogRef,
  });

  useDialogA11y({
    isOpen: showLinkTicketModal,
    onClose: () => setShowLinkTicketModal(false),
    containerRef: linkTicketDialogRef,
    disabled: linkingTicket,
  });

  const canManageCrm = Boolean(permissions?.canManageCrm || permissions?.isEventAdmin);
  const activeEventId = activeEvent?.id;

  const loadGoogleStatus = useCallback(async () => {
    if (!activeEventId) return;
    try {
      const res = await fetch(
        `/api/integrations/google/status?eventId=${encodeURIComponent(activeEventId)}`
      );
      if (res.ok) {
        const data = (await res.json()) as GoogleStatusDTO;
        setGoogleStatus(data);
      }
    } catch (err) {
      console.error('Error loading Google Workspace status:', err);
    }
  }, [activeEventId]);

  const loadMessages = useCallback(async () => {
    if (!activeEventId) return;
    inboxAbortRef.current?.abort();
    const controller = new AbortController();
    inboxAbortRef.current = controller;
    setLoadingInbox(true);
    try {
      const params = new URLSearchParams({ eventId: activeEventId });
      if (inboxFilter !== 'all') params.append('filter', inboxFilter);
      if (inboxSearch) params.append('search', inboxSearch);

      const res = await fetch(`/api/inbox?${params.toString()}`, {
        signal: controller.signal,
      });
      if (res.ok) {
        const data = (await res.json()) as {
          messages?: EmailMessageDTO[];
          metrics?: InboxMetrics;
        };
        setMessages(data.messages || []);
        if (data.metrics) {
          setInboxMetrics({ ...EMPTY_INBOX_METRICS, ...data.metrics });
        }
      }
    } catch (err: unknown) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        console.error('Error loading messages:', err);
      }
    } finally {
      if (inboxAbortRef.current === controller) {
        setLoadingInbox(false);
      }
    }
  }, [activeEventId, inboxFilter, inboxSearch]);

  const loadIncidents = useCallback(async () => {
    if (!activeEventId) return;
    incidentsAbortRef.current?.abort();
    const controller = new AbortController();
    incidentsAbortRef.current = controller;
    setLoadingIncidents(true);
    try {
      const params = new URLSearchParams({ eventId: activeEventId });
      if (incidentFilterStatus !== 'ALL') params.append('status', incidentFilterStatus);
      if (incidentFilterCategory !== 'ALL') params.append('category', incidentFilterCategory);
      if (incidentFilterAssignee !== 'ALL') params.append('assignedToId', incidentFilterAssignee);
      if (incidentSearch) params.append('search', incidentSearch);

      const res = await fetch(`/api/incidents?${params.toString()}`, {
        signal: controller.signal,
      });
      if (res.ok) {
        const data = (await res.json()) as {
          incidents?: IncidentDTO[];
          assignableUsers?: AssignableUserDTO[];
          metrics?: IncidentMetrics;
        };
        setIncidents(data.incidents || []);
        if (Array.isArray(data.assignableUsers)) {
          setAssignableUsers(data.assignableUsers);
        }
        if (data.metrics) {
          setIncidentMetrics(data.metrics);
        }
        window.dispatchEvent(new Event('agsch:incidents-updated'));
      }
    } catch (err: unknown) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        console.error('Error loading incidents:', err);
      }
    } finally {
      if (incidentsAbortRef.current === controller) {
        setLoadingIncidents(false);
      }
    }
  }, [activeEventId, incidentFilterStatus, incidentFilterCategory, incidentFilterAssignee, incidentSearch]);

  useEffect(() => {
    if (!activeEventId) return;
    const delay = inboxSearch.trim() ? 250 : 0;
    const timer = setTimeout(() => {
      void loadMessages();
    }, delay);
    return () => {
      clearTimeout(timer);
      inboxAbortRef.current?.abort();
    };
  }, [activeEventId, loadMessages, inboxSearch]);

  useEffect(() => {
    if (!activeEventId) return;
    const delay = incidentSearch.trim() ? 250 : 0;
    const timer = setTimeout(() => {
      void loadIncidents();
    }, delay);
    return () => {
      clearTimeout(timer);
      incidentsAbortRef.current?.abort();
    };
  }, [activeEventId, loadIncidents, incidentSearch]);

  useEffect(() => {
    if (!activeEventId) return;
    let cancelled = false;

    const run = async () => {
      await Promise.resolve();
      if (cancelled) return;
      const params = new URLSearchParams(window.location.search);
      const connectedEmail = params.get('googleConnected');
      const googleErr = params.get('googleError');
      if (connectedEmail) {
        setNotification({
          type: 'success',
          text: `Cuenta Google Workspace conectada: ${connectedEmail}. Ya puedes sincronizar correos y enviar Magic Links desde ella.`,
        });
        params.delete('googleConnected');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
        window.history.replaceState({}, '', nextUrl);
      } else if (googleErr) {
        setNotification({ type: 'error', text: googleErr });
        params.delete('googleError');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
        window.history.replaceState({}, '', nextUrl);
      }
      await loadGoogleStatus();
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [activeEventId, loadGoogleStatus]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showAssociateModal) {
        setShowAssociateModal(false);
        return;
      }
      if (showNewTicketModal) {
        setShowNewTicketModal(false);
        return;
      }
      if (showThreadModal) {
        setShowThreadModal(false);
        return;
      }
      if (!embedded && onClose) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [embedded, onClose, showAssociateModal, showNewTicketModal, showThreadModal]);

  // Sincronizar correos desde Gmail / Simulación (paginado para cubrir toda la bandeja sin timeout)
  const handleSyncInbox = async (mode: 'auto' | 'sample' = 'auto') => {
    if (!activeEvent?.id || !canManageCrm) return;
    setSyncing(true);
    setNotification(null);
    try {
      let pageToken: string | null = null;
      let totalSynced = 0;
      let totalSkipped = 0;
      let pages = 0;
      const MAX_PAGES = 50; // hasta 2.500 correos por clic
      let lastMessage = 'Inbox sincronizado con éxito.';

      do {
        const res = await fetch('/api/inbox', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventId: activeEvent.id,
            mode,
            ...(pageToken ? { pageToken } : {}),
          }),
        });
        const data = (await res.json()) as {
          message?: string;
          error?: string;
          syncedCount?: number;
          skippedCount?: number;
          nextPageToken?: string | null;
          hasMore?: boolean;
          accountEmail?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Error al sincronizar');

        totalSynced += data.syncedCount ?? 0;
        totalSkipped += data.skippedCount ?? 0;
        pageToken = data.hasMore && data.nextPageToken ? data.nextPageToken : null;
        pages++;

        if (mode === 'sample') {
          lastMessage = data.message || 'Muestra cargada.';
          break;
        }

        const acctLabel = data.accountEmail ? ` (${data.accountEmail})` : '';
        lastMessage = `Gmail${acctLabel}: ${totalSynced} correos nuevos sincronizados, ${totalSkipped} ya existentes${pageToken ? ' (continuando...)' : ''}.`;
        setNotification({ type: 'success', text: lastMessage });
      } while (pageToken && pages < MAX_PAGES);

      setNotification({ type: 'success', text: lastMessage });
      await Promise.all([loadMessages(), loadGoogleStatus()]);
    } catch (err: unknown) {
      setNotification({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error al sincronizar correos',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnectGoogle = async (accountId: string) => {
    if (!activeEvent?.id) return;
    setDisconnectingGoogle(true);
    setNotification(null);
    try {
      const res = await fetch(
        `/api/integrations/google/status?eventId=${encodeURIComponent(activeEvent.id)}&accountId=${encodeURIComponent(accountId)}`,
        { method: 'DELETE' }
      );
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Error al desconectar');
      setNotification({
        type: 'success',
        text: data.message || 'Cuenta de Google Workspace desconectada.',
      });
      await loadGoogleStatus();
    } catch (err: unknown) {
      setNotification({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error al desconectar Google Workspace',
      });
    } finally {
      setDisconnectingGoogle(false);
    }
  };

  // Ver detalle de mensaje e hilo en vivo en una nueva interfaz (modal)
  const handleSelectMessage = async (msg: EmailMessageDTO) => {
    setSelectedMessage(msg);
    setThreadMessages([]);
    setShowThreadModal(true);
    setLoadingThread(true);
    setLiveFromGmail(false);
    setLiveThreadError(null);
    setGmailThreadUrl(
      msg.googleThreadId
        ? `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(msg.googleThreadId)}`
        : null
    );
    try {
      const res = await fetch(`/api/inbox/${msg.id}`);
      if (res.ok) {
        const data = (await res.json()) as {
          message?: EmailMessageDTO;
          threadMessages?: EmailMessageDTO[];
          liveFromGmail?: boolean;
          liveError?: string | null;
          gmailUrl?: string | null;
        };
        if (data.message) {
          setSelectedMessage(data.message);
        }
        setThreadMessages(
          data.threadMessages && data.threadMessages.length > 0
            ? data.threadMessages
            : [msg]
        );
        setLiveFromGmail(Boolean(data.liveFromGmail));
        setLiveThreadError(data.liveError || null);
        if (data.gmailUrl) setGmailThreadUrl(data.gmailUrl);
      } else {
        setLiveThreadError('No se pudo cargar el hilo desde el servidor.');
      }
    } catch {
      setLiveThreadError('Error de conexión al consultar el hilo en vivo.');
    } finally {
      setLoadingThread(false);
    }
  };

  const handleDeleteThread = async (msg: EmailMessageDTO) => {
    if (!canManageCrm) return;
    setDeletingThread(true);
    setNotification(null);
    try {
      const res = await fetch(`/api/inbox/${msg.id}`, {
        method: 'DELETE',
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo eliminar el hilo de correo');
      }

      setThreadToDelete(null);
      setShowThreadModal(false);
      setSelectedMessage(null);
      setThreadMessages([]);
      setNotification({
        type: 'success',
        text: data.message || 'Hilo de correo eliminado de la base de datos.',
      });
      await loadMessages();
    } catch (err: unknown) {
      setNotification({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Error al eliminar el hilo de correo',
      });
    } finally {
      setDeletingThread(false);
    }
  };

  // Cargar detalle completo de incidencia (comentarios + correos vinculados)
  const handleSelectIncident = async (inc: IncidentDTO) => {
    setSelectedIncident(inc);
    setLoadingIncidentDetail(true);
    try {
      const res = await fetch(`/api/incidents/${inc.id}`);
      if (res.ok) {
        const data = (await res.json()) as { incident?: IncidentDTO };
        if (data.incident) {
          setSelectedIncident(data.incident);
        }
      } else {
        setNotification({
          type: 'error',
          text: 'No se pudo cargar el detalle del ticket.',
        });
      }
    } catch (err: unknown) {
      console.error('Error loading incident detail:', err);
      setNotification({
        type: 'error',
        text: 'No se pudo cargar el detalle del ticket.',
      });
    } finally {
      setLoadingIncidentDetail(false);
    }
  };

  const handleOpenIncidentByReference = async (ticketRef: IncidentReferenceDTO) => {
    setActiveTab('incidents');
    const existing = incidents.find((inc) => inc.id === ticketRef.id);
    const initialIncident: IncidentDTO = existing || {
      id: ticketRef.id,
      ticketNumber: ticketRef.ticketNumber,
      eventId: activeEventId || '',
      title: ticketRef.title,
      description: '',
      category: ticketRef.category,
      priority: ticketRef.priority,
      status: ticketRef.status,
      createdAt: new Date().toISOString(),
    };
    await handleSelectIncident(initialIncident);
  };

  const lastOpenedTicketIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!initialTicketId) {
      lastOpenedTicketIdRef.current = null;
      return;
    }
    if (lastOpenedTicketIdRef.current === initialTicketId) return;
    lastOpenedTicketIdRef.current = initialTicketId;

    void handleOpenIncidentByReference({
      id: initialTicketId,
      ticketNumber: '...',
      title: 'Cargando ticket...',
      category: 'CONSULTA_GENERAL',
      priority: 'MEDIA',
      status: 'ABIERTA',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTicketId]);

  const lastOpenedMessageIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!initialMessageId) {
      lastOpenedMessageIdRef.current = null;
      return;
    }
    if (lastOpenedMessageIdRef.current === initialMessageId) return;
    lastOpenedMessageIdRef.current = initialMessageId;

    setActiveTab('inbox');
    void handleSelectMessage({
      id: initialMessageId,
      googleThreadId: initialThreadId,
      senderEmail: '',
      subject: 'Cargando hilo...',
      date: new Date().toISOString(),
      hasAttachments: false,
    });
  }, [initialMessageId, initialThreadId]);

  // Convertir correo en Ticket
  const handleOpenTicketFromMessage = (msg: EmailMessageDTO) => {
    setTicketFromMessage(msg);
    setNewTicketTitle(msg.subject);
    const liveSnippet = threadMessages
      .map((m) => `${m.senderName || m.senderEmail}: ${m.bodyText || m.snippet || m.subject}`)
      .join('\n\n---\n\n')
      .slice(0, 2000);
    setNewTicketDescription(
      liveSnippet || `Caso originado desde correo: ${msg.subject}`
    );
    setNewTicketParticipantId(msg.participantId || '');
    setNewTicketAssignedToId(currentUser?.id || '');
    setSelectedNewTicketParticipant(null);
    setNewTicketParticipantQuery('');
    setNewTicketParticipantCandidates([]);
    setNewTicketError(null);
    const subj = msg.subject.toLowerCase();
    const autoCategory = /rosterfy/.test(subj)
      ? 'ROSTERFY'
      : /traspaso|cesi[oó]n\s*(de\s*)?cupo|cambio\s*(de\s*)?cupo|cambio\s*(de\s*)?titular/.test(subj)
      ? 'TRASPASO_CUPO'
      : /reembolso|devoluci[oó]n|cartola|factura/.test(subj)
      ? 'REEMBOLSOS_TESORERIA'
      : /cuota|pago|comprobante|abono|transferencia/.test(subj)
      ? 'CUOTAS_PAGOS'
      : /m[eé]dic|salud|alergia|ficha/.test(subj)
      ? 'FICHA_MEDICA'
      : /patrulla|unidad|enroque/.test(subj)
      ? 'PATRULLAS_UNIDADES'
      : /kit|talla|camisa|polera|guayabera/.test(subj)
      ? 'KIT_INDUMENTARIA'
      : /inscripci[oó]n|portal|acceso|run/.test(subj)
      ? 'SOPORTE_PLATAFORMA'
      : /seguro|p[oó]liza|mawdy|assist\s*card|asistencia en viaje/.test(subj)
      ? 'SEGURO'
      : /pasaje|vuelo/.test(subj)
      ? 'PASAJES_LOGISTICA'
      : 'CONSULTA_GENERAL';
    setNewTicketCategory(autoCategory);
    setShowNewTicketModal(true);
  };

  // Abrir modal de Nueva Incidencia independiente
  const handleOpenStandaloneTicketModal = () => {
    setTicketFromMessage(null);
    setNewTicketTitle('');
    setNewTicketDescription('');
    setNewTicketCategory('CONSULTA_GENERAL');
    setNewTicketPriority('MEDIA');
    setNewTicketAssignedToId(currentUser?.id || '');
    setNewTicketParticipantId('');
    setSelectedNewTicketParticipant(null);
    setNewTicketParticipantQuery('');
    setNewTicketParticipantCandidates([]);
    setNewTicketError(null);
    setShowNewTicketModal(true);
  };

  const ticketCandidateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ticketCandidateAbortRef = useRef<AbortController | null>(null);
  const candidateSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const candidateSearchAbortRef = useRef<AbortController | null>(null);
  const linkTicketTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const linkTicketAbortRef = useRef<AbortController | null>(null);
  const [accountToDisconnect, setAccountToDisconnect] = useState<{
    id: string;
    email?: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (ticketCandidateTimerRef.current) clearTimeout(ticketCandidateTimerRef.current);
      if (candidateSearchTimerRef.current) clearTimeout(candidateSearchTimerRef.current);
      if (linkTicketTimerRef.current) clearTimeout(linkTicketTimerRef.current);
      ticketCandidateAbortRef.current?.abort();
      candidateSearchAbortRef.current?.abort();
      linkTicketAbortRef.current?.abort();
    };
  }, []);

  // Buscar participantes para Nueva Incidencia independiente (debounce 250ms)
  const searchNewTicketCandidates = (query: string) => {
    setNewTicketParticipantQuery(query);
    setNewTicketError(null);
    if (ticketCandidateTimerRef.current) {
      clearTimeout(ticketCandidateTimerRef.current);
    }
    ticketCandidateAbortRef.current?.abort();

    if (!query || query.trim().length < 2 || !activeEvent?.id) {
      setNewTicketParticipantCandidates([]);
      setSearchingTicketCandidates(false);
      return;
    }

    const eventId = activeEvent.id;
    const trimmed = query.trim();
    setSearchingTicketCandidates(true);
    ticketCandidateTimerRef.current = setTimeout(async () => {
      const controller = new AbortController();
      ticketCandidateAbortRef.current = controller;
      try {
        const res = await fetch(
          `/api/participants?eventId=${eventId}&search=${encodeURIComponent(trimmed)}&limit=6`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const data = (await res.json()) as { participants?: ParticipantDTO[] };
          setNewTicketParticipantCandidates(data.participants || []);
        }
      } catch (err: unknown) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          console.error('Error searching ticket candidates:', err);
        }
      } finally {
        if (ticketCandidateAbortRef.current === controller) {
          setSearchingTicketCandidates(false);
        }
      }
    }, 250);
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewTicketError(null);

    if (!activeEvent?.id) return;

    setSubmittingTicket(true);
    try {
      let res: Response;
      if (ticketFromMessage) {
        res = await fetch(`/api/inbox/${ticketFromMessage.id}/ticket`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: newTicketTitle,
            category: newTicketCategory,
            priority: newTicketPriority,
            assignedToId: newTicketAssignedToId || undefined,
            customNotes: newTicketDescription,
          }),
        });
      } else {
        res = await fetch('/api/incidents', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventId: activeEvent.id,
            participantId: newTicketParticipantId || null,
            title: newTicketTitle,
            description: newTicketDescription,
            category: newTicketCategory,
            priority: newTicketPriority,
            assignedToId: newTicketAssignedToId,
          }),
        });
      }

      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Error al crear incidencia');

      setNotification({ type: 'success', text: data.message || 'Incidencia creada con éxito.' });
      setShowNewTicketModal(false);
      setTicketFromMessage(null);
      if (activeTab === 'inbox') {
        await loadMessages();
      } else {
        await loadIncidents();
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error al crear incidencia';
      setNewTicketError(message);
      setNotification({ type: 'error', text: message });
    } finally {
      setSubmittingTicket(false);
    }
  };

  // Buscar participantes para asociar manualmente (debounce 250ms)
  const searchCandidates = (query: string) => {
    setParticipantSearch(query);
    if (candidateSearchTimerRef.current) {
      clearTimeout(candidateSearchTimerRef.current);
    }
    candidateSearchAbortRef.current?.abort();

    if (!query || query.trim().length < 2 || !activeEvent?.id) {
      setParticipantCandidates([]);
      setSearchingCandidates(false);
      return;
    }

    const eventId = activeEvent.id;
    const trimmed = query.trim();
    setSearchingCandidates(true);
    candidateSearchTimerRef.current = setTimeout(async () => {
      const controller = new AbortController();
      candidateSearchAbortRef.current = controller;
      try {
        const res = await fetch(
          `/api/participants?eventId=${eventId}&search=${encodeURIComponent(trimmed)}&limit=6`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const data = (await res.json()) as { participants?: ParticipantDTO[] };
          setParticipantCandidates(data.participants || []);
        }
      } catch (err: unknown) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          console.error('Error searching candidates:', err);
        }
      } finally {
        if (candidateSearchAbortRef.current === controller) {
          setSearchingCandidates(false);
        }
      }
    }, 250);
  };

  const handleAssociateParticipant = async (participantId: string) => {
    if (!messageToAssociate?.id) return;
    try {
      const res = await fetch(`/api/inbox/${messageToAssociate.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ participantId }),
      });
      const data = (await res.json()) as { updated?: EmailMessageDTO; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Error al asociar el correo');
      }

      if (data.updated && selectedMessage?.id === messageToAssociate.id) {
        setSelectedMessage((prev) => (prev ? { ...prev, ...data.updated } : data.updated || null));
      }

      setShowAssociateModal(false);
      setMessageToAssociate(null);
      setNotification({ type: 'success', text: 'Correo asociado exitosamente al participante.' });
      await loadMessages();
    } catch (err: unknown) {
      setNotification({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error al asociar el correo',
      });
    }
  };

  const fetchLinkTicketCandidates = async (query: string, participantId?: string | null) => {
    if (!activeEvent?.id) {
      setLinkTicketCandidates([]);
      setSearchingLinkTickets(false);
      return;
    }

    linkTicketAbortRef.current?.abort();
    const controller = new AbortController();
    linkTicketAbortRef.current = controller;
    setSearchingLinkTickets(true);

    try {
      const trimmed = query.trim();
      if (trimmed) {
        const res = await fetch(
          `/api/incidents?eventId=${encodeURIComponent(activeEvent.id)}&search=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const data = (await res.json()) as { incidents?: IncidentDTO[] };
          setLinkTicketCandidates((data.incidents || []).slice(0, 20));
        }
        return;
      }

      if (participantId) {
        const pRes = await fetch(
          `/api/incidents?eventId=${encodeURIComponent(activeEvent.id)}&participantId=${encodeURIComponent(participantId)}`,
          { signal: controller.signal }
        );
        if (pRes.ok) {
          const pData = (await pRes.json()) as { incidents?: IncidentDTO[] };
          if (pData.incidents && pData.incidents.length > 0) {
            setLinkTicketCandidates(pData.incidents.slice(0, 20));
            return;
          }
        }
      }

      const fallbackRes = await fetch(
        `/api/incidents?eventId=${encodeURIComponent(activeEvent.id)}`,
        { signal: controller.signal }
      );
      if (fallbackRes.ok) {
        const data = (await fallbackRes.json()) as { incidents?: IncidentDTO[] };
        setLinkTicketCandidates((data.incidents || []).slice(0, 15));
      }
    } catch (err: unknown) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        console.error('Error searching ticket candidates:', err);
      }
    } finally {
      if (linkTicketAbortRef.current === controller) {
        setSearchingLinkTickets(false);
      }
    }
  };

  const searchLinkTickets = (query: string) => {
    setLinkTicketSearch(query);
    if (linkTicketTimerRef.current) {
      clearTimeout(linkTicketTimerRef.current);
    }
    linkTicketAbortRef.current?.abort();
    const participantId = messageToLinkTicket?.participantId;
    linkTicketTimerRef.current = setTimeout(() => {
      void fetchLinkTicketCandidates(query, participantId);
    }, 250);
  };

  const handleOpenLinkTicketModal = (msg: EmailMessageDTO) => {
    setMessageToLinkTicket(msg);
    setLinkTicketSearch('');
    setShowLinkTicketModal(true);
    void fetchLinkTicketCandidates('', msg.participantId);
  };

  const handleLinkTicket = async (ticketId: string | null) => {
    if (!messageToLinkTicket?.id) return;
    const targetMsg = messageToLinkTicket;
    setLinkingTicket(true);
    try {
      const res = await fetch(`/api/inbox/${targetMsg.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticketId }),
      });
      const data = (await res.json()) as {
        updated?: EmailMessageDTO;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Error al vincular el hilo con el ticket');
      }

      if (data.updated && selectedMessage?.id === targetMsg.id) {
        setSelectedMessage((prev) =>
          prev
            ? {
                ...prev,
                ticketId: data.updated!.ticketId ?? null,
                ticket: data.updated!.ticket ?? null,
                participantId: data.updated!.participantId ?? prev.participantId,
                participant: data.updated!.participant ?? prev.participant,
              }
            : data.updated || null
        );
      }

      setShowLinkTicketModal(false);
      setMessageToLinkTicket(null);
      setNotification({
        type: 'success',
        text:
          data.message ||
          (ticketId
            ? 'Hilo vinculado al ticket exitosamente.'
            : 'Ticket desvinculado del hilo.'),
      });
      await Promise.all([loadMessages(), loadIncidents()]);
      if (
        selectedIncident &&
        (selectedIncident.id === ticketId || selectedIncident.id === targetMsg.ticketId)
      ) {
        void handleSelectIncident(selectedIncident);
      }
    } catch (err: unknown) {
      setNotification({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Error al vincular el hilo con el ticket',
      });
    } finally {
      setLinkingTicket(false);
    }
  };

  // Agregar comentario a incidencia
  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIncident?.id || !newComment.trim() || !canManageCrm) return;
    setSubmittingComment(true);

    try {
      const res = await fetch(`/api/incidents/${selectedIncident.id}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: newComment, isInternal: !commentIsPublic }),
      });
      if (res.ok) {
        const data = (await res.json()) as { comment: IncidentCommentDTO };
        setSelectedIncident({
          ...selectedIncident,
          comments: [...(selectedIncident.comments || []), data.comment],
        });
        setNewComment('');
        setCommentIsPublic(false);
      }
    } finally {
      setSubmittingComment(false);
    }
  };

  // Actualizar estado de incidencia
  const handleUpdateIncidentStatus = async (status: string, notes?: string) => {
    if (!selectedIncident?.id || !canManageCrm) return;
    try {
      const payload: {
        status: string;
        resolutionNotes?: string;
        assignedToId?: string;
      } = { status, resolutionNotes: notes };
      if (status === 'EN_PROCESO' && !selectedIncident.assignedToId && currentUser?.id) {
        payload.assignedToId = currentUser.id;
      }
      const res = await fetch(`/api/incidents/${selectedIncident.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = (await res.json()) as { incident: IncidentDTO };
        setSelectedIncident((prev) =>
          prev
            ? {
                ...prev,
                ...data.incident,
                comments: data.incident.comments ?? prev.comments,
                messages: data.incident.messages ?? prev.messages,
              }
            : data.incident
        );
        await loadIncidents();
      }
    } catch (err: unknown) {
      console.error(err);
    }
  };

  // Actualizar categoría de incidencia
  const handleUpdateIncidentCategory = async (category: string) => {
    if (!selectedIncident?.id || !canManageCrm) return;
    try {
      const res = await fetch(`/api/incidents/${selectedIncident.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category }),
      });
      if (res.ok) {
        const data = (await res.json()) as { incident: IncidentDTO };
        setSelectedIncident((prev) =>
          prev
            ? {
                ...prev,
                ...data.incident,
                comments: data.incident.comments ?? prev.comments,
                messages: data.incident.messages ?? prev.messages,
              }
            : data.incident
        );
        await loadIncidents();
      }
    } catch (err: unknown) {
      console.error(err);
    }
  };

  // Asignar / reasignar incidencia a usuario
  const handleUpdateIncidentAssignee = async (assignedToId: string) => {
    if (!selectedIncident?.id || !canManageCrm) return;
    setUpdatingAssignee(true);
    try {
      const res = await fetch(`/api/incidents/${selectedIncident.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignedToId: assignedToId || null }),
      });
      if (res.ok) {
        const data = (await res.json()) as { incident: IncidentDTO };
        setSelectedIncident((prev) =>
          prev
            ? {
                ...prev,
                ...data.incident,
                comments: data.incident.comments ?? prev.comments,
                messages: data.incident.messages ?? prev.messages,
              }
            : data.incident
        );
        setNotification({
          type: 'success',
          text: data.incident.assignedTo
            ? `Ticket asignado a ${data.incident.assignedTo.name}.`
            : 'Ticket marcado como sin asignar.',
        });
        await loadIncidents();
      } else {
        const errData = (await res.json()) as { error?: string };
        setNotification({
          type: 'error',
          text: errData.error || 'No se pudo actualizar la asignación.',
        });
      }
    } catch (err: unknown) {
      console.error(err);
    } finally {
      setUpdatingAssignee(false);
    }
  };

  const getIncidentStatusBadge = (status: string) => {
    if (status === 'ABIERTA') {
      return 'bg-amber-50 text-amber-800 border-amber-200';
    }
    if (status === 'EN_PROCESO') {
      return 'bg-[#EEF2FF] text-[#001558] border-[#001558]/20';
    }
    if (status === 'ESPERANDO_RESPUESTA') {
      return 'bg-purple-50 text-purple-800 border-purple-200';
    }
    if (status === 'RESUELTA') {
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    }
    return 'bg-slate-100 text-slate-600 border-slate-200';
  };

  const isFinalTicketStatus = (status?: string | null) =>
    status === 'RESUELTA' || status === 'CERRADA';

  const getTicketCodeBadgeClass = (status?: string | null, interactive = false) => {
    if (isFinalTicketStatus(status)) {
      return interactive
        ? 'bg-emerald-100 hover:bg-emerald-700 text-emerald-900 hover:text-white border border-emerald-400 hover:border-emerald-700'
        : 'bg-emerald-100 border border-emerald-400 text-emerald-900';
    }
    return interactive
      ? 'bg-[#EEF2FF] hover:bg-[#001558] text-[#001558] hover:text-white border border-[#001558]/20 hover:border-[#001558]'
      : 'bg-[#FFF8E1] border border-[#FEB135] text-[#001558]';
  };

  const openCasesCount =
    incidentMetrics.ABIERTA +
    incidentMetrics.EN_PROCESO +
    (incidentMetrics.ESPERANDO_RESPUESTA || 0);

  const groupedThreads = useMemo(() => {
    const map = new Map<
      string,
      {
        threadKey: string;
        latestMsg: EmailMessageDTO;
        count: number;
        participant: EmailMessageDTO['participant'];
        ticket: EmailMessageDTO['ticket'];
      }
    >();
    for (const msg of messages) {
      const key = msg.googleThreadId?.trim() || `msg:${msg.id}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          threadKey: key,
          latestMsg: msg,
          count: 1,
          participant: msg.participant || null,
          ticket: msg.ticket || null,
        });
      } else {
        existing.count += 1;
        if (new Date(msg.date).getTime() > new Date(existing.latestMsg.date).getTime()) {
          existing.latestMsg = msg;
        }
        if (!existing.participant && msg.participant) existing.participant = msg.participant;
        if (!existing.ticket && msg.ticket) existing.ticket = msg.ticket;
      }
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        new Date(b.latestMsg.date).getTime() - new Date(a.latestMsg.date).getTime()
    );
  }, [messages]);

  const workspaceCard = (
    <div
      className={
        embedded
          ? 'bg-white border border-slate-200 w-full rounded-2xl shadow-xs overflow-hidden flex flex-col'
          : 'bg-white border border-slate-200 w-full max-w-6xl rounded-2xl shadow-2xl overflow-hidden flex flex-col h-[92vh]'
      }
    >
      {/* Header */}
      <div className="bg-[#001558] px-6 py-4 border-b-4 border-b-[#FEB135] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#FEB135] text-[#001558] flex items-center justify-center shrink-0">
            {activeTab === 'inbox' ? (
              <Mail className="w-5 h-5" />
            ) : activeTab === 'bulk' ? (
              <Send className="w-5 h-5" />
            ) : (
              <Ticket className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-black text-white truncate">
                Centro de Comunicaciones & Incidencias CRM
              </h2>
              {activeEvent && (
                <span className="px-2 py-0.5 rounded text-[10px] font-black bg-[#FEB135] text-[#001558]">
                  {activeEvent.shortName || activeEvent.name}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-200 truncate">
              Lectura de correos, asociación a participantes y seguimiento de casos
              {currentUser?.name ? ` • Operador: ${currentUser.name}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canManageCrm && (
            <Link
              href="/crm/reportes-envios"
              onClick={!embedded && onClose ? onClose : undefined}
              aria-label="Reportes de envíos masivos"
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold transition flex items-center gap-1.5"
              title="Ver reportes y reintentos de envíos masivos"
            >
              <BarChart3 className="w-3.5 h-3.5 text-[#FEB135]" aria-hidden="true" />
              <span className="hidden sm:inline">Reportes</span>
            </Link>
          )}

          {canManageCrm && googleStatus?.accounts && googleStatus.accounts.length > 0 && (
            <button
              type="button"
              onClick={() => void handleSyncInbox('auto')}
              disabled={syncing}
              className="px-3.5 py-1.5 rounded-xl bg-[#FEB135] hover:bg-[#e59c22] text-[#001558] text-xs font-black transition flex items-center gap-2 shadow-xs disabled:opacity-50 cursor-pointer"
              title="Sincronizar correos reales desde Google Workspace (Gmail)"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sincronizar Gmail</span>
            </button>
          )}

          {canManageCrm && (!googleStatus?.accounts || googleStatus.accounts.length === 0) && (
            <>
              {googleStatus?.configured && activeEvent?.id && googleStatus.canConnect && (
                <a
                  href={`/api/integrations/google/connect?eventId=${encodeURIComponent(activeEvent.id)}`}
                  className="px-3.5 py-1.5 rounded-xl bg-[#FEB135] hover:bg-[#e59c22] text-[#001558] text-xs font-black transition flex items-center gap-1.5 shadow-xs"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Conectar Google Workspace</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => void handleSyncInbox('sample')}
                disabled={syncing}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                title="Cargar 4 correos de muestra para probar el CRM"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Cargar Muestra</span>
              </button>
            </>
          )}

          {!embedded && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="text-slate-200 hover:text-white p-2 rounded-lg hover:bg-white/10 transition cursor-pointer"
              aria-label="Cerrar centro CRM"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Google Workspace Integration Bar */}
      {googleStatus && (
        <div className="px-4 sm:px-6 py-2.5 bg-[#EEF2FF]/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          {googleStatus.accounts.length > 0 ? (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[#001558]">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-extrabold text-[11px]">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  Google Workspace conectado: {googleStatus.accounts[0].email}
                </span>
                {googleStatus.accounts[0].lastSyncedAt && (
                  <span className="text-[11px] text-slate-600">
                    Última sincronización:{' '}
                    {new Date(googleStatus.accounts[0].lastSyncedAt).toLocaleString('es-CL')}
                  </span>
                )}
                {googleStatus.accounts[0].lastError && (
                  <span className="text-[11px] text-red-700 font-semibold">
                    Error: {googleStatus.accounts[0].lastError}
                  </span>
                )}
              </div>
              {googleStatus.canConnect && (
                <button
                  type="button"
                  disabled={disconnectingGoogle}
                  onClick={() => setAccountToDisconnect(googleStatus.accounts[0])}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-red-50 border border-slate-200 hover:border-red-200 text-slate-600 hover:text-red-700 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Unlink className="w-3 h-3" />
                  Desconectar
                </button>
              )}
            </>
          ) : googleStatus.configured ? (
            <div className="flex flex-wrap items-center justify-between gap-2 w-full text-slate-700">
              <span>
                Conecta la cuenta de <strong>Google Workspace</strong> del evento para recibir correos en este CRM y enviar Magic Links del portal.
              </span>
              {googleStatus.canConnect && activeEvent?.id && (
                <a
                  href={`/api/integrations/google/connect?eventId=${encodeURIComponent(activeEvent.id)}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#001558] hover:bg-[#0b2370] text-white text-[11px] font-extrabold"
                >
                  <Mail className="w-3 h-3 text-[#FEB135]" />
                  Conectar Cuenta Google
                </a>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 w-full text-[11px] text-slate-700">
              <span>
                <strong>Google Workspace OAuth pendiente de configurar:</strong> agrega{' '}
                <code className="px-1 py-0.5 rounded bg-white border border-slate-200 font-mono text-[#001558]">GOOGLE_CLIENT_ID</code> y{' '}
                <code className="px-1 py-0.5 rounded bg-white border border-slate-200 font-mono text-[#001558]">GOOGLE_CLIENT_SECRET</code> en Vercel / <code className="font-mono">.env</code> con Redirect URI:{' '}
                <code className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[#001558] select-all">
                  {googleStatus.redirectUri}
                </code>
              </span>
            </div>
          )}
        </div>
      )}

        {/* Tab Navigation */}
        <div className="flex shrink-0 items-center justify-between px-4 sm:px-6 bg-[#F5F6F8] border-b border-slate-200 overflow-x-auto">
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => {
                setActiveTab('inbox');
                setSelectedMessage(null);
              }}
              title="Conversaciones (hilos) / Correos individuales"
              className={`flex items-center gap-2 px-4 sm:px-5 py-3 text-xs font-bold uppercase tracking-wider transition border-b-2 whitespace-nowrap cursor-pointer ${
                activeTab === 'inbox'
                  ? 'border-[#001558] text-[#001558] bg-white'
                  : 'border-transparent text-slate-600 hover:text-[#001558]'
              }`}
            >
              <Mail className="w-4 h-4" />
              Conversaciones/Correos (
              {formatConversationEmailPair(
                inboxMetrics.totalThreads,
                inboxMetrics.total
              )}
              )
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('incidents');
                setSelectedIncident(null);
              }}
              className={`flex items-center gap-2 px-4 sm:px-5 py-3 text-xs font-bold uppercase tracking-wider transition border-b-2 whitespace-nowrap cursor-pointer ${
                activeTab === 'incidents'
                  ? 'border-[#001558] text-[#001558] bg-white'
                  : 'border-transparent text-slate-600 hover:text-[#001558]'
              }`}
            >
              <Ticket className="w-4 h-4" />
              Incidencias & Casos CRM ({incidentMetrics.total})
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('bulk')}
              className={`flex items-center gap-2 px-4 sm:px-5 py-3 text-xs font-bold uppercase tracking-wider transition border-b-2 whitespace-nowrap cursor-pointer ${
                activeTab === 'bulk'
                  ? 'border-[#001558] text-[#001558] bg-white'
                  : 'border-transparent text-slate-600 hover:text-[#001558]'
              }`}
            >
              <Send className="w-4 h-4 text-[#FEB135]" />
              Envío Masivo
            </button>
          </div>

          {activeTab === 'incidents' && canManageCrm && (
            <button
              type="button"
              onClick={handleOpenStandaloneTicketModal}
              className="px-3 py-1.5 rounded-lg bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-bold transition flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer shrink-0 ml-2"
            >
              <PlusCircle className="w-3.5 h-3.5 text-[#FEB135]" />
              Nueva Incidencia
            </button>
          )}
        </div>

        {/* My Pending Tickets Alert Banner */}
        {(incidentMetrics.myPending ?? 0) > 0 && (
          <div
            role="status"
            className="px-4 sm:px-6 py-2.5 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 shrink-0"
          >
            <div className="flex items-center gap-2 font-bold">
              <Bell className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              <span>
                Tienes{' '}
                <strong className="text-[#001558]">
                  {incidentMetrics.myPending}
                </strong>{' '}
                {incidentMetrics.myPending === 1
                  ? 'ticket pendiente asignado'
                  : 'tickets pendientes asignados'}
                .
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveTab('incidents');
                setSelectedIncident(null);
                setIncidentFilterAssignee('ME');
                setIncidentFilterStatus('PENDING');
              }}
              className="px-3 py-1 rounded-lg bg-[#001558] hover:bg-[#0b2370] text-white text-[11px] font-bold transition cursor-pointer shrink-0"
            >
              Ver mis pendientes
            </button>
          </div>
        )}

        {/* Status Notification */}
        {notification && (
          <div
            className={`px-6 py-2.5 text-xs flex items-center justify-between border-b shrink-0 ${
              notification.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            <div className="flex items-center gap-2 font-medium">
              {notification.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              )}
              <span>{notification.text}</span>
            </div>
            <button
              onClick={() => setNotification(null)}
              className="text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Main Content Area */}
        <div
          className={
            embedded
              ? activeTab === 'incidents'
                ? 'flex-none flex flex-col md:flex-row min-h-[540px] md:min-h-[460px] md:h-[calc(100vh_-_220px)] md:max-h-[calc(100vh_-_220px)] md:overflow-hidden'
                : 'flex-1 flex flex-col md:flex-row min-h-[540px]'
              : 'flex-1 min-h-0 overflow-hidden flex flex-col md:flex-row'
          }
        >
          {/* TAB 1: INBOX */}
          {activeTab === 'inbox' && (
            <>
              {/* Full-Width Messages References List */}
              <div className="w-full flex flex-col overflow-hidden bg-white">
                {/* Filters & Search */}
                <div className="p-3 border-b border-slate-200 space-y-2 bg-[#F5F6F8]">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" aria-hidden="true" />
                    <input
                      type="text"
                      aria-label="Buscar correos por asunto, remitente o RUT"
                      placeholder="Buscar por asunto, remitente o RUT..."
                      value={inboxSearch}
                      onChange={(e) => setInboxSearch(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && void loadMessages()}
                      className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                    />
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto text-[11px]">
                    <button
                      type="button"
                      onClick={() => setInboxFilter('all')}
                      title="Conversaciones / Correos"
                      className={`px-2.5 py-1 rounded-lg font-bold transition whitespace-nowrap cursor-pointer border ${
                        inboxFilter === 'all'
                          ? 'bg-[#001558] text-white border-[#001558]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Todos (
                      {formatConversationEmailPair(
                        inboxMetrics.totalThreads,
                        inboxMetrics.total
                      )}
                      )
                    </button>
                    <button
                      type="button"
                      onClick={() => setInboxFilter('associated')}
                      title="Conversaciones / Correos"
                      className={`px-2.5 py-1 rounded-lg font-bold transition whitespace-nowrap cursor-pointer border ${
                        inboxFilter === 'associated'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Asociados (
                      {formatConversationEmailPair(
                        inboxMetrics.associatedThreads,
                        inboxMetrics.associated
                      )}
                      )
                    </button>
                    <button
                      type="button"
                      onClick={() => setInboxFilter('unassociated')}
                      title="Conversaciones / Correos sin participante asociado"
                      className={`px-2.5 py-1 rounded-lg font-bold transition whitespace-nowrap cursor-pointer border ${
                        inboxFilter === 'unassociated'
                          ? 'bg-[#FEB135] text-[#001558] border-[#FEB135]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Sin asociar (
                      {formatConversationEmailPair(
                        inboxMetrics.unassociatedThreads,
                        inboxMetrics.unassociated
                      )}
                      )
                    </button>
                    <button
                      type="button"
                      onClick={() => setInboxFilter('tickets')}
                      title="Conversaciones / Correos con ticket asociado"
                      className={`px-2.5 py-1 rounded-lg font-bold transition whitespace-nowrap cursor-pointer border ${
                        inboxFilter === 'tickets'
                          ? 'bg-purple-700 text-white border-purple-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Con Ticket (
                      {formatConversationEmailPair(
                        inboxMetrics.ticketThreads,
                        inboxMetrics.tickets
                      )}
                      )
                    </button>
                    <button
                      type="button"
                      onClick={() => setInboxFilter('no-tickets')}
                      title="Conversaciones / Correos sin ticket asociado"
                      className={`px-2.5 py-1 rounded-lg font-bold transition whitespace-nowrap cursor-pointer border ${
                        inboxFilter === 'no-tickets'
                          ? 'bg-slate-700 text-white border-slate-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Sin Ticket (
                      {formatConversationEmailPair(
                        inboxMetrics.noTicketThreads,
                        inboxMetrics.noTickets
                      )}
                      )
                    </button>
                  </div>
                </div>

                {/* List */}
                <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
                  {loadingInbox ? (
                    <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#001558]" />
                      <span>Cargando mensajes...</span>
                    </div>
                  ) : groupedThreads.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500 space-y-3">
                      <Mail className="w-8 h-8 mx-auto text-slate-400 stroke-1" />
                      <p>No se encontraron correos con los filtros actuales.</p>
                      {canManageCrm && (
                        <button
                          onClick={() =>
                            void handleSyncInbox(
                              googleStatus?.accounts && googleStatus.accounts.length > 0
                                ? 'auto'
                                : 'sample'
                            )
                          }
                          className="px-4 py-2 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white font-bold text-xs cursor-pointer transition-colors"
                        >
                          {googleStatus?.accounts && googleStatus.accounts.length > 0
                            ? 'Sincronizar Gmail'
                            : 'Cargar Correos de Muestra'}
                        </button>
                      )}
                    </div>
                  ) : (
                    groupedThreads.map((thread) => {
                      const msg = thread.latestMsg;
                      const selectedKey =
                        selectedMessage?.googleThreadId?.trim() ||
                        (selectedMessage ? `msg:${selectedMessage.id}` : null);
                      const isSelected = selectedKey === thread.threadKey;
                      const effectiveParticipant = thread.participant || msg.participant;
                      const effectiveTicket = thread.ticket || msg.ticket;
                      return (
                        <div
                          key={thread.threadKey}
                          className={`w-full p-3.5 transition ${
                            isSelected
                              ? 'bg-[#FFFBF0] border-l-4 border-l-[#FEB135]'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => void handleSelectMessage(msg)}
                            className="w-full text-left cursor-pointer group block mb-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FEB135] rounded-md"
                          >
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-bold text-xs text-[#001558] truncate group-hover:underline">
                                  {msg.senderName || msg.senderEmail}
                                </span>
                                {thread.count > 1 && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-[#EEF2FF] text-[#001558] border border-[#001558]/20 text-[10px] font-black shrink-0">
                                    {thread.count}
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] text-slate-500 whitespace-nowrap">
                                {new Date(msg.date).toLocaleDateString('es-CL', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>

                            <p className="text-xs font-bold text-slate-800 line-clamp-1 group-hover:text-[#001558] group-hover:underline">
                              {msg.subject}
                            </p>
                          </button>

                          {/* Badges */}
                          <div className="flex items-center justify-between gap-2 text-[10px] flex-wrap">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {effectiveParticipant ? (
                                <div className="inline-flex items-center gap-1 flex-wrap">
                                  {onSelectParticipant && effectiveParticipant.id ? (
                                    <button
                                      type="button"
                                      onClick={() => onSelectParticipant(effectiveParticipant.id)}
                                      title="Ver ficha del participante"
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 hover:border-emerald-400 font-semibold transition-colors cursor-pointer hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                    >
                                      <User className="w-3 h-3 text-emerald-600 shrink-0" />
                                      {effectiveParticipant.firstName} {effectiveParticipant.lastName} ({effectiveParticipant.rut})
                                    </button>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                                      <User className="w-3 h-3 text-emerald-600 shrink-0" />
                                      {effectiveParticipant.firstName} {effectiveParticipant.lastName} ({effectiveParticipant.rut})
                                    </span>
                                  )}
                                  {canManageCrm && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setMessageToAssociate(msg);
                                        setParticipantCandidates([]);
                                        setParticipantSearch('');
                                        setShowAssociateModal(true);
                                      }}
                                      title="Cambiar participante asociado a este hilo"
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white hover:bg-[#EEF2FF] text-[#001558] border border-[#001558]/25 font-semibold transition-colors cursor-pointer"
                                    >
                                      <Link2 className="w-2.5 h-2.5" />
                                      Cambiar
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                                  <AlertTriangle className="w-3 h-3 text-amber-600" />
                                  Sin Asociar
                                </span>
                              )}

                              {effectiveTicket && (
                                <button
                                  type="button"
                                  onClick={() => void handleOpenIncidentByReference(effectiveTicket)}
                                  title={`Ver detalle del ticket ${effectiveTicket.ticketNumber}`}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold transition-colors cursor-pointer hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FEB135] ${getTicketCodeBadgeClass(
                                    effectiveTicket.status,
                                    true
                                  )}`}
                                >
                                  <Ticket className="w-3 h-3 shrink-0" />
                                  {effectiveTicket.ticketNumber}
                                </button>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => void handleSelectMessage(msg)}
                              className="inline-flex items-center gap-1 text-[#001558] font-bold text-[10px] hover:underline cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FEB135] rounded"
                            >
                              {msg.googleThreadId ? (
                                <span className="text-slate-500 font-mono text-[9px] mr-1">
                                  {msg.googleThreadId.slice(0, 10)}...
                                </span>
                              ) : null}
                              Ver hilo en vivo →
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}

          {/* TAB 2: INCIDENTS / TICKETS */}
          {activeTab === 'incidents' && (
            <>
              {/* Left Column: Incidents List */}
              <div
                className={`w-full md:w-1/4 md:shrink-0 md:h-full border-r border-slate-200 flex-col min-h-0 overflow-hidden bg-white ${
                  selectedIncident ? 'hidden md:flex' : 'flex'
                }`}
              >
                {/* Filters */}
                <div className="p-3 border-b border-slate-200 space-y-2 bg-[#F5F6F8] shrink-0">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" aria-hidden="true" />
                    <input
                      type="text"
                      aria-label="Buscar incidencias por ticket, título, participante o RUT"
                      placeholder="Buscar por N° ticket, título, participante o RUT..."
                      value={incidentSearch}
                      onChange={(e) => setIncidentSearch(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && void loadIncidents()}
                      className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-1.5 text-xs">
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        aria-label="Filtrar incidencias por estado"
                        value={incidentFilterStatus}
                        onChange={(e) => setIncidentFilterStatus(e.target.value)}
                        className="w-full min-w-0 bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px] text-slate-800 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none font-medium"
                      >
                        <option value="ALL">Todos los Estados</option>
                        <option value="PENDING">Pendientes (Abierta / En Proceso / Esperando)</option>
                        <option value="ABIERTA">Abierta</option>
                        <option value="EN_PROCESO">En Proceso</option>
                        <option value="ESPERANDO_RESPUESTA">Esperando Respuesta</option>
                        <option value="RESUELTA">Resuelta</option>
                        <option value="CERRADA">Cerrada</option>
                      </select>

                      <select
                        aria-label="Filtrar incidencias por categoría"
                        value={incidentFilterCategory}
                        onChange={(e) => setIncidentFilterCategory(e.target.value)}
                        className="w-full min-w-0 bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px] text-slate-800 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none font-medium"
                      >
                        <option value="ALL">Todas las Categorías</option>
                        {PORTAL_TICKET_CATEGORIES.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <select
                      aria-label="Filtrar incidencias por asignatario"
                      value={incidentFilterAssignee}
                      onChange={(e) => setIncidentFilterAssignee(e.target.value)}
                      className="w-full min-w-0 bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px] text-slate-800 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none font-medium"
                    >
                      <option value="ALL">Todos los Asignatarios</option>
                      {currentUser && (
                        <option value="ME">Mis tickets ({currentUser.name})</option>
                      )}
                      <option value="UNASSIGNED">Sin asignar</option>
                      {assignableUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Tickets List */}
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-slate-200">
                  {loadingIncidents ? (
                    <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#001558]" />
                      <span>Cargando incidencias...</span>
                    </div>
                  ) : incidents.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      No hay incidencias registradas con estos filtros.
                    </div>
                  ) : (
                    incidents.map((inc) => {
                      const isSelected = selectedIncident?.id === inc.id;
                      return (
                        <button
                          type="button"
                          key={inc.id}
                          onClick={() => void handleSelectIncident(inc)}
                          className={`w-full p-3.5 transition cursor-pointer text-left block ${
                            isSelected
                              ? 'bg-[#FFFBF0] border-l-4 border-l-[#FEB135]'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                            <span
                              className={`font-mono font-bold text-xs px-2 py-0.5 rounded ${getTicketCodeBadgeClass(
                                inc.status
                              )}`}
                            >
                              {inc.ticketNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold border ${getIncidentStatusBadge(
                                inc.status
                              )}`}
                            >
                              {inc.status}
                            </span>
                          </div>

                          <h4 className="text-xs font-bold text-[#001558] mb-1 line-clamp-1">
                            {inc.title}
                          </h4>

                          <p className="text-[11px] text-slate-600 mb-2">
                            {inc.participant ? (
                              <>
                                Participante:{' '}
                                <strong className="text-slate-800">
                                  {inc.participant.firstName}{' '}
                                  {inc.participant.lastName}
                                </strong>{' '}
                                ({inc.participant.rut})
                              </>
                            ) : (
                              <span className="italic text-slate-500">
                                Sin participante asociado
                              </span>
                            )}
                          </p>

                          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-slate-500">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded bg-[#EEF2FF] text-[#001558] border border-[#001558]/20 font-semibold">
                                {getTicketCategoryLabel(inc.category)}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded border font-semibold ${
                                  inc.assignedTo
                                    ? inc.assignedTo.id === currentUser?.id
                                      ? 'bg-amber-50 text-amber-900 border-amber-300'
                                      : 'bg-slate-100 text-slate-700 border-slate-200'
                                    : 'bg-white text-slate-400 border-dashed border-slate-300'
                                }`}
                              >
                                {inc.assignedTo
                                  ? `Asignado: ${inc.assignedTo.name}`
                                  : 'Sin asignar'}
                              </span>
                            </div>
                            <span className="font-bold text-red-700">Prioridad: {inc.priority}</span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right Column: Incident Detail, Linked Messages & Comments */}
              <div
                className={`w-full md:w-3/4 md:flex-1 md:min-w-0 md:h-full flex-col min-h-0 overflow-hidden bg-[#F5F6F8] ${
                  selectedIncident ? 'flex' : 'hidden md:flex'
                }`}
              >
                {selectedIncident ? (
                  <div className="flex-1 min-h-0 h-full flex flex-col overflow-hidden">
                    {/* Incident Header */}
                    <div className="p-4 bg-white border-b border-slate-200 space-y-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSelectedIncident(null)}
                        className="md:hidden inline-flex items-center gap-1.5 text-xs font-bold text-[#001558] hover:underline cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Volver a casos</span>
                      </button>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`font-mono font-black text-xs px-2 py-0.5 rounded ${getTicketCodeBadgeClass(
                                selectedIncident.status
                              )}`}
                            >
                              {selectedIncident.ticketNumber}
                            </span>
                            <span className="text-xs px-2 py-0.5 rounded bg-[#EEF2FF] text-[#001558] font-bold border border-[#001558]/20">
                              {getTicketCategoryLabel(selectedIncident.category)}
                            </span>
                            <span
                              className={`text-[10px] px-2 py-0.5 rounded font-bold border ${getIncidentStatusBadge(
                                selectedIncident.status
                              )}`}
                            >
                              {selectedIncident.status}
                            </span>
                          </div>
                          <h3 className="text-sm font-black text-[#001558] mt-1.5">
                            {selectedIncident.title}
                          </h3>
                        </div>

                        {/* Status Switcher */}
                        {canManageCrm && (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <select
                              aria-label="Cambiar estado del ticket"
                              value={selectedIncident.status}
                              onChange={(e) =>
                                void handleUpdateIncidentStatus(e.target.value)
                              }
                              className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-[#001558] focus:border-[#001558] focus:outline-none cursor-pointer"
                            >
                              <option value="ABIERTA">Abierta</option>
                              <option value="EN_PROCESO">En Proceso</option>
                              <option value="ESPERANDO_RESPUESTA">Esperando Respuesta</option>
                              <option value="RESUELTA">Resuelta</option>
                              <option value="CERRADA">Cerrada</option>
                            </select>
                            <select
                              aria-label="Cambiar categoría del ticket"
                              value={selectedIncident.category}
                              onChange={(e) =>
                                void handleUpdateIncidentCategory(e.target.value)
                              }
                              className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-[#001558] focus:border-[#001558] focus:outline-none cursor-pointer"
                            >
                              {PORTAL_TICKET_CATEGORIES.map((c) => (
                                <option key={c.value} value={c.value}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                            {selectedIncident.status !== 'RESUELTA' &&
                              selectedIncident.status !== 'CERRADA' && (
                                <button
                                  onClick={() =>
                                    void handleUpdateIncidentStatus(
                                      'RESUELTA',
                                      'Resuelto satisfactoriamente por el equipo.'
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition cursor-pointer"
                                >
                                  Marcar Resuelta
                                </button>
                              )}
                          </div>
                        )}
                      </div>

                      {/* Assignee Row */}
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F8FAFC] px-3 py-2 rounded-xl border border-slate-200 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <User className="w-3.5 h-3.5 text-[#001558] shrink-0" aria-hidden="true" />
                          <span className="text-[11px] font-bold text-slate-600 shrink-0">
                            Asignado a:
                          </span>
                          {canManageCrm ? (
                            <select
                              aria-label="Asignar ticket a usuario"
                              disabled={updatingAssignee}
                              value={selectedIncident.assignedToId || ''}
                              onChange={(e) =>
                                void handleUpdateIncidentAssignee(e.target.value)
                              }
                              className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-[11px] font-bold text-[#001558] focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none disabled:opacity-50"
                            >
                              <option value="">Sin asignar</option>
                              {assignableUsers.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="font-bold text-[#001558] truncate">
                              {selectedIncident.assignedTo?.name || 'Sin asignar'}
                            </span>
                          )}
                        </div>
                        {canManageCrm &&
                          currentUser &&
                          selectedIncident.assignedToId !== currentUser.id && (
                            <button
                              type="button"
                              disabled={updatingAssignee}
                              onClick={() =>
                                void handleUpdateIncidentAssignee(currentUser.id)
                              }
                              className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#FFFBF0] border border-[#FEB135] text-[#001558] text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                            >
                              Asignarme
                            </button>
                          )}
                      </div>

                      {/* Participant Snapshot */}
                      {selectedIncident.participant && (
                        <div className="bg-[#FFFBF0] p-2.5 rounded-xl border border-[#FEB135]/40 border-l-4 border-l-[#FEB135] text-xs flex items-center justify-between">
                          <div>
                            <span className="font-bold text-[#001558] block">
                              {selectedIncident.participant.firstName} {selectedIncident.participant.lastName}
                            </span>
                            <span className="text-[11px] text-slate-600">
                              RUT: {selectedIncident.participant.rut}
                              {selectedIncident.participant.email
                                ? ` • Contacto: ${selectedIncident.participant.email}`
                                : ''}
                            </span>
                          </div>
                          {onSelectParticipant && selectedIncident.participant.id && (
                            <button
                              onClick={() => onSelectParticipant(selectedIncident.participant!.id)}
                              className="text-xs font-bold text-[#001558] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <span>Ver Ficha</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Incident Timeline, Linked Emails & Comments */}
                    <div className="flex-1 min-h-0 p-4 overflow-y-auto overscroll-contain space-y-4">
                      {/* Original Description */}
                      <div className="bg-white border border-slate-200 p-3.5 rounded-xl text-xs space-y-2 shadow-2xs">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                          Descripción Inicial del Caso
                        </span>
                        <p className="text-slate-700 whitespace-pre-wrap leading-relaxed">
                          {selectedIncident.description ||
                            (loadingIncidentDetail ? 'Cargando detalle del caso...' : '')}
                        </p>
                      </div>

                      {loadingIncidentDetail && (
                        <div className="flex items-center gap-2 text-xs text-slate-500 py-1">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#001558]" />
                          <span>Cargando correos vinculados y bitácora...</span>
                        </div>
                      )}

                      {/* Linked Emails */}
                      {selectedIncident.messages && selectedIncident.messages.length > 0 && (
                        <div className="space-y-2">
                          <span className="text-xs font-bold text-[#001558] uppercase tracking-wider flex items-center gap-1.5">
                            <Mail className="w-3.5 h-3.5 text-[#FEB135]" />
                            Conversaciones/Correos Vinculados al Caso (
                            {formatConversationEmailPair(
                              new Set(
                                selectedIncident.messages.map(
                                  (m) => m.googleThreadId?.trim() || `msg:${m.id}`
                                )
                              ).size,
                              selectedIncident.messages.length
                            )}
                            )
                          </span>
                          {selectedIncident.messages.map((msg) => {
                            const isSent = Boolean(
                              msg.isSent ||
                                (typeof msg.labels === 'string' &&
                                  msg.labels.includes('"SENT"'))
                            );
                            const gmailRef =
                              msg.googleThreadId?.trim() ||
                              msg.googleMessageId?.trim();
                            const gmailUrl = gmailRef
                              ? `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(gmailRef)}`
                              : null;

                            return (
                              <div
                                key={msg.id}
                                className={`border p-3 rounded-xl text-xs space-y-1.5 shadow-2xs ${
                                  isSent
                                    ? 'bg-[#EEF2FF]/70 border-[#001558]/20 ml-3 sm:ml-6'
                                    : 'bg-white border-slate-200 mr-3 sm:mr-6'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 pb-1 border-b border-slate-100">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase shrink-0 ${
                                        isSent
                                          ? 'bg-[#001558] text-white'
                                          : 'bg-[#FFF8E1] text-[#001558] border border-[#FEB135]'
                                      }`}
                                    >
                                      {isSent ? 'Enviado' : 'Recibido'}
                                    </span>
                                    <strong className="text-[#001558] truncate">
                                      {msg.senderName || msg.senderEmail}
                                    </strong>
                                  </div>
                                  <span className="shrink-0">
                                    {new Date(msg.date).toLocaleString('es-CL')}
                                  </span>
                                </div>
                                <p className="font-bold text-slate-800">{msg.subject}</p>
                                {(msg.bodyText || msg.snippet) && (
                                  <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed break-words">
                                    {msg.bodyText || msg.snippet}
                                  </p>
                                )}
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                  <p className="text-[11px] text-slate-500 italic">
                                    Referencia almacenada (
                                    {msg.googleThreadId
                                      ? `Hilo: ${msg.googleThreadId}`
                                      : msg.googleMessageId}
                                    )
                                  </p>
                                  {gmailUrl && (
                                    <a
                                      href={gmailUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EEF2FF] hover:bg-[#001558] text-[#001558] hover:text-white border border-[#001558]/20 text-[11px] font-bold transition-colors shrink-0"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                      <span>Abrir en Gmail</span>
                                    </a>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Timeline Comments */}
                      <div className="space-y-2.5">
                        <span className="text-xs font-bold text-[#001558] uppercase tracking-wider block">
                          Bitácora, Notas y Mensajes ({selectedIncident.comments?.length || 0})
                        </span>

                        {!selectedIncident.comments || selectedIncident.comments.length === 0 ? (
                          <p className="text-xs text-slate-500 bg-white border border-slate-200 rounded-xl p-3">
                            Aún no hay comentarios registrados en este caso.
                          </p>
                        ) : (
                          selectedIncident.comments.map((c: IncidentCommentDTO) => {
                            const fromParticipant = !c.userId && !c.isInternal;
                            const isPublicReply = Boolean(c.userId) && !c.isInternal;
                            return (
                              <div
                                key={c.id}
                                className={`border p-3 rounded-xl text-xs space-y-1 shadow-2xs ${
                                  fromParticipant
                                    ? 'bg-[#FFFBF0] border-[#FEB135]/70'
                                    : isPublicReply
                                      ? 'bg-[#EEF2FF] border-[#001558]/20'
                                      : 'bg-white border-slate-200'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                                  <span className="flex items-center gap-1.5 min-w-0">
                                    <strong className="text-[#001558] truncate">{c.authorName}</strong>
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase border shrink-0 ${
                                        fromParticipant
                                          ? 'bg-[#FEB135] text-[#001558] border-[#FEB135]'
                                          : isPublicReply
                                            ? 'bg-[#001558] text-white border-[#001558]'
                                            : 'bg-slate-100 text-slate-600 border-slate-200'
                                      }`}
                                    >
                                      {fromParticipant
                                        ? 'Participante (Portal)'
                                        : isPublicReply
                                          ? 'Respuesta visible'
                                          : 'Nota interna'}
                                    </span>
                                  </span>
                                  <span className="shrink-0">{new Date(c.createdAt).toLocaleString('es-CL')}</span>
                                </div>
                                <p className="text-slate-700 whitespace-pre-wrap">{c.content}</p>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* New Comment Input */}
                    {canManageCrm && (
                      <form
                        onSubmit={handleAddComment}
                        className="p-3 bg-white border-t border-slate-200 space-y-2 shrink-0"
                      >
                        <div className="flex gap-2">
                          <input
                            type="text"
                            placeholder={
                              commentIsPublic
                                ? 'Respuesta que verá el participante en su portal...'
                                : 'Escribir nota interna del equipo...'
                            }
                            value={newComment}
                            onChange={(e) => setNewComment(e.target.value)}
                            className="flex-1 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={submittingComment || !newComment.trim()}
                            className="bg-[#001558] hover:bg-[#0b2370] text-white font-bold text-xs px-4 py-2 rounded-xl transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5 text-[#FEB135]" />
                            <span>{commentIsPublic ? 'Responder' : 'Agregar'}</span>
                          </button>
                        </div>
                        <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={commentIsPublic}
                            onChange={(e) => setCommentIsPublic(e.target.checked)}
                            className="w-3.5 h-3.5 accent-[#001558]"
                          />
                          Visible para el participante en su Portal (si no, queda como nota interna)
                        </label>
                      </form>
                    )}
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-8 text-center text-slate-500 space-y-2">
                    <Ticket className="w-10 h-10 text-slate-400 stroke-1" />
                    <p className="text-xs">
                      Selecciona una incidencia para ver los detalles, correos vinculados, notas internas y gestionar su resolución.
                    </p>
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'bulk' && (
            <BulkEmailPanel
              eventId={activeEvent?.id}
              userEmail={currentUser?.email}
              canManageCrm={canManageCrm}
            />
          )}
        </div>
      </div>
  );

  return (
    <>
      {embedded ? (
        <div className="space-y-4">
          {/* Franja superior compacta con 4 mini KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div
              className="bg-white border border-slate-200 rounded-2xl px-4 py-3 shadow-xs flex items-center justify-between gap-3"
              title="Conversaciones (hilos) / Correos individuales"
            >
              <div>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Conversaciones / Correos
                </p>
                <p className="text-xl font-black text-[#001558] mt-0.5 tabular-nums">
                  {formatConversationEmailPair(
                    inboxMetrics.totalThreads,
                    inboxMetrics.total
                  )}
                </p>
              </div>
              <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] border border-[#001558]/15 text-[#001558] flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4" />
              </div>
            </div>

            <div
              className="bg-white border border-slate-200 rounded-2xl px-4 py-3 shadow-xs flex items-center justify-between gap-3"
              title="Conversaciones (hilos) / Correos individuales pendientes de vincular"
            >
              <div>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Sin vincular (conv./correos)
                </p>
                <p className="text-xl font-black text-[#001558] mt-0.5 tabular-nums">
                  {formatConversationEmailPair(
                    inboxMetrics.unassociatedThreads,
                    inboxMetrics.unassociated
                  )}
                </p>
              </div>
              <div className="w-9 h-9 rounded-xl bg-[#FFF8E1] border border-[#FEB135] text-[#001558] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 shadow-xs flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Casos abiertos / en proceso
                </p>
                <p className="text-xl font-black text-[#001558] mt-0.5">
                  {openCasesCount.toLocaleString('es-CL')}
                </p>
              </div>
              <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] border border-[#001558]/15 text-[#001558] flex items-center justify-center shrink-0">
                <Ticket className="w-4 h-4" />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 shadow-xs flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Casos resueltos
                </p>
                <p className="text-xl font-black text-emerald-700 mt-0.5">
                  {incidentMetrics.RESUELTA.toLocaleString('es-CL')}
                </p>
              </div>
              <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>
          </div>

          {workspaceCard}
        </div>
      ) : (
        workspaceCard
      )}

      {/* Modal: Nueva Interfaz de Hilo en Vivo (Gmail API) */}
      {showThreadModal && selectedMessage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-[#001558]/50 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowThreadModal(false);
            }
          }}
        >
          <div
            ref={threadDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={selectedMessage.subject}
            className="bg-white border border-slate-200 w-full max-w-4xl max-h-[90vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col"
          >
            {/* Header */}
            <div className="bg-[#001558] text-white px-5 py-4 border-b-4 border-b-[#FEB135] flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#FEB135] text-[#001558] text-[10px] font-black uppercase">
                    {liveFromGmail ? 'Hilo en vivo • Gmail' : 'Referencia de Hilo'}
                  </span>
                  {selectedMessage.googleThreadId && (
                    <span className="text-[11px] font-mono text-slate-200">
                      Thread: {selectedMessage.googleThreadId}
                    </span>
                  )}
                </div>
                <h3 className="text-base sm:text-lg font-black text-white leading-snug">
                  {selectedMessage.subject}
                </h3>
                <p className="text-xs text-slate-200">
                  De: <strong className="text-white">{selectedMessage.senderName || selectedMessage.senderEmail}</strong>{' '}
                  <span className="text-slate-300">&lt;{selectedMessage.senderEmail}&gt;</span>
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {gmailThreadUrl && (
                  <a
                    href={gmailThreadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#FEB135]" />
                    <span className="hidden sm:inline">Abrir en Gmail</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setShowThreadModal(false)}
                  aria-label="Cerrar hilo"
                  className="text-white/80 hover:text-white p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Action & Participant Toolbar */}
            <div className="px-5 py-3 bg-[#F5F6F8] border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                {selectedMessage.participant ? (
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                      <User className="w-3.5 h-3.5 text-emerald-600" />
                      {selectedMessage.participant.firstName} {selectedMessage.participant.lastName} ({selectedMessage.participant.rut})
                    </span>
                    {onSelectParticipant && selectedMessage.participant.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowThreadModal(false);
                          onSelectParticipant(selectedMessage.participant!.id);
                        }}
                        className="text-xs font-extrabold text-[#001558] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        Ver Ficha
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ) : (
                  <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                    Correo aún no asociado a un participante
                  </span>
                )}

                {selectedMessage.ticket && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowThreadModal(false);
                      void handleOpenIncidentByReference(selectedMessage.ticket!);
                    }}
                    title={`Ver detalle del ticket ${selectedMessage.ticket.ticketNumber}`}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer ${getTicketCodeBadgeClass(
                      selectedMessage.ticket.status,
                      true
                    )}`}
                  >
                    <Ticket className="w-3.5 h-3.5 shrink-0" />
                    <span>{selectedMessage.ticket.ticketNumber}</span>
                  </button>
                )}
              </div>

              {canManageCrm && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMessageToAssociate(selectedMessage);
                      setParticipantCandidates([]);
                      setParticipantSearch('');
                      setShowAssociateModal(true);
                    }}
                    className={
                      selectedMessage.participantId
                        ? 'px-3 py-1.5 rounded-xl bg-white hover:bg-[#EEF2FF] text-[#001558] border border-[#001558]/30 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors'
                        : 'px-3 py-1.5 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer'
                    }
                  >
                    <Link2
                      className={`w-3.5 h-3.5 ${
                        selectedMessage.participantId ? 'text-[#001558]' : 'text-[#FEB135]'
                      }`}
                    />
                    {selectedMessage.participantId ? 'Cambiar Participante' : 'Asociar a Participante'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenLinkTicketModal(selectedMessage)}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#EEF2FF] text-[#001558] border border-[#001558]/30 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Link2 className="w-3.5 h-3.5 text-[#001558]" />
                    {selectedMessage.ticketId ? 'Cambiar Ticket' : 'Vincular a Ticket'}
                  </button>
                  {!selectedMessage.ticketId && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowThreadModal(false);
                        handleOpenTicketFromMessage(selectedMessage);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#FEB135] hover:bg-[#e59c22] text-[#001558] text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Ticket className="w-3.5 h-3.5" />
                      Crear Incidencia CRM
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setThreadToDelete(selectedMessage)}
                    className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Eliminar
                  </button>
                </div>
              )}
            </div>

            {/* Live Thread Messages */}
            <div className="flex-1 overflow-y-auto p-5 bg-[#F5F6F8] space-y-3">
              {loadingThread ? (
                <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-[#001558] text-xs font-bold">
                  <Loader2 className="w-7 h-7 animate-spin" />
                  <span>Consultando conversación completa en Google Workspace...</span>
                </div>
              ) : (
                <>
                  {liveThreadError && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                      {liveThreadError}
                    </div>
                  )}

                  {threadMessages.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs text-slate-500">
                      No se encontraron mensajes para mostrar en este hilo.
                    </div>
                  ) : (
                    threadMessages.map((msg, idx) => {
                      const isSent = Boolean(msg.isSent);
                      return (
                        <div
                          key={msg.id || `${idx}`}
                          className={`border rounded-2xl p-4 space-y-2 shadow-2xs ${
                            isSent
                              ? 'bg-[#EEF2FF] border-[#001558]/20 ml-4 sm:ml-8'
                              : 'bg-white border-slate-200 mr-4 sm:mr-8'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-2 border-b border-slate-200/80">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                                  isSent
                                    ? 'bg-[#001558] text-white'
                                    : 'bg-[#FFF8E1] text-[#001558] border border-[#FEB135]'
                                }`}
                              >
                                {isSent ? 'Enviado (Gmail)' : 'Recibido'}
                              </span>
                              <span className="font-bold text-[#001558] truncate">
                                #{idx + 1} {msg.senderName || msg.senderEmail}
                              </span>
                              <span className="text-[11px] text-slate-500 truncate">
                                &lt;{msg.senderEmail}&gt;
                              </span>
                            </div>
                            <span className="text-[11px] text-slate-500 shrink-0">
                              {new Date(msg.date).toLocaleString('es-CL')}
                            </span>
                          </div>

                          {msg.bodyText || msg.snippet ? (
                            <div className="text-xs sm:text-sm text-slate-700 whitespace-pre-wrap leading-relaxed font-sans break-words">
                              {msg.bodyText || msg.snippet}
                            </div>
                          ) : (
                            <p className="text-xs text-slate-500 italic">
                              El contenido del correo no se almacena en la base de datos y se consulta en vivo desde Google Workspace.
                            </p>
                          )}

                          {msg.hasAttachments && (
                            <div className="pt-1 text-[11px] text-[#001558] font-semibold flex items-center gap-1.5">
                              <span>📎 Contiene archivos adjuntos (ábrelo en Gmail para descargarlos)</span>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal para Crear / Convertir en Incidencia */}
      {showNewTicketModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#001558]/40 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submittingTicket) {
              setShowNewTicketModal(false);
            }
          }}
        >
          <div
            ref={newTicketDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={ticketFromMessage ? 'Convertir Correo en Incidencia' : 'Nueva Incidencia CRM'}
            className="bg-white border border-slate-200 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="bg-[#001558] px-6 py-4 border-b-4 border-b-[#FEB135] flex items-center justify-between">
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <Ticket className="w-4 h-4 text-[#FEB135]" />
                {ticketFromMessage ? 'Convertir Correo en Incidencia' : 'Nueva Incidencia CRM'}
              </h3>
              <button
                type="button"
                aria-label="Cerrar diálogo de incidencia"
                onClick={() => setShowNewTicketModal(false)}
                className="text-slate-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTicket} className="p-6 space-y-3">
              {newTicketError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{newTicketError}</span>
                </div>
              )}

              {/* Selector opcional de participante cuando es incidencia independiente */}
              {!ticketFromMessage && (
                <div className="space-y-2">
                  <label
                    htmlFor="crm-ticket-participant-search"
                    className="block text-[11px] font-bold text-slate-700"
                  >
                    Participante Asociado (Opcional)
                  </label>
                  {selectedNewTicketParticipant ? (
                    <div className="bg-[#FFFBF0] border border-[#FEB135]/40 border-l-4 border-l-[#FEB135] rounded-xl p-3 flex items-center justify-between text-xs">
                      <div>
                        <strong className="text-[#001558] block">
                          {selectedNewTicketParticipant.firstName} {selectedNewTicketParticipant.lastName}
                        </strong>
                        <span className="text-[11px] text-slate-600 font-mono">
                          RUT: {selectedNewTicketParticipant.rut}
                          {selectedNewTicketParticipant.email ? ` • ${selectedNewTicketParticipant.email}` : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedNewTicketParticipant(null);
                          setNewTicketParticipantId('');
                          setNewTicketParticipantQuery('');
                          setNewTicketParticipantCandidates([]);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[#001558] hover:bg-slate-50 font-bold text-[11px] cursor-pointer"
                      >
                        Cambiar
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                        <input
                          id="crm-ticket-participant-search"
                          type="text"
                          placeholder="Buscar participante por nombre, apellido o RUT..."
                          value={newTicketParticipantQuery}
                          onChange={(e) => searchNewTicketCandidates(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-lg pl-9 pr-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                        />
                      </div>
                      {(searchingTicketCandidates || newTicketParticipantQuery.trim().length >= 2) && (
                        <div className="max-h-40 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded-xl bg-[#F5F6F8]">
                          {searchingTicketCandidates ? (
                            <div className="p-3 text-center text-xs text-slate-500">Buscando participantes...</div>
                          ) : newTicketParticipantCandidates.length === 0 ? (
                            <div className="p-3 text-center text-xs text-slate-500">
                              No se encontraron participantes
                            </div>
                          ) : (
                            newTicketParticipantCandidates.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => {
                                  setSelectedNewTicketParticipant(p);
                                  setNewTicketParticipantId(p.id);
                                  setNewTicketParticipantCandidates([]);
                                  setNewTicketError(null);
                                }}
                                className="w-full p-2.5 hover:bg-white cursor-pointer flex items-center justify-between text-left text-xs transition"
                              >
                                <div>
                                  <strong className="text-[#001558] block">
                                    {p.firstName} {p.lastName}
                                  </strong>
                                  <span className="text-[11px] text-slate-500">
                                    RUT: {p.rut} {p.email ? `• ${p.email}` : ''}
                                  </span>
                                </div>
                                <span className="px-2 py-0.5 rounded bg-[#001558] text-white font-bold text-[10px]">
                                  Seleccionar
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label
                  htmlFor="crm-ticket-title"
                  className="block text-[11px] font-bold text-slate-700 mb-1"
                >
                  Título del Caso *
                </label>
                <input
                  id="crm-ticket-title"
                  type="text"
                  required
                  value={newTicketTitle}
                  onChange={(e) => setNewTicketTitle(e.target.value)}
                  placeholder="Ej: Consulta sobre estado de cuota o ficha médica"
                  className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="crm-ticket-category"
                    className="block text-[11px] font-bold text-slate-700 mb-1"
                  >
                    Categoría
                  </label>
                  <select
                    id="crm-ticket-category"
                    value={newTicketCategory}
                    onChange={(e) => setNewTicketCategory(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-800 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                  >
                    {PORTAL_TICKET_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="crm-ticket-priority"
                    className="block text-[11px] font-bold text-slate-700 mb-1"
                  >
                    Prioridad
                  </label>
                  <select
                    id="crm-ticket-priority"
                    value={newTicketPriority}
                    onChange={(e) => setNewTicketPriority(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-800 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                  >
                    <option value="BAJA">Baja</option>
                    <option value="MEDIA">Media</option>
                    <option value="ALTA">Alta</option>
                    <option value="URGENTE">Urgente</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="crm-ticket-assignee"
                  className="block text-[11px] font-bold text-slate-700 mb-1"
                >
                  Asignar a (Responsable)
                </label>
                <select
                  id="crm-ticket-assignee"
                  value={newTicketAssignedToId}
                  onChange={(e) => setNewTicketAssignedToId(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-800 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                >
                  <option value="">Sin asignar</option>
                  {currentUser && (
                    <option value={currentUser.id}>
                      Asignarme a mí ({currentUser.name})
                    </option>
                  )}
                  {assignableUsers
                    .filter((u) => u.id !== currentUser?.id)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.email})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="crm-ticket-description"
                  className="block text-[11px] font-bold text-slate-700 mb-1"
                >
                  Descripción / Notas
                </label>
                <textarea
                  id="crm-ticket-description"
                  rows={4}
                  value={newTicketDescription}
                  onChange={(e) => setNewTicketDescription(e.target.value)}
                  placeholder="Detalle del caso o solicitud..."
                  className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowNewTicketModal(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingTicket}
                  className="px-5 py-2 bg-[#001558] hover:bg-[#0b2370] text-white font-bold text-xs rounded-lg transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {submittingTicket && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Guardar Incidencia</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Asociación Manual de Correo a Participante */}
      {showAssociateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#001558]/40 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowAssociateModal(false);
            }
          }}
        >
          <div
            ref={associateDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Asociar Correo a un Participante"
            className="bg-white border border-slate-200 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="bg-[#001558] px-6 py-4 border-b-4 border-b-[#FEB135] flex items-center justify-between">
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#FEB135]" />
                {messageToAssociate?.participantId
                  ? 'Cambiar Participante Asociado al Hilo'
                  : 'Asociar Correo a un Participante'}
              </h3>
              <button
                type="button"
                aria-label="Cerrar diálogo de asociación"
                onClick={() => setShowAssociateModal(false)}
                className="text-slate-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-3">
              <p className="text-xs text-slate-600">
                Correo remitente:{' '}
                <strong className="text-[#001558]">{messageToAssociate?.senderEmail}</strong>
              </p>
              {messageToAssociate?.participant && (
                <p className="text-xs text-slate-600">
                  Asociado actualmente a:{' '}
                  <strong className="text-emerald-800">
                    {messageToAssociate.participant.firstName}{' '}
                    {messageToAssociate.participant.lastName} ({messageToAssociate.participant.rut})
                  </strong>
                </p>
              )}

              <div>
                <label
                  htmlFor="crm-associate-search"
                  className="block text-[11px] font-bold text-slate-700 mb-1"
                >
                  Buscar Participante por RUT, Nombre o Apellido:
                </label>
                <input
                  id="crm-associate-search"
                  type="text"
                  placeholder="Ej: 21.345.678-4 o Sepúlveda..."
                  value={participantSearch}
                  onChange={(e) => searchCandidates(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                />
              </div>

              {/* Candidates List */}
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded-xl bg-[#F5F6F8]">
                {searchingCandidates ? (
                  <div className="p-4 text-center text-xs text-slate-500">Buscando...</div>
                ) : participantCandidates.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-500">
                    {participantSearch.length >= 2
                      ? 'No se encontraron participantes'
                      : 'Ingresa al menos 2 caracteres'}
                  </div>
                ) : (
                  participantCandidates.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => void handleAssociateParticipant(p.id)}
                      className="w-full text-left p-3 hover:bg-white cursor-pointer flex items-center justify-between text-xs transition"
                    >
                      <div>
                        <strong className="text-[#001558] block">
                          {p.firstName} {p.lastName}
                        </strong>
                        <span className="text-[11px] text-slate-500">
                          RUT: {p.rut} {p.email ? `• ${p.email}` : ''}
                        </span>
                      </div>
                      <span className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold text-[10px] shrink-0">
                        Vincular
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Vinculación de Hilo a Ticket Existente */}
      {showLinkTicketModal && messageToLinkTicket && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#001558]/40 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !linkingTicket) {
              setShowLinkTicketModal(false);
            }
          }}
        >
          <div
            ref={linkTicketDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={
              messageToLinkTicket.ticketId
                ? 'Cambiar Ticket Vinculado'
                : 'Vincular Hilo a Ticket Existente'
            }
            className="bg-white border border-slate-200 w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="bg-[#001558] px-6 py-4 border-b-4 border-b-[#FEB135] flex items-center justify-between">
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <Ticket className="w-4 h-4 text-[#FEB135]" />
                {messageToLinkTicket.ticketId
                  ? 'Cambiar Ticket Vinculado'
                  : 'Vincular Hilo a Ticket Existente'}
              </h3>
              <button
                type="button"
                aria-label="Cerrar diálogo de vinculación a ticket"
                disabled={linkingTicket}
                onClick={() => setShowLinkTicketModal(false)}
                className="text-slate-200 hover:text-white cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-3">
              <div className="text-xs text-slate-600 space-y-0.5">
                <p className="line-clamp-1">
                  Hilo:{' '}
                  <strong className="text-[#001558]">
                    {messageToLinkTicket.subject}
                  </strong>
                </p>
                <p className="text-[11px] text-slate-500">
                  Remitente: {messageToLinkTicket.senderName || messageToLinkTicket.senderEmail}{' '}
                  &lt;{messageToLinkTicket.senderEmail}&gt;
                </p>
              </div>

              {messageToLinkTicket.ticket && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#EEF2FF] border border-[#001558]/20 text-xs">
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">
                      Ticket actualmente vinculado
                    </span>
                    <span className="font-bold text-[#001558] truncate block">
                      {messageToLinkTicket.ticket.ticketNumber} —{' '}
                      {messageToLinkTicket.ticket.title}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={linkingTicket}
                    onClick={() => void handleLinkTicket(null)}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-red-50 border border-red-200 text-red-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    <Unlink className="w-3 h-3" />
                    Desvincular
                  </button>
                </div>
              )}

              <div>
                <label
                  htmlFor="crm-link-ticket-search"
                  className="block text-[11px] font-bold text-slate-700 mb-1"
                >
                  Buscar ticket por N° de ticket, título, participante o RUT:
                </label>
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="crm-link-ticket-search"
                    type="text"
                    placeholder="Buscar por N° ticket (ej: 0028), título, participante o RUT..."
                    value={linkTicketSearch}
                    onChange={(e) => searchLinkTickets(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-lg pl-9 pr-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                  />
                </div>
              </div>

              {/* Ticket Candidates List */}
              <div className="max-h-64 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded-xl bg-[#F5F6F8]">
                {searchingLinkTickets ? (
                  <div className="p-4 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#001558]" />
                    <span>Buscando tickets...</span>
                  </div>
                ) : linkTicketCandidates.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-500">
                    {linkTicketSearch.trim()
                      ? 'No se encontraron tickets con esa búsqueda.'
                      : 'No hay tickets registrados en este evento.'}
                  </div>
                ) : (
                  linkTicketCandidates.map((inc) => {
                    const isCurrent = inc.id === messageToLinkTicket.ticketId;
                    return (
                      <button
                        type="button"
                        key={inc.id}
                        disabled={linkingTicket || isCurrent}
                        onClick={() => void handleLinkTicket(inc.id)}
                        className={`w-full text-left p-3 flex items-center justify-between gap-3 text-xs transition ${
                          isCurrent
                            ? 'bg-emerald-50/70 cursor-default'
                            : 'hover:bg-white cursor-pointer disabled:opacity-50'
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`font-mono font-bold text-[11px] px-1.5 py-0.5 rounded ${getTicketCodeBadgeClass(
                                inc.status
                              )}`}
                            >
                              {inc.ticketNumber}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${getIncidentStatusBadge(
                                inc.status
                              )}`}
                            >
                              {inc.status}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[#EEF2FF] text-[#001558] border border-[#001558]/20 text-[10px] font-semibold">
                              {getTicketCategoryLabel(inc.category)}
                            </span>
                          </div>
                          <strong className="text-[#001558] block truncate">
                            {inc.title}
                          </strong>
                          {inc.participant && (
                            <span className="text-[11px] text-slate-500 block truncate">
                              {inc.participant.firstName} {inc.participant.lastName} (
                              {inc.participant.rut})
                            </span>
                          )}
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded font-bold text-[10px] shrink-0 ${
                            isCurrent
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                              : 'bg-[#001558] text-white'
                          }`}
                        >
                          {isCurrent ? 'Vinculado' : 'Vincular'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Modal de Confirmación para Desconectar Google */}
      <ConfirmDialog
        isOpen={accountToDisconnect !== null}
        title="Desconectar cuenta Google Workspace"
        description={`¿Deseas desconectar ${accountToDisconnect?.email || 'esta cuenta de Google Workspace'}? El equipo dejará de poder sincronizar correos y enviar Magic Links desde ella hasta reconectarla.`}
        confirmLabel="Sí, desconectar"
        cancelLabel="Cancelar"
        variant="danger"
        loading={disconnectingGoogle}
        onCancel={() => setAccountToDisconnect(null)}
        onConfirm={() => {
          if (accountToDisconnect) {
            const targetId = accountToDisconnect.id;
            setAccountToDisconnect(null);
            void handleDisconnectGoogle(targetId);
          }
        }}
      />

      <ConfirmDialog
        isOpen={threadToDelete !== null}
        title="Eliminar hilo de correo"
        description={`¿Estás seguro de eliminar el hilo "${threadToDelete?.subject || 'sin asunto'}" de la base de datos de la aplicación? Esta acción realiza un borrado lógico (no elimina los correos en Gmail).`}
        confirmLabel="Sí, eliminar"
        cancelLabel="Cancelar"
        variant="danger"
        loading={deletingThread}
        onCancel={() => setThreadToDelete(null)}
        onConfirm={() => {
          if (threadToDelete) {
            void handleDeleteThread(threadToDelete);
          }
        }}
      />
    </>
  );
}

export function InboxAndIncidentsModal({
  isOpen,
  onClose,
  activeEvent,
  currentUser,
  permissions,
  onSelectParticipant,
}: InboxAndIncidentsModalProps) {
  const modalContainerRef = useRef<HTMLDivElement>(null);

  useDialogA11y({
    isOpen,
    onClose,
    containerRef: modalContainerRef,
  });

  if (!isOpen) return null;

  return (
    <div
      ref={modalContainerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Centro de Comunicaciones e Incidencias CRM"
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-[#001558]/40 backdrop-blur-xs"
    >
      <CrmWorkspace
        activeEvent={activeEvent}
        currentUser={currentUser}
        permissions={permissions}
        onSelectParticipant={onSelectParticipant}
        embedded={false}
        onClose={onClose}
      />
    </div>
  );
}
