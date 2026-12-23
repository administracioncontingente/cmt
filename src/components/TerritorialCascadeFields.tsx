'use client';

import React, { useEffect, useMemo, useState } from 'react';
import type { ScoutZoneCatalogDTO } from '@/types/domain';

export interface TerritorialValue {
  scoutZoneId: string;
  scoutZone: string;
  scoutDistrictId: string;
  scoutDistrict: string;
  scoutGroupId: string;
  scoutGroup: string;
}

export interface TerritorialCascadeFieldsProps {
  value: TerritorialValue;
  onChange: (next: TerritorialValue) => void;
  idPrefix: string;
  inputClassName: string;
  labelClassName?: string;
  required?: boolean;
  disabled?: boolean;
  showSocioeconomicBadge?: boolean;
  allowCustomGroup?: boolean;
}

const OTHER_GROUP_VALUE = '__OTHER__';

let cachedZones: ScoutZoneCatalogDTO[] | null = null;
let inFlightPromise: Promise<ScoutZoneCatalogDTO[]> | null = null;

function normalizeText(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function loadTerritorialCatalog(): Promise<ScoutZoneCatalogDTO[]> {
  if (cachedZones) return Promise.resolve(cachedZones);
  if (!inFlightPromise) {
    inFlightPromise = fetch('/api/public/territorial')
      .then(async (res) => {
        if (!res.ok) {
          throw new Error('No se pudo cargar la estructura territorial');
        }
        const data = (await res.json()) as { zones?: ScoutZoneCatalogDTO[] };
        if (!Array.isArray(data.zones)) {
          throw new Error('Respuesta territorial inválida');
        }
        cachedZones = data.zones;
        return data.zones;
      })
      .finally(() => {
        inFlightPromise = null;
      });
  }
  return inFlightPromise;
}

/**
 * Reusable cascading selector for AGSCH territorial hierarchy:
 * Zona -> Distrito -> Grupo.
 * Preserves legacy/custom values when editing older records and gracefully
 * degrades to free-text inputs if the catalog endpoint cannot be loaded.
 */
export function TerritorialCascadeFields({
  value,
  onChange,
  idPrefix,
  inputClassName,
  labelClassName = 'block font-bold text-slate-700 mb-1',
  required = false,
  disabled = false,
  showSocioeconomicBadge = false,
  allowCustomGroup = true,
}: TerritorialCascadeFieldsProps) {
  const [zones, setZones] = useState<ScoutZoneCatalogDTO[] | null>(cachedZones);
  const [loadError, setLoadError] = useState(false);
  const [customGroupMode, setCustomGroupMode] = useState(false);

  useEffect(() => {
    if (cachedZones) return;
    let cancelled = false;
    loadTerritorialCatalog()
      .then((loaded) => {
        if (!cancelled) {
          setZones(loaded);
          setLoadError(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedZone = useMemo(() => {
    if (!zones) return null;
    if (value.scoutZoneId) {
      const byId = zones.find((z) => z.id === value.scoutZoneId);
      if (byId) return byId;
    }
    if (value.scoutZone.trim()) {
      const target = normalizeText(value.scoutZone);
      return zones.find((z) => normalizeText(z.name) === target) || null;
    }
    return null;
  }, [zones, value.scoutZoneId, value.scoutZone]);

  const districts = useMemo(
    () => selectedZone?.districts || [],
    [selectedZone]
  );

  const selectedDistrict = useMemo(() => {
    if (!selectedZone) return null;
    if (value.scoutDistrictId) {
      const byId = districts.find((d) => d.id === value.scoutDistrictId);
      if (byId) return byId;
    }
    if (value.scoutDistrict.trim()) {
      const target = normalizeText(value.scoutDistrict);
      return districts.find((d) => normalizeText(d.name) === target) || null;
    }
    return null;
  }, [selectedZone, districts, value.scoutDistrictId, value.scoutDistrict]);

  const groups = useMemo(
    () => selectedDistrict?.groups || [],
    [selectedDistrict]
  );

  const selectedGroup = useMemo(() => {
    if (!selectedDistrict) return null;
    if (value.scoutGroupId) {
      const byId = groups.find((g) => g.id === value.scoutGroupId);
      if (byId) return byId;
    }
    if (value.scoutGroup.trim()) {
      const target = normalizeText(value.scoutGroup);
      return groups.find((g) => normalizeText(g.name) === target) || null;
    }
    return null;
  }, [selectedDistrict, groups, value.scoutGroupId, value.scoutGroup]);

  const hasLegacyZone = Boolean(value.scoutZone.trim() && !selectedZone);
  const hasLegacyDistrict = Boolean(
    value.scoutDistrict.trim() && !selectedDistrict
  );
  const hasLegacyGroup = Boolean(
    value.scoutGroup.trim() && !selectedGroup && !customGroupMode
  );

  const isLoading = !zones && !loadError;

  if (loadError) {
    return (
      <>
        <div>
          <label htmlFor={`${idPrefix}-scout-zone`} className={labelClassName}>
            Zona Scout{required ? '*' : ''}
          </label>
          <input
            id={`${idPrefix}-scout-zone`}
            type="text"
            required={required}
            disabled={disabled}
            value={value.scoutZone}
            onChange={(e) =>
              onChange({
                ...value,
                scoutZoneId: '',
                scoutZone: e.target.value,
              })
            }
            placeholder="Ej: Santiago Oriente"
            className={inputClassName}
          />
        </div>
        <div>
          <label
            htmlFor={`${idPrefix}-scout-district`}
            className={labelClassName}
          >
            Distrito Scout{required ? '*' : ''}
          </label>
          <input
            id={`${idPrefix}-scout-district`}
            type="text"
            required={required}
            disabled={disabled}
            value={value.scoutDistrict}
            onChange={(e) =>
              onChange({
                ...value,
                scoutDistrictId: '',
                scoutDistrict: e.target.value,
              })
            }
            placeholder="Ej: Providencia"
            className={inputClassName}
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-scout-group`} className={labelClassName}>
            Grupo Guía y Scout{required ? '*' : ''}
          </label>
          <input
            id={`${idPrefix}-scout-group`}
            type="text"
            required={required}
            disabled={disabled}
            value={value.scoutGroup}
            onChange={(e) =>
              onChange({
                ...value,
                scoutGroupId: '',
                scoutGroup: e.target.value,
              })
            }
            placeholder="Ej: Grupo San Jorge"
            className={inputClassName}
          />
        </div>
      </>
    );
  }

  const zoneSelectValue = selectedZone
    ? selectedZone.id
    : hasLegacyZone
      ? `__LEGACY__:${value.scoutZone}`
      : '';

  const districtSelectValue = selectedDistrict
    ? selectedDistrict.id
    : hasLegacyDistrict
      ? `__LEGACY__:${value.scoutDistrict}`
      : '';

  const groupSelectValue = customGroupMode
    ? OTHER_GROUP_VALUE
    : selectedGroup
      ? selectedGroup.id
      : hasLegacyGroup
        ? `__LEGACY__:${value.scoutGroup}`
        : '';

  const handleZoneChange = (nextVal: string) => {
    setCustomGroupMode(false);
    if (!nextVal) {
      onChange({
        scoutZoneId: '',
        scoutZone: '',
        scoutDistrictId: '',
        scoutDistrict: '',
        scoutGroupId: '',
        scoutGroup: '',
      });
      return;
    }
    if (nextVal.startsWith('__LEGACY__:')) {
      return;
    }
    const zoneObj = zones?.find((z) => z.id === nextVal);
    if (!zoneObj) return;
    onChange({
      scoutZoneId: zoneObj.id,
      scoutZone: zoneObj.name,
      scoutDistrictId: '',
      scoutDistrict: '',
      scoutGroupId: '',
      scoutGroup: '',
    });
  };

  const handleDistrictChange = (nextVal: string) => {
    setCustomGroupMode(false);
    if (!nextVal) {
      onChange({
        scoutZoneId: selectedZone?.id || value.scoutZoneId,
        scoutZone: selectedZone?.name || value.scoutZone,
        scoutDistrictId: '',
        scoutDistrict: '',
        scoutGroupId: '',
        scoutGroup: '',
      });
      return;
    }
    if (nextVal.startsWith('__LEGACY__:')) {
      return;
    }
    const distObj = districts.find((d) => d.id === nextVal);
    if (!distObj) return;
    onChange({
      scoutZoneId: selectedZone?.id || value.scoutZoneId,
      scoutZone: selectedZone?.name || value.scoutZone,
      scoutDistrictId: distObj.id,
      scoutDistrict: distObj.name,
      scoutGroupId: '',
      scoutGroup: '',
    });
  };

  const handleGroupChange = (nextVal: string) => {
    if (nextVal === OTHER_GROUP_VALUE) {
      setCustomGroupMode(true);
      onChange({
        scoutZoneId: selectedZone?.id || value.scoutZoneId,
        scoutZone: selectedZone?.name || value.scoutZone,
        scoutDistrictId: selectedDistrict?.id || value.scoutDistrictId,
        scoutDistrict: selectedDistrict?.name || value.scoutDistrict,
        scoutGroupId: '',
        scoutGroup: selectedGroup ? '' : value.scoutGroup,
      });
      return;
    }
    setCustomGroupMode(false);
    if (!nextVal) {
      onChange({
        scoutZoneId: selectedZone?.id || value.scoutZoneId,
        scoutZone: selectedZone?.name || value.scoutZone,
        scoutDistrictId: selectedDistrict?.id || value.scoutDistrictId,
        scoutDistrict: selectedDistrict?.name || value.scoutDistrict,
        scoutGroupId: '',
        scoutGroup: '',
      });
      return;
    }
    if (nextVal.startsWith('__LEGACY__:')) {
      return;
    }
    const grpObj = groups.find((g) => g.id === nextVal);
    if (!grpObj) return;
    onChange({
      scoutZoneId: selectedZone?.id || value.scoutZoneId,
      scoutZone: selectedZone?.name || value.scoutZone,
      scoutDistrictId: selectedDistrict?.id || value.scoutDistrictId,
      scoutDistrict: selectedDistrict?.name || value.scoutDistrict,
      scoutGroupId: grpObj.id,
      scoutGroup: grpObj.name,
    });
  };

  return (
    <>
      <div>
        <label htmlFor={`${idPrefix}-scout-zone`} className={labelClassName}>
          Zona Scout{required ? '*' : ''}
        </label>
        <select
          id={`${idPrefix}-scout-zone`}
          value={zoneSelectValue}
          onChange={(e) => handleZoneChange(e.target.value)}
          disabled={disabled || isLoading}
          required={required}
          className={inputClassName}
        >
          <option value="">
            {isLoading ? 'Cargando zonas...' : '— Selecciona una Zona —'}
          </option>
          {hasLegacyZone && (
            <option value={`__LEGACY__:${value.scoutZone}`}>
              {value.scoutZone} (registro actual)
            </option>
          )}
          {(zones || []).map((z) => (
            <option key={z.id} value={z.id}>
              {z.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          htmlFor={`${idPrefix}-scout-district`}
          className={labelClassName}
        >
          Distrito Scout{required ? '*' : ''}
        </label>
        <select
          id={`${idPrefix}-scout-district`}
          value={districtSelectValue}
          onChange={(e) => handleDistrictChange(e.target.value)}
          disabled={disabled || isLoading || (!selectedZone && !hasLegacyDistrict)}
          required={required && Boolean(selectedZone)}
          className={`${inputClassName} disabled:bg-slate-100 disabled:text-slate-500`}
        >
          <option value="">
            {isLoading
              ? 'Cargando distritos...'
              : !selectedZone
                ? 'Primero selecciona una Zona'
                : '— Selecciona un Distrito —'}
          </option>
          {hasLegacyDistrict && (
            <option value={`__LEGACY__:${value.scoutDistrict}`}>
              {value.scoutDistrict} (registro actual)
            </option>
          )}
          {districts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor={`${idPrefix}-scout-group`} className={labelClassName}>
          Grupo Guía y Scout{required ? '*' : ''}
        </label>
        <select
          id={`${idPrefix}-scout-group`}
          value={groupSelectValue}
          onChange={(e) => handleGroupChange(e.target.value)}
          disabled={disabled || isLoading || (!selectedDistrict && !hasLegacyGroup)}
          required={required && Boolean(selectedDistrict) && !customGroupMode}
          className={`${inputClassName} disabled:bg-slate-100 disabled:text-slate-500`}
        >
          <option value="">
            {isLoading
              ? 'Cargando grupos...'
              : !selectedDistrict
                ? 'Primero selecciona un Distrito'
                : '— Selecciona un Grupo —'}
          </option>
          {hasLegacyGroup && (
            <option value={`__LEGACY__:${value.scoutGroup}`}>
              {value.scoutGroup} (registro actual)
            </option>
          )}
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
          {allowCustomGroup && selectedDistrict && (
            <option value={OTHER_GROUP_VALUE}>Otro (especificar)</option>
          )}
        </select>

        {allowCustomGroup && customGroupMode && (
          <input
            id={`${idPrefix}-scout-group-custom`}
            type="text"
            value={value.scoutGroup}
            disabled={disabled}
            required={required}
            onChange={(e) =>
              onChange({
                ...value,
                scoutZoneId: selectedZone?.id || value.scoutZoneId,
                scoutZone: selectedZone?.name || value.scoutZone,
                scoutDistrictId: selectedDistrict?.id || value.scoutDistrictId,
                scoutDistrict: selectedDistrict?.name || value.scoutDistrict,
                scoutGroupId: '',
                scoutGroup: e.target.value,
              })
            }
            placeholder="Especifica el nombre del grupo"
            className={`${inputClassName} mt-2`}
          />
        )}

        {showSocioeconomicBadge && selectedGroup?.socioeconomicType && (
          <p className="mt-1 text-[10px] font-semibold text-slate-500">
            GSE: <span className="text-[#001558]">{selectedGroup.socioeconomicType}</span>
          </p>
        )}
      </div>
    </>
  );
}
