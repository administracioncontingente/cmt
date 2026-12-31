'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Flag,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AppShell, useAppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/ToastProvider';

interface UnitMemberDTO {
  id: string;
  rut: string;
  fullName: string;
  contingentRole: string;
  isAdult: boolean;
  isPatrolLeaderAdult: boolean;
  isUnitLeader: boolean;
  email: string | null;
  phone: string | null;
  scoutGroup: string | null;
  scoutDistrict: string | null;
}

interface PatrolGroupBucket {
  groupKey: string;
  groupName: string;
  districtName: string | null;
  displayName: string;
  members: UnitMemberDTO[];
  adultCount: number;
  hasUnitLeader: boolean;
  hasPatrolLeaderAdult: boolean;
}

function formatDistrictGroup(
  scoutDistrict: string | null | undefined,
  scoutGroup: string | null | undefined
): string {
  const district = scoutDistrict?.trim() || '';
  const group = scoutGroup?.trim() || 'Sin Grupo';
  return district ? `${district} - ${group}` : group;
}

function groupPatrolMembers(members: UnitMemberDTO[]): PatrolGroupBucket[] {
  const map = new Map<string, PatrolGroupBucket>();
  for (const m of members) {
    const districtName = m.scoutDistrict?.trim() || null;
    const groupName = m.scoutGroup?.trim() || 'Sin Grupo';
    const displayName = formatDistrictGroup(districtName, groupName);
    const groupKey = `${districtName || ''}::${groupName}`;
    const existing = map.get(groupKey);
    if (existing) {
      existing.members.push(m);
      if (m.isAdult) existing.adultCount++;
      if (m.isUnitLeader) existing.hasUnitLeader = true;
      if (m.isPatrolLeaderAdult) existing.hasPatrolLeaderAdult = true;
    } else {
      map.set(groupKey, {
        groupKey,
        groupName,
        districtName,
        displayName,
        members: [m],
        adultCount: m.isAdult ? 1 : 0,
        hasUnitLeader: m.isUnitLeader,
        hasPatrolLeaderAdult: m.isPatrolLeaderAdult,
      });
    }
  }
  return [...map.values()].sort((a, b) => {
    const aIsNone = a.groupName === 'Sin Grupo';
    const bIsNone = b.groupName === 'Sin Grupo';
    if (aIsNone && !bIsNone) return 1;
    if (!aIsNone && bIsNone) return -1;
    return a.displayName.localeCompare(b.displayName, 'es', { sensitivity: 'base' });
  });
}

type MoveModalState =
  | {
      mode: 'member';
      member: UnitMemberDTO;
      currentUnitName: string;
      currentPatrolName: string;
    }
  | {
      mode: 'group';
      groupName: string;
      members: UnitMemberDTO[];
      currentUnitName: string;
      currentPatrolName: string;
    };

interface PatrolDTO {
  patrolId: string | null;
  patrolName: string;
  patrolCode: string | null;
  maxCapacity: number;
  notes: string | null;
  isAssignedPatrol: boolean;
  memberCount: number;
  adultCount: number;
  hasMultipleAdults: boolean;
  needsPatrolLeaderSelection: boolean;
  patrolLeaderAdult: UnitMemberDTO | null;
  adults: UnitMemberDTO[];
  members: UnitMemberDTO[];
}

interface UnitDTO {
  unitId: string | null;
  unitName: string;
  code: string | null;
  territorium: string | null;
  notes: string | null;
  isAssignedUnit: boolean;
  memberCount: number;
  adultCount: number;
  unitLeader: UnitMemberDTO | null;
  unitAdults: UnitMemberDTO[];
  patrols: PatrolDTO[];
}

interface UnitsResponse {
  permissions: { canView: boolean; canManage: boolean };
  summary: {
    totalUnits: number;
    unitsWithoutLeader: number;
    totalPatrols: number;
    patrolsWithMultiAdults: number;
    patrolsMultiAdultPending: number;
    unassignedMembers?: number;
  };
  units: UnitDTO[];
  allMembers: Array<{
    id: string;
    rut: string;
    fullName: string;
    contingentRole: string;
    scoutGroup: string | null;
    scoutDistrict: string | null;
    unitName: string | null;
    patrolName: string | null;
    isUnitLeader: boolean;
    isPatrolLeaderAdult: boolean;
  }>;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function UnidadesContent() {
  const { activeEvent } = useAppShell();
  const activeEventId = activeEvent?.id || null;
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<UnitsResponse | null>(null);
  const [search, setSearch] = useState('');
  const [selectedUnits, setSelectedUnits] = useState<string[]>([]);
  const [unitFilterOpen, setUnitFilterOpen] = useState(false);
  const unitFilterRef = useRef<HTMLDivElement>(null);
  const [filterMode, setFilterMode] = useState<
    | 'ALL'
    | 'PENDING'
    | 'MULTI_ADULT'
    | 'PATROL_OVER_10'
    | 'PATROL_UNDER_10'
    | 'PATROL_NOT_10'
    | 'UNASSIGNED'
  >('ALL');
  const [savingKey, setSavingKey] = useState<string | null>(null);

  useEffect(() => {
    if (!unitFilterOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        unitFilterRef.current &&
        !unitFilterRef.current.contains(e.target as Node)
      ) {
        setUnitFilterOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUnitFilterOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [unitFilterOpen]);

  // Unit modal
  const [unitModal, setUnitModal] = useState<{
    mode: 'create' | 'edit';
    unit?: UnitDTO;
  } | null>(null);
  const [uName, setUName] = useState('');
  const [uCode, setUCode] = useState('');
  const [uTerritorium, setUTerritorium] = useState('');
  const [uNotes, setUNotes] = useState('');
  const [savingUnit, setSavingUnit] = useState(false);

  // Patrol modal
  const [patrolModal, setPatrolModal] = useState<{
    mode: 'create' | 'edit';
    unitName: string;
    patrol?: PatrolDTO;
  } | null>(null);
  const [pName, setPName] = useState('');
  const [pCode, setPCode] = useState('');
  const [pCapacity, setPCapacity] = useState('10');
  const [pNotes, setPNotes] = useState('');
  const [savingPatrol, setSavingPatrol] = useState(false);

  // Assign member modal
  const [assignModal, setAssignModal] = useState<{
    unitName: string;
    patrolName: string;
    patrolCode: string | null;
  } | null>(null);
  const [assignSearch, setAssignSearch] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [savingAssign, setSavingAssign] = useState(false);

  // Expanded scout groups per patrol
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const toggleGroup = (key: string, currentlyExpanded: boolean) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !currentlyExpanded }));
  };

  // Collapsed full units
  const [collapsedUnits, setCollapsedUnits] = useState<Record<string, boolean>>({});
  const toggleUnit = (unitName: string) => {
    setCollapsedUnits((prev) => ({ ...prev, [unitName]: !prev[unitName] }));
  };

  // Move member / group / swap modal
  const [moveModal, setMoveModal] = useState<MoveModalState | null>(null);
  const [moveActionType, setMoveActionType] = useState<'move' | 'swap'>('move');
  const [moveTargetUnitName, setMoveTargetUnitName] = useState('');
  const [moveTargetPatrolName, setMoveTargetPatrolName] = useState('');
  const [swapSearch, setSwapSearch] = useState('');
  const [swapTargetMemberId, setSwapTargetMemberId] = useState('');
  const [savingMove, setSavingMove] = useState(false);

  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const fetchUnits = useCallback(async (eventId: string) => {
    const res = await fetch(`/api/units?eventId=${encodeURIComponent(eventId)}`);
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Error cargando unidades y patrullas');
    }
    return (await res.json()) as UnitsResponse;
  }, []);

  const reload = useCallback(async () => {
    if (!activeEventId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchUnits(activeEventId);
      setData(res);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error';
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [activeEventId, fetchUnits, toast]);

  useEffect(() => {
    if (!activeEventId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchUnits(activeEventId);
        if (!cancelled) {
          setLoadError(null);
          setData(res);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'Error';
          setLoadError(msg);
          toast.error(msg);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeEventId, fetchUnits, toast]);

  const handleSetUnitLeader = async (unitName: string, participantId: string) => {
    if (!activeEventId) return;
    setSavingKey(`unit:${unitName}`);
    try {
      const res = await fetch('/api/units', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'setUnitLeader',
          eventId: activeEventId,
          unitName,
          participantId: participantId || null,
        }),
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        throw new Error(d.error || 'Error al asignar responsable de unidad');
      }
      toast.success('Responsable de unidad actualizado');
      await reload();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleSetPatrolLeader = async (
    unitName: string,
    patrolName: string,
    participantId: string
  ) => {
    if (!activeEventId) return;
    setSavingKey(`patrol:${unitName}:${patrolName}`);
    try {
      const res = await fetch('/api/units', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'setPatrolLeaderAdult',
          eventId: activeEventId,
          unitName,
          patrolName,
          participantId: participantId || null,
        }),
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        throw new Error(d.error || 'Error al asignar adulto responsable');
      }
      toast.success('Adulto responsable de patrulla actualizado');
      await reload();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleSaveUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEventId || !unitModal || !uName.trim()) return;
    setSavingUnit(true);
    try {
      const res = await fetch('/api/units', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: unitModal.mode === 'edit' ? 'updateUnit' : 'createUnit',
          eventId: activeEventId,
          unitId: unitModal.unit?.unitId,
          oldName: unitModal.unit?.unitName,
          name: uName.trim(),
          code: uCode.trim() || null,
          territorium: uTerritorium.trim() || null,
          notes: uNotes.trim() || null,
        }),
      });
      const d = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(d.error || 'Error guardando unidad');
      toast.success(unitModal.mode === 'edit' ? 'Unidad actualizada' : 'Unidad creada');
      setUnitModal(null);
      await reload();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingUnit(false);
    }
  };

  const handleSavePatrol = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEventId || !patrolModal || !pName.trim()) return;
    setSavingPatrol(true);
    try {
      const res = await fetch('/api/units', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: patrolModal.mode === 'edit' ? 'updatePatrol' : 'createPatrol',
          eventId: activeEventId,
          unitName: patrolModal.unitName,
          patrolId: patrolModal.patrol?.patrolId,
          oldName: patrolModal.patrol?.patrolName,
          name: pName.trim(),
          code: pCode.trim() || null,
          maxCapacity: Number(pCapacity) || 10,
          notes: pNotes.trim() || null,
        }),
      });
      const d = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(d.error || 'Error guardando patrulla');
      toast.success(
        patrolModal.mode === 'edit' ? 'Patrulla actualizada' : 'Patrulla creada'
      );
      setPatrolModal(null);
      await reload();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingPatrol(false);
    }
  };

  const handleAssignMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEventId || !assignModal || !selectedMemberId) return;
    setSavingAssign(true);
    try {
      const res = await fetch('/api/units', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assignMember',
          eventId: activeEventId,
          participantId: selectedMemberId,
          unitName: assignModal.unitName,
          patrolName: assignModal.patrolName,
          patrolCode: assignModal.patrolCode,
        }),
      });
      const d = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(d.error || 'Error asignando integrante');
      toast.success('Integrante asignado a la patrulla');
      setAssignModal(null);
      setSelectedMemberId('');
      await reload();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingAssign(false);
    }
  };

  const openMoveModal = (
    member: UnitMemberDTO,
    currentUnitName: string,
    currentPatrolName: string
  ) => {
    setMoveModal({ mode: 'member', member, currentUnitName, currentPatrolName });
    setMoveActionType('move');
    setMoveTargetUnitName(currentUnitName);
    setMoveTargetPatrolName(currentPatrolName);
    setSwapSearch('');
    setSwapTargetMemberId('');
  };

  const openMoveGroupModal = (
    group: PatrolGroupBucket,
    currentUnitName: string,
    currentPatrolName: string
  ) => {
    setMoveModal({
      mode: 'group',
      groupName: group.displayName,
      members: group.members,
      currentUnitName,
      currentPatrolName,
    });
    setMoveActionType('move');
    setMoveTargetUnitName(currentUnitName);
    setMoveTargetPatrolName(currentPatrolName);
    setSwapSearch('');
    setSwapTargetMemberId('');
  };

  const moveTargetPatrols = useMemo(() => {
    if (!data || !moveTargetUnitName) return [];
    const targetUnit = data.units.find((u) => u.unitName === moveTargetUnitName);
    return targetUnit?.patrols || [];
  }, [data, moveTargetUnitName]);

  const swapCandidates = useMemo(() => {
    if (!data || moveModal?.mode !== 'member') return [];
    const q = normalizeSearchText(swapSearch.trim());
    return data.allMembers
      .filter((m) => {
        if (m.id === moveModal.member.id) return false;
        const mUnit = m.unitName || 'Sin Unidad Asignada';
        const mPatrol = m.patrolName || 'Sin Patrulla';
        if (
          mUnit === moveModal.currentUnitName &&
          mPatrol === moveModal.currentPatrolName
        ) {
          return false;
        }
        if (!q) return true;
        return (
          normalizeSearchText(m.fullName).includes(q) ||
          normalizeSearchText(m.rut).includes(q) ||
          normalizeSearchText(m.scoutGroup || '').includes(q) ||
          normalizeSearchText(m.scoutDistrict || '').includes(q) ||
          normalizeSearchText(
            formatDistrictGroup(m.scoutDistrict, m.scoutGroup)
          ).includes(q) ||
          normalizeSearchText(m.unitName || '').includes(q) ||
          normalizeSearchText(m.patrolName || '').includes(q)
        );
      })
      .slice(0, 40);
  }, [data, moveModal, swapSearch]);

  const selectedSwapMember = useMemo(() => {
    if (!data || !swapTargetMemberId) return null;
    return data.allMembers.find((m) => m.id === swapTargetMemberId) || null;
  }, [data, swapTargetMemberId]);

  const handleMoveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEventId || !moveModal) return;

    if (moveModal.mode === 'member' && moveActionType === 'swap') {
      if (!selectedSwapMember) return;
      setSavingMove(true);
      try {
        const res = await fetch('/api/units', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'swapMembers',
            eventId: activeEventId,
            participantIdA: moveModal.member.id,
            participantIdB: selectedSwapMember.id,
          }),
        });
        const d = (await res.json()) as { error?: string };
        if (!res.ok) {
          throw new Error(d.error || 'Error intercambiando participantes');
        }
        toast.success(
          `Intercambio realizado: ${moveModal.member.fullName} ↔ ${selectedSwapMember.fullName}`
        );
        setMoveModal(null);
        setSwapSearch('');
        setSwapTargetMemberId('');
        setMoveActionType('move');
        await reload();
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : 'Error');
      } finally {
        setSavingMove(false);
      }
      return;
    }

    if (!moveTargetUnitName) return;
    setSavingMove(true);
    try {
      const targetPatrolName = moveTargetPatrolName || 'Sin Patrulla';
      const targetPatrol = moveTargetPatrols.find(
        (p) => p.patrolName === moveTargetPatrolName
      );
      const isGroupMove = moveModal.mode === 'group';
      const payload = isGroupMove
        ? {
            action: 'assignMembers',
            eventId: activeEventId,
            participantIds: moveModal.members.map((m) => m.id),
            unitName: moveTargetUnitName,
            patrolName: targetPatrolName,
            patrolCode: targetPatrol?.patrolCode || null,
          }
        : {
            action: 'assignMember',
            eventId: activeEventId,
            participantId: moveModal.member.id,
            unitName: moveTargetUnitName,
            patrolName: targetPatrolName,
            patrolCode: targetPatrol?.patrolCode || null,
          };

      const res = await fetch('/api/units', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(
          d.error ||
            (isGroupMove ? 'Error moviendo participantes del grupo' : 'Error moviendo integrante')
        );
      }
      if (isGroupMove) {
        const count = moveModal.members.length;
        toast.success(
          `Grupo ${moveModal.groupName} (${count} ${
            count === 1 ? 'participante' : 'participantes'
          }) movido a ${moveTargetUnitName} • ${targetPatrolName}`
        );
      } else {
        toast.success(
          `${moveModal.member.fullName} movido a ${moveTargetUnitName} • ${targetPatrolName}`
        );
      }
      setMoveModal(null);
      await reload();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingMove(false);
    }
  };

  const searchQuery = search.trim().toLowerCase();

  const filteredUnits = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.units.filter((u) => {
      if (selectedUnits.length > 0 && !selectedUnits.includes(u.unitName)) {
        return false;
      }
      if (filterMode === 'PENDING') {
        const hasPending =
          (u.isAssignedUnit && !u.unitLeader) ||
          u.patrols.some((p) => p.needsPatrolLeaderSelection);
        if (!hasPending) return false;
      } else if (filterMode === 'MULTI_ADULT') {
        if (!u.patrols.some((p) => p.hasMultipleAdults)) return false;
      } else if (filterMode === 'PATROL_OVER_10') {
        if (!u.patrols.some((p) => p.isAssignedPatrol && p.memberCount > 10))
          return false;
      } else if (filterMode === 'PATROL_UNDER_10') {
        if (!u.patrols.some((p) => p.isAssignedPatrol && p.memberCount < 10))
          return false;
      } else if (filterMode === 'PATROL_NOT_10') {
        if (!u.patrols.some((p) => p.isAssignedPatrol && p.memberCount !== 10))
          return false;
      } else if (filterMode === 'UNASSIGNED') {
        if (
          u.isAssignedUnit &&
          !u.patrols.some((p) => !p.isAssignedPatrol && p.memberCount > 0)
        ) {
          return false;
        }
      }
      if (!q) return true;
      return (
        u.unitName.toLowerCase().includes(q) ||
        u.patrols.some(
          (p) =>
            p.patrolName.toLowerCase().includes(q) ||
            p.members.some(
              (m) =>
                m.fullName.toLowerCase().includes(q) ||
                m.rut.toLowerCase().includes(q) ||
                (m.scoutGroup || '').toLowerCase().includes(q) ||
                (m.scoutDistrict || '').toLowerCase().includes(q) ||
                formatDistrictGroup(m.scoutDistrict, m.scoutGroup)
                  .toLowerCase()
                  .includes(q)
            )
        )
      );
    });
  }, [data, search, filterMode, selectedUnits]);

  const toggleUnitFilter = (unitName: string) => {
    setSelectedUnits((prev) =>
      prev.includes(unitName)
        ? prev.filter((name) => name !== unitName)
        : [...prev, unitName]
    );
  };

  const allUnitsCollapsed = useMemo(() => {
    if (filteredUnits.length === 0) return false;
    return filteredUnits.every((u) => Boolean(collapsedUnits[u.unitName]));
  }, [filteredUnits, collapsedUnits]);

  const handleToggleAllUnits = () => {
    const nextCollapsed = !allUnitsCollapsed;
    setCollapsedUnits((prev) => {
      const next = { ...prev };
      for (const u of filteredUnits) {
        next[u.unitName] = nextCollapsed;
      }
      return next;
    });
  };

  const visibleGroupKeys = useMemo(() => {
    const keys: string[] = [];
    for (const unit of filteredUnits) {
      const patrolsToShow =
        filterMode === 'UNASSIGNED'
          ? unit.patrols.filter((p) => !p.isAssignedPatrol && p.memberCount > 0)
          : unit.patrols;
      for (const pt of patrolsToShow) {
        for (const group of groupPatrolMembers(pt.members)) {
          keys.push(`${unit.unitName}::${pt.patrolName}::${group.groupKey}`);
        }
      }
    }
    return keys;
  }, [filteredUnits, filterMode]);

  const allExpanded = useMemo(() => {
    if (visibleGroupKeys.length === 0) return false;
    return visibleGroupKeys.every((key) => expandedGroups[key] === true);
  }, [visibleGroupKeys, expandedGroups]);

  const handleToggleAllParticipants = () => {
    const nextState = !allExpanded;
    setExpandedGroups((prev) => {
      const next = { ...prev };
      for (const key of visibleGroupKeys) {
        next[key] = nextState;
      }
      return next;
    });
  };

  const assignableCandidates = useMemo(() => {
    if (!data) return [];
    const q = assignSearch.trim().toLowerCase();
    return data.allMembers
      .filter(
        (m) =>
          !q ||
          m.fullName.toLowerCase().includes(q) ||
          m.rut.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [data, assignSearch]);

  const canManage = Boolean(data?.permissions.canManage);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500 gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-[#001558]" />
        <span className="text-sm font-semibold">Cargando unidades y patrullas...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {loadError && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-rose-800 text-xs sm:text-sm">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void reload()}
            className="px-3 py-1.5 rounded-xl bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Flag className="w-6 h-6 text-[#001558]" />
            <h1 className="text-xl sm:text-2xl font-black text-[#001558]">
              Unidades, Patrullas y Responsables
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Mantenedor de unidades y patrullas, asignación de integrantes, responsable de
            cada Unidad y adulto responsable de cada Patrulla.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start">
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setUName('');
                setUCode('');
                setUTerritorium('');
                setUNotes('');
                setUnitModal({ mode: 'create' });
              }}
              className="px-3.5 py-2 rounded-xl bg-[#001558] hover:bg-[#002080] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nueva Unidad
            </button>
          )}
          <button
            type="button"
            onClick={() => void reload()}
            aria-label="Actualizar unidades"
            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* KPIs */}
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>UNIDADES</span>
              <Flag className="w-4 h-4 text-[#001558]" />
            </div>
            <p className="text-2xl font-black text-[#001558] mt-1">
              {data.summary.totalUnits}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Sin responsable designado: {data.summary.unitsWithoutLeader}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>PATRULLAS</span>
              <Users className="w-4 h-4 text-[#001558]" />
            </div>
            <p className="text-2xl font-black text-[#001558] mt-1">
              {data.summary.totalPatrols}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Con más de 1 adulto: {data.summary.patrolsWithMultiAdults}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>PATRULLAS &gt;1 ADULTO SIN RESP.</span>
              <AlertTriangle className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-2xl font-black text-amber-700 mt-1">
              {data.summary.patrolsMultiAdultPending}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Requieren identificar adulto responsable
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>UNIDADES CON RESPONSABLE</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-black text-emerald-700 mt-1">
              {Math.max(0, data.summary.totalUnits - data.summary.unitsWithoutLeader)} /{' '}
              {data.summary.totalUnits}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Cobertura de jefatura de unidad
            </p>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar unidad, patrulla, grupo o persona..."
              className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs bg-white"
            />
          </div>

          <select
            value={filterMode}
            onChange={(e) =>
              setFilterMode(
                e.target.value as
                  | 'ALL'
                  | 'PENDING'
                  | 'MULTI_ADULT'
                  | 'PATROL_OVER_10'
                  | 'PATROL_UNDER_10'
                  | 'PATROL_NOT_10'
                  | 'UNASSIGNED'
              )
            }
            className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs bg-white font-semibold"
          >
            <option value="ALL">Todas las Unidades</option>
            <option value="PENDING">Con Responsables Pendientes</option>
            <option value="MULTI_ADULT">Con Patrullas de +1 Adulto</option>
            <option value="PATROL_OVER_10">Con Patrullas de +10 Integrantes</option>
            <option value="PATROL_UNDER_10">Con Patrullas de -10 Integrantes</option>
            <option value="PATROL_NOT_10">Con Patrullas ≠ 10 Integrantes</option>
            <option value="UNASSIGNED">Sin Unidad o Patrulla</option>
          </select>

          {/* Select Checkbox de Unidades */}
          <div ref={unitFilterRef} className="relative">
            <button
              type="button"
              onClick={() => setUnitFilterOpen((prev) => !prev)}
              aria-haspopup="listbox"
              aria-expanded={unitFilterOpen}
              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                selectedUnits.length > 0
                  ? 'border-[#001558] bg-[#EEF2FF] text-[#001558]'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="truncate max-w-[200px]">
                {selectedUnits.length === 0
                  ? 'Unidades: Todas'
                  : selectedUnits.length === 1
                    ? selectedUnits[0]
                    : `Unidades (${selectedUnits.length})`}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                  unitFilterOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {unitFilterOpen && data && (
              <div className="absolute left-0 mt-1.5 w-80 max-w-[90vw] bg-white border border-slate-200 rounded-2xl shadow-xl z-30 overflow-hidden">
                <div className="px-3 py-2 bg-[#F5F6F8] border-b border-slate-200 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black text-[#001558] uppercase tracking-wide">
                    Filtrar por unidades
                  </span>
                  {selectedUnits.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedUnits([])}
                      className="text-[11px] font-bold text-[#001558] hover:underline cursor-pointer"
                    >
                      Todas
                    </button>
                  )}
                </div>
                <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
                  {data.units.map((u) => {
                    const checked = selectedUnits.includes(u.unitName);
                    return (
                      <label
                        key={u.unitName}
                        className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#EEF2FF] text-[#001558] font-bold'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleUnitFilter(u.unitName)}
                            className="rounded border-slate-300 text-[#001558] focus:ring-[#FEB135] shrink-0"
                          />
                          <span className="truncate">
                            {u.code ? `${u.code} — ` : ''}
                            {u.unitName}
                          </span>
                        </span>
                        <span className="text-[10px] font-semibold text-slate-500 shrink-0">
                          {u.memberCount}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Interruptor Expandir / Contraer Unidades */}
          <button
            type="button"
            role="switch"
            aria-checked={!allUnitsCollapsed}
            disabled={filteredUnits.length === 0}
            onClick={handleToggleAllUnits}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50 transition-colors"
          >
            <span
              aria-hidden="true"
              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                !allUnitsCollapsed ? 'bg-[#001558]' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform ${
                  !allUnitsCollapsed ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </span>
            <span>
              {allUnitsCollapsed ? 'Expandir unidades' : 'Contraer unidades'}
            </span>
          </button>

          {/* Interruptor Expandir / Contraer Participantes */}
          <button
            type="button"
            role="switch"
            aria-checked={allExpanded}
            disabled={visibleGroupKeys.length === 0}
            onClick={handleToggleAllParticipants}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50 transition-colors"
          >
            <span
              aria-hidden="true"
              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                allExpanded ? 'bg-[#001558]' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform ${
                  allExpanded ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </span>
            <span>
              {allExpanded ? 'Contraer participantes' : 'Expandir participantes'}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(data?.summary.unassignedMembers ?? 0) > 0 && (
            <button
              type="button"
              onClick={() =>
                setFilterMode((prev) =>
                  prev === 'UNASSIGNED' ? 'ALL' : 'UNASSIGNED'
                )
              }
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition-colors ${
                filterMode === 'UNASSIGNED'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
              }`}
            >
              Sin unidad/patrulla: {data?.summary.unassignedMembers}
            </button>
          )}
          <span className="text-xs text-slate-500 font-semibold">
            Mostrando {filteredUnits.length} unidad(es)
          </span>
        </div>
      </div>

      {/* Units List */}
      <div className="space-y-4">
        {filteredUnits.map((unit) => {
          const patrolsToRender =
            filterMode === 'UNASSIGNED'
              ? unit.patrols.filter((p) => !p.isAssignedPatrol && p.memberCount > 0)
              : unit.patrols;
          const isUnitCollapsed = Boolean(collapsedUnits[unit.unitName]);

          return (
          <div
            key={unit.unitName}
            className={`bg-white border rounded-2xl shadow-xs overflow-hidden ${
              !unit.isAssignedUnit ? 'border-amber-300' : 'border-slate-200'
            }`}
          >
            <div
              className={`p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 ${
                isUnitCollapsed ? '' : 'border-b'
              } ${
                !unit.isAssignedUnit
                  ? 'bg-amber-50/70 border-amber-200'
                  : 'bg-[#001558]/[0.03] border-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => toggleUnit(unit.unitName)}
                aria-expanded={!isUnitCollapsed}
                aria-label={`${isUnitCollapsed ? 'Expandir' : 'Contraer'} unidad ${unit.unitName}`}
                className="flex items-start gap-2 min-w-0 flex-1 text-left cursor-pointer group"
              >
                {isUnitCollapsed ? (
                  <ChevronRight className="w-5 h-5 text-slate-500 group-hover:text-[#001558] shrink-0 mt-0.5 transition-colors" />
                ) : (
                  <ChevronDown className="w-5 h-5 text-slate-500 group-hover:text-[#001558] shrink-0 mt-0.5 transition-colors" />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      role="heading"
                      aria-level={2}
                      className="text-base font-black text-[#001558] group-hover:underline"
                    >
                      {unit.code ? `${unit.code} — ` : ''}
                      {unit.unitName}
                    </span>
                    {unit.territorium && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#EEF2FF] text-[#001558]">
                        {unit.territorium}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
                      {unit.memberCount} integrantes ({unit.adultCount} adultos)
                    </span>
                    {isUnitCollapsed && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white border border-slate-200 text-slate-600">
                        {patrolsToRender.length}{' '}
                        {patrolsToRender.length === 1 ? 'patrulla' : 'patrullas'}
                      </span>
                    )}
                    {!unit.isAssignedUnit && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
                        Pendiente de asignar unidad
                      </span>
                    )}
                    {unit.isAssignedUnit && !unit.unitLeader && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
                        Sin Responsable de Unidad
                      </span>
                    )}
                  </div>
                  {unit.unitLeader && (
                    <p className="text-xs text-emerald-800 font-semibold mt-1 flex items-center gap-1">
                      <Shield className="w-3.5 h-3.5" />
                      Responsable de Unidad: <strong>{unit.unitLeader.fullName}</strong> (
                      {unit.unitLeader.rut})
                    </p>
                  )}
                </div>
              </button>

              {canManage && unit.isAssignedUnit && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <label className="text-[11px] font-bold text-slate-600 shrink-0">
                      Resp. Unidad:
                    </label>
                    <select
                      disabled={savingKey === `unit:${unit.unitName}`}
                      value={unit.unitLeader?.id || ''}
                      onChange={(e) =>
                        void handleSetUnitLeader(unit.unitName, e.target.value)
                      }
                      className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs bg-white font-semibold max-w-[220px]"
                    >
                      <option value="">-- Sin designar --</option>
                      {(unit.unitAdults.length > 0
                        ? unit.unitAdults
                        : unit.patrols.flatMap((p) => p.members)
                      ).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.fullName} ({m.contingentRole})
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setPName('');
                      setPCode('');
                      setPCapacity('10');
                      setPNotes('');
                      setPatrolModal({ mode: 'create', unitName: unit.unitName });
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-[#001558] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Patrulla
                  </button>

                  <button
                    type="button"
                    aria-label={`Editar unidad ${unit.unitName}`}
                    onClick={() => {
                      setUName(unit.unitName);
                      setUCode(unit.code || '');
                      setUTerritorium(unit.territorium || '');
                      setUNotes(unit.notes || '');
                      setUnitModal({ mode: 'edit', unit });
                    }}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-[#001558] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    aria-label={`Eliminar unidad ${unit.unitName}`}
                    onClick={() =>
                      setConfirmAction({
                        title: 'Eliminar unidad',
                        description: `¿Eliminar la unidad "${unit.unitName}"? Sus ${unit.memberCount} integrantes quedarán sin unidad/patrulla asignada.`,
                        onConfirm: async () => {
                          const res = await fetch('/api/units', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              action: 'deleteUnit',
                              eventId: activeEventId,
                              unitId: unit.unitId,
                              unitName: unit.unitName,
                            }),
                          });
                          if (!res.ok) throw new Error('No se pudo eliminar la unidad');
                          toast.success('Unidad eliminada');
                          await reload();
                        },
                      })
                    }
                    className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {!isUnitCollapsed && (
            <div className="p-4 space-y-3">
              {patrolsToRender.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Esta unidad aún no tiene patrullas registradas.
                </p>
              ) : (
                patrolsToRender.map((pt) => (
                  <div
                    key={pt.patrolName}
                    className={`rounded-xl border p-3.5 space-y-2.5 ${
                      pt.needsPatrolLeaderSelection || !pt.isAssignedPatrol
                        ? 'border-amber-300 bg-amber-50/40'
                        : 'border-slate-200 bg-slate-50/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-black text-[#001558]">
                          {pt.patrolName}
                        </span>
                        {pt.patrolCode && (
                          <span className="ml-1.5 font-mono text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                            {pt.patrolCode}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-slate-500">
                          {pt.isAssignedPatrol
                            ? `${pt.memberCount}/${pt.maxCapacity}`
                            : pt.memberCount}{' '}
                          • {pt.adultCount} adult.
                        </span>
                        {!pt.isAssignedPatrol && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
                            Sin patrulla
                          </span>
                        )}
                        {pt.needsPatrolLeaderSelection && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
                            Elegir Adulto Resp.
                          </span>
                        )}
                        {canManage && pt.isAssignedPatrol && (
                          <>
                            <button
                              type="button"
                              aria-label={`Asignar integrante a ${pt.patrolName}`}
                              onClick={() => {
                                setAssignSearch('');
                                setSelectedMemberId('');
                                setAssignModal({
                                  unitName: unit.unitName,
                                  patrolName: pt.patrolName,
                                  patrolCode: pt.patrolCode,
                                });
                              }}
                              className="p-1 text-[#001558] hover:bg-white rounded cursor-pointer"
                              title="Asignar / mover participante"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Editar patrulla ${pt.patrolName}`}
                              onClick={() => {
                                setPName(pt.patrolName);
                                setPCode(pt.patrolCode || '');
                                setPCapacity(String(pt.maxCapacity || 10));
                                setPNotes(pt.notes || '');
                                setPatrolModal({
                                  mode: 'edit',
                                  unitName: unit.unitName,
                                  patrol: pt,
                                });
                              }}
                              className="p-1 text-slate-500 hover:text-[#001558] rounded cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Eliminar patrulla ${pt.patrolName}`}
                              onClick={() =>
                                setConfirmAction({
                                  title: 'Eliminar patrulla',
                                  description: `¿Eliminar la patrulla "${pt.patrolName}"? Sus integrantes quedarán sin patrulla asignada.`,
                                  onConfirm: async () => {
                                    const res = await fetch('/api/units', {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({
                                        action: 'deletePatrol',
                                        eventId: activeEventId,
                                        patrolId: pt.patrolId,
                                        unitName: unit.unitName,
                                        patrolName: pt.patrolName,
                                      }),
                                    });
                                    if (!res.ok)
                                      throw new Error('No se pudo eliminar la patrulla');
                                    toast.success('Patrulla eliminada');
                                    await reload();
                                  },
                                })
                              }
                              className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {pt.adults.length > 0 && canManage && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-slate-600 shrink-0">
                          Adulto Resp.:
                        </span>
                        <select
                          disabled={
                            savingKey === `patrol:${unit.unitName}:${pt.patrolName}`
                          }
                          value={pt.patrolLeaderAdult?.id || ''}
                          onChange={(e) =>
                            void handleSetPatrolLeader(
                              unit.unitName,
                              pt.patrolName,
                              e.target.value
                            )
                          }
                          className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs bg-white font-semibold"
                        >
                          <option value="">-- Seleccionar adulto responsable --</option>
                          {pt.adults.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.fullName} ({a.contingentRole})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="space-y-1.5 text-[11px]">
                      {groupPatrolMembers(pt.members).map((group) => {
                        const compositeKey = `${unit.unitName}::${pt.patrolName}::${group.groupKey}`;
                        const memberMatchesSearch =
                          Boolean(searchQuery) &&
                          group.members.some(
                            (m) =>
                              m.fullName.toLowerCase().includes(searchQuery) ||
                              m.rut.toLowerCase().includes(searchQuery)
                          );
                        const isExpanded =
                          expandedGroups[compositeKey] ?? memberMatchesSearch;
                        const count = group.members.length;

                        return (
                          <div
                            key={compositeKey}
                            className="rounded-lg border border-slate-200/80 bg-white overflow-hidden"
                          >
                            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-slate-50 transition-colors">
                              <button
                                type="button"
                                onClick={() => toggleGroup(compositeKey, isExpanded)}
                                aria-expanded={isExpanded}
                                className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                )}
                                <span className="font-bold text-[#001558] truncate">
                                  {group.displayName}
                                </span>
                                <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-semibold shrink-0">
                                  {count} {count === 1 ? 'participante' : 'participantes'}
                                  {group.adultCount > 0 ? ` · ${group.adultCount} adult.` : ''}
                                </span>
                                {group.hasUnitLeader && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#001558] text-white text-[9px] font-black shrink-0">
                                    RESP. UNIDAD
                                  </span>
                                )}
                                {group.hasPatrolLeaderAdult && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-black shrink-0">
                                    ADULTO RESP.
                                  </span>
                                )}
                              </button>

                              {canManage && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openMoveGroupModal(
                                      group,
                                      unit.unitName,
                                      pt.patrolName
                                    )
                                  }
                                  title={`Mover a todos los integrantes del grupo ${group.displayName} (${count}) a otra unidad/patrulla`}
                                  aria-label={`Mover grupo ${group.displayName} (${count} integrantes) a otra unidad o patrulla`}
                                  className="p-1 rounded hover:bg-[#EEF2FF] text-slate-500 hover:text-[#001558] cursor-pointer transition-colors shrink-0"
                                >
                                  <ArrowRightLeft className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>

                            {isExpanded && (
                              <div className="border-t border-slate-100 bg-slate-50/40 pl-6 pr-2.5 py-1 space-y-1">
                                {group.members.map((m) => (
                                  <div
                                    key={m.id}
                                    className="flex items-center justify-between gap-2 py-0.5 border-b border-slate-200/60 last:border-0"
                                  >
                                    <span className="text-slate-800 truncate">
                                      {m.fullName}
                                      <span className="text-slate-400 ml-1">
                                        ({m.contingentRole})
                                      </span>
                                    </span>
                                    <div className="flex items-center gap-1 shrink-0">
                                      {m.isUnitLeader && (
                                        <span className="px-1.5 py-0.5 rounded bg-[#001558] text-white text-[9px] font-black">
                                          RESP. UNIDAD
                                        </span>
                                      )}
                                      {m.isPatrolLeaderAdult && (
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-black">
                                          ADULTO RESP.
                                        </span>
                                      )}
                                      {canManage && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            openMoveModal(
                                              m,
                                              unit.unitName,
                                              pt.patrolName
                                            )
                                          }
                                          title={`Mover a ${m.fullName} a otra unidad/patrulla`}
                                          aria-label={`Mover a ${m.fullName} a otra unidad o patrulla`}
                                          className="p-1 rounded hover:bg-[#EEF2FF] text-slate-500 hover:text-[#001558] cursor-pointer transition-colors"
                                        >
                                          <ArrowRightLeft className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
            )}
          </div>
          );
        })}
      </div>

      {/* Modal: Create/Edit Unit */}
      {unitModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveUnit}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#001558]">
                {unitModal.mode === 'edit' ? 'Editar Unidad' : 'Nueva Unidad'}
              </h3>
              <button
                type="button"
                aria-label="Cerrar modal"
                onClick={() => setUnitModal(null)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              value={uName}
              onChange={(e) => setUName(e.target.value)}
              placeholder="Nombre de la unidad *"
              required
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={uCode}
                onChange={(e) => setUCode(e.target.value)}
                placeholder="Código (ej. U-01)"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <input
                value={uTerritorium}
                onChange={(e) => setUTerritorium(e.target.value)}
                placeholder="Territorio (ej. SUR)"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <textarea
              value={uNotes}
              onChange={(e) => setUNotes(e.target.value)}
              placeholder="Observaciones"
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUnitModal(null)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingUnit}
                className="px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold cursor-pointer"
              >
                {savingUnit ? 'Guardando...' : 'Guardar Unidad'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Create/Edit Patrol */}
      {patrolModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSavePatrol}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#001558]">
                {patrolModal.mode === 'edit' ? 'Editar Patrulla' : 'Nueva Patrulla'} —{' '}
                {patrolModal.unitName}
              </h3>
              <button
                type="button"
                aria-label="Cerrar modal"
                onClick={() => setPatrolModal(null)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              placeholder="Nombre de la patrulla *"
              required
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={pCode}
                onChange={(e) => setPCode(e.target.value)}
                placeholder="Código (ej. P-01A)"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="number"
                min={1}
                value={pCapacity}
                onChange={(e) => setPCapacity(e.target.value)}
                placeholder="Capacidad"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <textarea
              value={pNotes}
              onChange={(e) => setPNotes(e.target.value)}
              placeholder="Observaciones"
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPatrolModal(null)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingPatrol}
                className="px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold cursor-pointer"
              >
                {savingPatrol ? 'Guardando...' : 'Guardar Patrulla'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Assign / Move Member */}
      {assignModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleAssignMember}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#001558]">
                Asignar a {assignModal.patrolName}
              </h3>
              <button
                type="button"
                aria-label="Cerrar modal"
                onClick={() => setAssignModal(null)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              value={assignSearch}
              onChange={(e) => setAssignSearch(e.target.value)}
              placeholder="Buscar participante por nombre o RUT..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <select
              required
              value={selectedMemberId}
              onChange={(e) => setSelectedMemberId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="">-- Seleccionar participante --</option>
              {assignableCandidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName} ({c.rut})
                  {c.unitName ? ` — Actual: ${c.unitName}` : ''}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAssignModal(null)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingAssign}
                className="px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold cursor-pointer"
              >
                {savingAssign ? 'Asignando...' : 'Asignar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Move Member, Move Group, or Swap Members */}
      {moveModal && (() => {
        const isGroupMove = moveModal.mode === 'group';
        const isSwapMode = !isGroupMove && moveActionType === 'swap';
        const movingCount = isGroupMove ? moveModal.members.length : 1;
        const hasLeaderMoving = isGroupMove
          ? moveModal.members.some((m) => m.isUnitLeader || m.isPatrolLeaderAdult)
          : isSwapMode
            ? Boolean(
                moveModal.member.isUnitLeader ||
                  moveModal.member.isPatrolLeaderAdult ||
                  selectedSwapMember?.isUnitLeader ||
                  selectedSwapMember?.isPatrolLeaderAdult
              )
            : moveModal.member.isUnitLeader || moveModal.member.isPatrolLeaderAdult;
        const normalizedTargetPatrol = moveTargetPatrolName || 'Sin Patrulla';
        const isSameDestination =
          moveTargetUnitName === moveModal.currentUnitName &&
          normalizedTargetPatrol === moveModal.currentPatrolName;
        const targetPatrol = moveTargetPatrols.find(
          (p) => p.patrolName === moveTargetPatrolName
        );
        const exceedsCapacity =
          !isSwapMode &&
          !isSameDestination &&
          Boolean(targetPatrol) &&
          (targetPatrol?.memberCount || 0) + movingCount >
            (targetPatrol?.maxCapacity || 0);

        return (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          >
            <form
              onSubmit={handleMoveMember}
              className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-black text-[#001558] flex items-center gap-2">
                  <ArrowRightLeft className="w-4 h-4 text-[#FEB135]" />
                  {isGroupMove
                    ? 'Mover Grupo de Unidad / Patrulla'
                    : isSwapMode
                      ? 'Intercambiar de Patrulla'
                      : 'Cambiar de Unidad / Patrulla'}
                </h3>
                <button
                  type="button"
                  aria-label="Cerrar modal"
                  onClick={() => setMoveModal(null)}
                  className="p-1 text-slate-400 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="bg-[#F5F6F8] border border-slate-200 rounded-xl p-3 text-xs space-y-1">
                {isGroupMove ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-[#001558] truncate">
                        {moveModal.groupName}
                      </p>
                      <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 font-semibold text-[10px] shrink-0">
                        {movingCount}{' '}
                        {movingCount === 1 ? 'participante' : 'participantes'}
                      </span>
                    </div>
                    <p className="text-slate-600">
                      Actual: <strong>{moveModal.currentUnitName}</strong> •{' '}
                      <strong>{moveModal.currentPatrolName}</strong>
                    </p>
                    <ul className="mt-2 pt-2 border-t border-slate-200/80 max-h-32 overflow-y-auto space-y-0.5 text-[11px] text-slate-700">
                      {moveModal.members.map((m) => (
                        <li key={m.id} className="truncate">
                          • {m.fullName}{' '}
                          <span className="text-slate-400">({m.contingentRole})</span>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <>
                    <p className="font-bold text-[#001558]">
                      {moveModal.member.fullName}{' '}
                      <span className="font-normal text-slate-500">
                        ({moveModal.member.rut})
                      </span>
                    </p>
                    <p className="text-slate-600">
                      Rol: <strong>{moveModal.member.contingentRole}</strong>
                    </p>
                    <p className="text-slate-600">
                      Actual: <strong>{moveModal.currentUnitName}</strong> •{' '}
                      <strong>{moveModal.currentPatrolName}</strong>
                    </p>
                  </>
                )}
              </div>

              {!isGroupMove && (
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setMoveActionType('move')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      moveActionType === 'move'
                        ? 'bg-white text-[#001558] shadow-xs'
                        : 'text-slate-600 hover:text-[#001558]'
                    }`}
                  >
                    Cambiar de patrulla
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoveActionType('swap')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      moveActionType === 'swap'
                        ? 'bg-white text-[#001558] shadow-xs'
                        : 'text-slate-600 hover:text-[#001558]'
                    }`}
                  >
                    Intercambiar con participante
                  </button>
                </div>
              )}

              {hasLeaderMoving && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 font-semibold">
                  {isGroupMove
                    ? 'Uno o más integrantes tienen cargo de responsable; al moverlos, dejarán su cargo en la unidad/patrulla actual.'
                    : isSwapMode
                      ? 'Uno o ambos participantes tienen cargo de responsable; al intercambiarlos, dejarán su cargo en su unidad/patrulla actual.'
                      : 'Al moverlo, dejará su cargo de responsable en la unidad/patrulla actual.'}
                </div>
              )}

              {isSwapMode && !isGroupMove ? (
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Participante para intercambiar
                    </label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={swapSearch}
                        onChange={(e) => setSwapSearch(e.target.value)}
                        placeholder="Buscar otro participante por nombre, RUT, grupo o patrulla..."
                        className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                      />
                    </div>
                  </div>

                  <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
                    {swapCandidates.length === 0 ? (
                      <p className="p-3 text-xs text-slate-500 text-center">
                        No se encontraron participantes en otra unidad o patrulla.
                      </p>
                    ) : (
                      swapCandidates.map((c) => {
                        const isSelected = c.id === swapTargetMemberId;
                        const cUnit = c.unitName || 'Sin Unidad Asignada';
                        const cPatrol = c.patrolName || 'Sin Patrulla';
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setSwapTargetMemberId(c.id)}
                            className={`w-full px-3 py-2 text-left flex items-start justify-between gap-2 transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#EEF2FF] text-[#001558]'
                                : 'hover:bg-slate-50 text-slate-800'
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <p className="text-xs font-bold truncate">
                                {c.fullName}{' '}
                                <span className="font-normal text-slate-500">
                                  ({c.contingentRole})
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {c.rut}
                                {c.scoutGroup || c.scoutDistrict
                                  ? ` · ${formatDistrictGroup(c.scoutDistrict, c.scoutGroup)}`
                                  : ''}
                              </p>
                              <p className="text-[11px] font-medium text-slate-600 truncate">
                                {cUnit} • {cPatrol}
                              </p>
                            </div>
                            {isSelected && (
                              <CheckCircle2 className="w-4 h-4 text-[#001558] shrink-0 mt-0.5" />
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>

                  {selectedSwapMember && (
                    <div className="p-3 rounded-xl bg-[#EEF2FF] border border-[#001558]/20 text-[11px] text-[#001558] space-y-1">
                      <p className="font-black uppercase tracking-wide text-[10px]">
                        Resumen del intercambio
                      </p>
                      <p className="truncate">
                        <strong>{moveModal.member.fullName}</strong> →{' '}
                        {selectedSwapMember.unitName || 'Sin Unidad Asignada'} •{' '}
                        {selectedSwapMember.patrolName || 'Sin Patrulla'}
                      </p>
                      <p className="truncate">
                        <strong>{selectedSwapMember.fullName}</strong> →{' '}
                        {moveModal.currentUnitName} • {moveModal.currentPatrolName}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Unidad destino
                    </label>
                    <select
                      required
                      value={moveTargetUnitName}
                      onChange={(e) => {
                        const nextUnit = e.target.value;
                        setMoveTargetUnitName(nextUnit);
                        const unitObj = data?.units.find((u) => u.unitName === nextUnit);
                        const firstPatrol = unitObj?.patrols[0]?.patrolName || 'Sin Patrulla';
                        setMoveTargetPatrolName(firstPatrol);
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      {data?.units.map((u) => (
                        <option key={u.unitName} value={u.unitName}>
                          {u.unitName} ({u.memberCount})
                        </option>
                      ))}
                      {!data?.units.some((u) => u.unitName === 'Sin Unidad Asignada') && (
                        <option value="Sin Unidad Asignada">Sin Unidad Asignada</option>
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Patrulla destino
                    </label>
                    <select
                      value={moveTargetPatrolName}
                      onChange={(e) => setMoveTargetPatrolName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      {moveTargetPatrols.map((p) => (
                        <option key={p.patrolName} value={p.patrolName}>
                          {p.patrolName} ({p.memberCount}/{p.maxCapacity})
                        </option>
                      ))}
                      {!moveTargetPatrols.some((p) => p.patrolName === 'Sin Patrulla') && (
                        <option value="Sin Patrulla">Sin Patrulla</option>
                      )}
                    </select>
                  </div>

                  {exceedsCapacity && targetPatrol && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 font-semibold">
                      La patrulla destino quedará con{' '}
                      {targetPatrol.memberCount + movingCount}/{targetPatrol.maxCapacity}{' '}
                      integrantes (supera la capacidad sugerida).
                    </div>
                  )}
                </>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMoveModal(null)}
                  className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={
                    savingMove ||
                    (isSwapMode ? !selectedSwapMember : isSameDestination)
                  }
                  className="px-4 py-2 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {isSwapMode
                    ? savingMove
                      ? 'Intercambiando...'
                      : 'Intercambiar'
                    : savingMove
                      ? 'Moviendo...'
                      : isGroupMove
                        ? `Mover ${movingCount} ${
                            movingCount === 1 ? 'participante' : 'participantes'
                          }`
                        : 'Mover'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      <ConfirmDialog
        isOpen={Boolean(confirmAction)}
        title={confirmAction?.title || ''}
        description={confirmAction?.description || ''}
        onConfirm={async () => {
          if (confirmAction) {
            await confirmAction.onConfirm();
            setConfirmAction(null);
          }
        }}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}

export default function UnidadesPage() {
  return (
    <AppShell>
      <UnidadesContent />
    </AppShell>
  );
}
