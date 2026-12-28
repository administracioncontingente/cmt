'use client';

import React from 'react';
import { ExternalLink } from 'lucide-react';
import {
  STANDARD_PASSPORT_TYPES,
  isStandardPassportType,
  isValidPassportImageUrl,
} from '@/lib/passport';

export interface PassportFormValue {
  passportType: string;
  passportNumber: string;
  passportIssuedAt: string;
  passportExpiresAt: string;
  passportCountry: string;
  passportImageUrl: string;
}

export interface PassportFieldsProps {
  idPrefix: string;
  value: PassportFormValue;
  onChange: (next: PassportFormValue) => void;
  inputClassName: string;
  labelClassName?: string;
}

/**
 * Reusable 6-field passport form block shared across admin, portal, and public registration forms.
 */
export function PassportFields({
  idPrefix,
  value,
  onChange,
  inputClassName,
  labelClassName = 'block text-slate-700 mb-1 font-semibold',
}: PassportFieldsProps) {
  const update = (key: keyof PassportFormValue, fieldValue: string) => {
    onChange({ ...value, [key]: fieldValue });
  };

  const trimmedType = value.passportType.trim();
  const hasCustomType =
    Boolean(trimmedType) && !isStandardPassportType(trimmedType);
  const canPreviewUrl = isValidPassportImageUrl(value.passportImageUrl);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
      <div>
        <label htmlFor={`${idPrefix}-passport-type`} className={labelClassName}>
          Tipo de Pasaporte
        </label>
        <select
          id={`${idPrefix}-passport-type`}
          value={value.passportType}
          onChange={(e) => update('passportType', e.target.value)}
          className={inputClassName}
        >
          <option value="">Seleccionar...</option>
          {STANDARD_PASSPORT_TYPES.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
          {hasCustomType && <option value={trimmedType}>{trimmedType}</option>}
        </select>
      </div>

      <div>
        <label
          htmlFor={`${idPrefix}-passport-number`}
          className={labelClassName}
        >
          Número de Pasaporte
        </label>
        <input
          id={`${idPrefix}-passport-number`}
          type="text"
          value={value.passportNumber}
          onChange={(e) =>
            update('passportNumber', e.target.value.toUpperCase())
          }
          placeholder="Ej: P12345678"
          className={`${inputClassName} font-mono uppercase`}
        />
      </div>

      <div>
        <label
          htmlFor={`${idPrefix}-passport-country`}
          className={labelClassName}
        >
          País Emisor
        </label>
        <input
          id={`${idPrefix}-passport-country`}
          type="text"
          value={value.passportCountry}
          onChange={(e) => update('passportCountry', e.target.value)}
          placeholder="Ej: Chile"
          className={inputClassName}
        />
      </div>

      <div>
        <label
          htmlFor={`${idPrefix}-passport-issued-at`}
          className={labelClassName}
        >
          Fecha de Emisión
        </label>
        <input
          id={`${idPrefix}-passport-issued-at`}
          type="date"
          value={value.passportIssuedAt}
          onChange={(e) => update('passportIssuedAt', e.target.value)}
          className={inputClassName}
        />
      </div>

      <div>
        <label
          htmlFor={`${idPrefix}-passport-expires-at`}
          className={labelClassName}
        >
          Fecha de Vencimiento
        </label>
        <input
          id={`${idPrefix}-passport-expires-at`}
          type="date"
          value={value.passportExpiresAt}
          onChange={(e) => update('passportExpiresAt', e.target.value)}
          className={inputClassName}
        />
      </div>

      <div className="sm:col-span-2 lg:col-span-3">
        <div className="flex items-center justify-between gap-2 mb-1">
          <label
            htmlFor={`${idPrefix}-passport-image-url`}
            className="block text-slate-700 font-semibold"
          >
            Imagen de Pasaporte (URL)
          </label>
          {canPreviewUrl && (
            <a
              href={value.passportImageUrl.trim()}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#001558] hover:underline"
            >
              Ver enlace <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
        <input
          id={`${idPrefix}-passport-image-url`}
          type="url"
          value={value.passportImageUrl}
          onChange={(e) => update('passportImageUrl', e.target.value)}
          placeholder="https://drive.google.com/..."
          className={inputClassName}
        />
      </div>
    </div>
  );
}
