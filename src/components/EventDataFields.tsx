'use client';

import React, { useMemo, useState } from 'react';
import { Globe, Layers, Plus, Trash2, ChevronDown, ChevronUp } from 'lucide-react';
import {
  LANGUAGE_SKILL_KEYS,
  LANGUAGE_SKILL_LABELS,
  MCER_LEVEL_OPTIONS,
  evaluateFieldCondition,
  formatEventDataValue,
  groupSchemaBySection,
  isEventDataValueEmpty,
  isLanguageMatrixValue,
  parseCustomFieldsSchema,
  parseParticipantEventData,
  type EventCustomFieldDefinition,
  type LanguageProficiencyMatrix,
  type LanguageSkillKey,
  type ParticipantEventData,
} from '@/lib/eventData';

export interface EventDataViewerProps {
  schema?: EventCustomFieldDefinition[] | null;
  data?: ParticipantEventData | null;
  eventName?: string | null;
}

export function EventDataViewer({
  schema: rawSchema,
  data: rawData,
  eventName,
}: EventDataViewerProps) {
  const schema = useMemo(() => parseCustomFieldsSchema(rawSchema), [rawSchema]);
  const data = useMemo(() => parseParticipantEventData(rawData), [rawData]);

  const sections = useMemo(() => groupSchemaBySection(schema), [schema]);
  const schemaKeys = useMemo(() => new Set(schema.map((f) => f.key)), [schema]);
  const extraEntries = useMemo(
    () =>
      Object.entries(data).filter(
        ([k, v]) => !schemaKeys.has(k) && !isEventDataValueEmpty(v)
      ),
    [data, schemaKeys]
  );

  if (schema.length === 0 && extraEntries.length === 0) {
    return null;
  }

  return (
    <div className="space-y-4">
      {sections.map(({ section, fields }) => {
        // Show conditional fields when condition matches OR when value is already populated
        const visibleFields = fields.filter((field) => {
          const hasValue = !isEventDataValueEmpty(data[field.key]);
          if (!field.showWhen) return true;
          return hasValue || evaluateFieldCondition(field.showWhen, data);
        });

        if (visibleFields.length === 0) return null;

        const matrixFields = visibleFields.filter((f) => f.type === 'language_matrix');
        const scalarFields = visibleFields.filter((f) => f.type !== 'language_matrix');

        return (
          <div
            key={section}
            className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs"
          >
            <h3 className="text-xs font-bold text-[#001558] uppercase tracking-wider mb-3 pb-2 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#FEB135]" />
                {section}
              </span>
              {eventName && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#EEF2FF] text-[#001558] border border-[#001558]/15 normal-case">
                  {eventName}
                </span>
              )}
            </h3>

            {scalarFields.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {scalarFields.map((field) => {
                  const val = data[field.key];
                  const formatted = formatEventDataValue(val, field);
                  const isLong = field.type === 'textarea';
                  return (
                    <div
                      key={field.key}
                      className={isLong ? 'sm:col-span-2 lg:col-span-3' : undefined}
                    >
                      <span className="text-slate-500 block text-[11px]">
                        {field.label}
                      </span>
                      {field.type === 'boolean' ? (
                        <span
                          className={`inline-flex items-center px-2 py-0.5 mt-0.5 rounded-full text-[10px] font-bold border ${
                            val === true
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : val === false
                                ? 'bg-slate-100 text-slate-600 border-slate-200'
                                : 'bg-slate-50 text-slate-400 border-slate-200'
                          }`}
                        >
                          {val === true ? 'Sí' : val === false ? 'No' : 'No registrado'}
                        </span>
                      ) : (
                        <span className="text-slate-800 font-medium break-words">
                          {formatted || 'No registrado'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {matrixFields.length > 0 && (
              <div className={scalarFields.length > 0 ? 'mt-4 overflow-x-auto' : 'overflow-x-auto'}>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F5F6F8] border-b border-slate-200 text-[10px] font-bold text-slate-600 uppercase tracking-wider">
                      <th className="py-2 px-3">Idioma</th>
                      {LANGUAGE_SKILL_KEYS.map((skill) => (
                        <th key={skill} className="py-2 px-3">
                          {LANGUAGE_SKILL_LABELS[skill]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {matrixFields.map((field) => {
                      const val = data[field.key];
                      const matrix = isLanguageMatrixValue(val) ? val : {};
                      const hasAny = LANGUAGE_SKILL_KEYS.some((s) => Boolean(matrix[s]?.trim()));
                      return (
                        <tr key={field.key} className="hover:bg-[#FFFBF0]/40">
                          <td className="py-2 px-3 font-bold text-[#001558]">
                            {field.label}
                          </td>
                          {LANGUAGE_SKILL_KEYS.map((skill) => (
                            <td key={skill} className="py-2 px-3 text-slate-700">
                              {hasAny ? matrix[skill]?.trim() || '—' : 'No registrado'}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}

      {extraEntries.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <h3 className="text-xs font-bold text-[#001558] uppercase tracking-wider mb-3 pb-2 border-b border-slate-200 flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#FEB135]" />
            Otros datos del evento
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {extraEntries.map(([key, value]) => (
              <div key={key}>
                <span className="text-slate-500 block text-[11px] font-mono">
                  {key}
                </span>
                <span className="text-slate-800 font-medium break-words">
                  {formatEventDataValue(value)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export interface EventDataEditorProps {
  schema?: EventCustomFieldDefinition[] | null;
  value: ParticipantEventData;
  onChange: (next: ParticipantEventData) => void;
  portalMode?: boolean;
  inputClassName?: string;
  idPrefix?: string;
}

const DEFAULT_INPUT_CLASS =
  'w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none transition-all';

export function EventDataEditor({
  schema: rawSchema,
  value,
  onChange,
  portalMode = false,
  inputClassName = DEFAULT_INPUT_CLASS,
  idPrefix = 'ed',
}: EventDataEditorProps) {
  const schema = useMemo(() => parseCustomFieldsSchema(rawSchema), [rawSchema]);
  const [showConditional, setShowConditional] = useState(false);
  const [newExtraKey, setNewExtraKey] = useState('');
  const [newExtraVal, setNewExtraVal] = useState('');

  const filteredSchema = useMemo(
    () => (portalMode ? schema.filter((f) => f.portalEditable !== false) : schema),
    [schema, portalMode]
  );

  const sections = useMemo(
    () => groupSchemaBySection(filteredSchema),
    [filteredSchema]
  );

  const schemaKeys = useMemo(() => new Set(schema.map((f) => f.key)), [schema]);
  const extraKeys = useMemo(
    () => Object.keys(value).filter((k) => !schemaKeys.has(k)),
    [value, schemaKeys]
  );

  const updateKey = (
    key: string,
    nextVal: string | boolean | LanguageProficiencyMatrix | null
  ) => {
    const next: ParticipantEventData = { ...value };
    if (isEventDataValueEmpty(nextVal)) {
      delete next[key];
    } else {
      next[key] = nextVal;
    }
    onChange(next);
  };

  const updateMatrixSkill = (
    key: string,
    skill: LanguageSkillKey,
    level: string
  ) => {
    const current = isLanguageMatrixValue(value[key])
      ? (value[key] as LanguageProficiencyMatrix)
      : {};
    const nextMatrix: LanguageProficiencyMatrix = { ...current };
    if (level.trim()) {
      nextMatrix[skill] = level.trim();
    } else {
      delete nextMatrix[skill];
    }
    updateKey(key, Object.keys(nextMatrix).length > 0 ? nextMatrix : null);
  };

  const handleAddExtraField = () => {
    const key = newExtraKey.trim().replace(/[^a-zA-Z0-9_]/g, '');
    if (!key) return;
    updateKey(key, newExtraVal.trim() || null);
    setNewExtraKey('');
    setNewExtraVal('');
  };

  if (portalMode && filteredSchema.length === 0) {
    return null;
  }

  return (
    <div className="space-y-4">
      {sections.map(({ section, fields }) => {
        const hasConditionalFields = fields.some((f) => Boolean(f.showWhen));
        const visibleFields = fields.filter((field) => {
          if (!field.showWhen) return true;
          if (showConditional) return true;
          const hasValue = !isEventDataValueEmpty(value[field.key]);
          return hasValue || evaluateFieldCondition(field.showWhen, value);
        });

        const hiddenConditionalCount = fields.length - visibleFields.length;

        return (
          <div
            key={section}
            className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <h4 className="text-[11px] font-extrabold text-[#001558] uppercase tracking-wider flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[#FEB135]" />
                {section}
              </h4>

              {hasConditionalFields && !portalMode && (
                <button
                  type="button"
                  onClick={() => setShowConditional((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[10px] font-bold text-[#001558] hover:bg-slate-100 cursor-pointer"
                >
                  {showConditional ? (
                    <>
                      <ChevronUp className="w-3 h-3" />
                      Ocultar campos de Visa Schengen
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3 h-3" />
                      Mostrar campos de Visa Schengen
                      {hiddenConditionalCount > 0 ? ` (${hiddenConditionalCount})` : ''}
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {visibleFields.map((field) => {
                const fieldId = `${idPrefix}-${field.key}`;
                const rawVal = value[field.key];

                if (field.type === 'language_matrix') {
                  const matrix = isLanguageMatrixValue(rawVal) ? rawVal : {};
                  const levelOptions =
                    field.options && field.options.length > 0
                      ? field.options
                      : [...MCER_LEVEL_OPTIONS];
                  return (
                    <div
                      key={field.key}
                      className="sm:col-span-2 lg:col-span-3 bg-white border border-slate-200 rounded-xl p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-bold text-[#001558] text-xs">
                          {field.label}
                        </span>
                        {field.helpText && (
                          <span className="text-[10px] text-slate-500">
                            {field.helpText}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                        {LANGUAGE_SKILL_KEYS.map((skill) => {
                          const currentVal = matrix[skill]?.trim() || '';
                          const hasCustom =
                            Boolean(currentVal) && !levelOptions.includes(currentVal);
                          return (
                            <div key={skill}>
                              <label
                                htmlFor={`${fieldId}-${skill}`}
                                className="block text-[10px] font-semibold text-slate-600 mb-1"
                              >
                                {LANGUAGE_SKILL_LABELS[skill]}
                              </label>
                              <select
                                id={`${fieldId}-${skill}`}
                                value={currentVal}
                                onChange={(e) =>
                                  updateMatrixSkill(field.key, skill, e.target.value)
                                }
                                className={inputClassName}
                              >
                                <option value="">Sin especificar</option>
                                {levelOptions.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                                {hasCustom && (
                                  <option value={currentVal}>{currentVal}</option>
                                )}
                              </select>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                }

                if (field.type === 'boolean') {
                  const checked = rawVal === true;
                  return (
                    <label
                      key={field.key}
                      htmlFor={fieldId}
                      className="flex items-start gap-2 pt-2 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      <input
                        id={fieldId}
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => updateKey(field.key, e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        {field.label}
                        {field.helpText && (
                          <span className="block text-[10px] font-normal text-slate-500">
                            {field.helpText}
                          </span>
                        )}
                      </span>
                    </label>
                  );
                }

                if (field.type === 'select') {
                  const currentStr = typeof rawVal === 'string' ? rawVal : '';
                  const opts = field.options || [];
                  const isCustom =
                    Boolean(currentStr) && !opts.includes(currentStr);
                  return (
                    <div key={field.key}>
                      <label
                        htmlFor={fieldId}
                        className="block text-slate-700 mb-1 font-semibold"
                      >
                        {field.label}
                        {field.required ? '*' : ''}
                      </label>
                      <select
                        id={fieldId}
                        value={currentStr}
                        onChange={(e) => updateKey(field.key, e.target.value || null)}
                        className={inputClassName}
                      >
                        <option value="">Sin especificar</option>
                        {opts.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                        {isCustom && field.allowCustom !== false && (
                          <option value={currentStr}>{currentStr}</option>
                        )}
                      </select>
                      {field.helpText && (
                        <p className="mt-1 text-[10px] text-slate-500">{field.helpText}</p>
                      )}
                    </div>
                  );
                }

                if (field.type === 'textarea') {
                  const currentStr = typeof rawVal === 'string' ? rawVal : '';
                  return (
                    <div key={field.key} className="sm:col-span-2 lg:col-span-3">
                      <label
                        htmlFor={fieldId}
                        className="block text-slate-700 mb-1 font-semibold"
                      >
                        {field.label}
                        {field.required ? '*' : ''}
                      </label>
                      <textarea
                        id={fieldId}
                        rows={2}
                        value={currentStr}
                        onChange={(e) => updateKey(field.key, e.target.value)}
                        placeholder={field.placeholder}
                        className={inputClassName}
                      />
                      {field.helpText && (
                        <p className="mt-1 text-[10px] text-slate-500">{field.helpText}</p>
                      )}
                    </div>
                  );
                }

                const currentStr = typeof rawVal === 'string' ? rawVal : '';
                const inputType =
                  field.type === 'email'
                    ? 'email'
                    : field.type === 'date'
                      ? 'date'
                      : 'text';
                return (
                  <div key={field.key}>
                    <label
                      htmlFor={fieldId}
                      className="block text-slate-700 mb-1 font-semibold"
                    >
                      {field.label}
                      {field.required ? '*' : ''}
                    </label>
                    <input
                      id={fieldId}
                      type={inputType}
                      value={inputType === 'date' ? currentStr.slice(0, 10) : currentStr}
                      onChange={(e) => updateKey(field.key, e.target.value)}
                      placeholder={field.placeholder}
                      className={inputClassName}
                    />
                    {field.helpText && (
                      <p className="mt-1 text-[10px] text-slate-500">{field.helpText}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* Admin free-form extra JSON fields */}
      {!portalMode && (
        <div className="bg-white border border-dashed border-slate-300 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[11px] font-extrabold text-[#001558] uppercase tracking-wider flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#FEB135]" />
              Campos JSON adicionales
            </h4>
            <span className="text-[10px] text-slate-500">
              Para datos extra fuera del esquema del evento
            </span>
          </div>

          {extraKeys.length > 0 && (
            <div className="space-y-2">
              {extraKeys.map((k) => {
                const rawVal = value[k];
                const displayVal =
                  typeof rawVal === 'string'
                    ? rawVal
                    : formatEventDataValue(rawVal);
                return (
                  <div
                    key={k}
                    className="grid grid-cols-1 sm:grid-cols-[180px_1fr_auto] gap-2 items-center"
                  >
                    <span className="font-mono text-[11px] font-bold text-slate-700 truncate">
                      {k}
                    </span>
                    <input
                      type="text"
                      value={displayVal}
                      onChange={(e) => updateKey(k, e.target.value)}
                      className={inputClassName}
                    />
                    <button
                      type="button"
                      onClick={() => updateKey(k, null)}
                      title={`Eliminar ${k}`}
                      className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr_auto] gap-2 items-end pt-1">
            <div>
              <label
                htmlFor={`${idPrefix}-extra-key`}
                className="block text-[10px] font-semibold text-slate-600 mb-1"
              >
                Nueva clave (ej: poleraExtra)
              </label>
              <input
                id={`${idPrefix}-extra-key`}
                type="text"
                value={newExtraKey}
                onChange={(e) => setNewExtraKey(e.target.value)}
                placeholder="claveEvento"
                className={`${inputClassName} font-mono`}
              />
            </div>
            <div>
              <label
                htmlFor={`${idPrefix}-extra-val`}
                className="block text-[10px] font-semibold text-slate-600 mb-1"
              >
                Valor
              </label>
              <input
                id={`${idPrefix}-extra-val`}
                type="text"
                value={newExtraVal}
                onChange={(e) => setNewExtraVal(e.target.value)}
                placeholder="Valor del campo"
                className={inputClassName}
              />
            </div>
            <button
              type="button"
              onClick={handleAddExtraField}
              disabled={!newExtraKey.trim()}
              className="px-3 py-2 rounded-lg bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-bold inline-flex items-center justify-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Agregar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
