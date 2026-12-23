import { prisma } from '@/lib/prisma';
import type {
  ScoutDistrictCatalogDTO,
  ScoutGroupCatalogDTO,
  ScoutZoneCatalogDTO,
} from '@/types/domain';

export function normalizeTerritorialName(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function optTrimmed(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const cleaned = val.trim().replace(/\s+/g, ' ');
  return cleaned.length > 0 ? cleaned : null;
}

export function hasTerritorialInput(body: Record<string, unknown>): boolean {
  return (
    body.scoutZoneId !== undefined ||
    body.scoutDistrictId !== undefined ||
    body.scoutGroupId !== undefined ||
    body.scoutZone !== undefined ||
    body.scoutDistrict !== undefined ||
    body.scoutGroup !== undefined
  );
}

export interface TerritorialResolution {
  scoutZoneId: string | null;
  scoutZone: string | null;
  scoutDistrictId: string | null;
  scoutDistrict: string | null;
  scoutGroupId: string | null;
  scoutGroup: string | null;
}

/**
 * Loads the active territorial hierarchy (Zone -> District -> Group),
 * sorted alphabetically in Spanish at every level.
 */
export async function getTerritorialCatalog(): Promise<ScoutZoneCatalogDTO[]> {
  const zones = await prisma.scoutZone.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    include: {
      districts: {
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        include: {
          groups: {
            where: { isActive: true },
            orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
            select: {
              id: true,
              name: true,
              socioeconomicType: true,
            },
          },
        },
      },
    },
  });

  return zones
    .map((z): ScoutZoneCatalogDTO => ({
      id: z.id,
      name: z.name,
      districts: z.districts
        .map((d): ScoutDistrictCatalogDTO => ({
          id: d.id,
          name: d.name,
          groups: d.groups
            .map((g): ScoutGroupCatalogDTO => ({
              id: g.id,
              name: g.name,
              socioeconomicType: g.socioeconomicType,
            }))
            .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
}

/**
 * Resolves Zone, District, and Group foreign keys and canonical names while
 * preserving unmatched legacy/custom strings with null FK IDs.
 */
export async function resolveTerritorialSelection(
  input: Record<string, unknown>
): Promise<TerritorialResolution> {
  const zoneIdInput = optTrimmed(input.scoutZoneId);
  const districtIdInput = optTrimmed(input.scoutDistrictId);
  const groupIdInput = optTrimmed(input.scoutGroupId);
  const zoneNameInput = optTrimmed(input.scoutZone);
  const districtNameInput = optTrimmed(input.scoutDistrict);
  const groupNameInput = optTrimmed(input.scoutGroup);

  // 1. Group ID takes precedence and guarantees parent consistency
  if (groupIdInput) {
    const group = await prisma.scoutGroup.findUnique({
      where: { id: groupIdInput },
      include: {
        district: {
          include: {
            zone: true,
          },
        },
      },
    });
    if (group) {
      return {
        scoutZoneId: group.district.zone.id,
        scoutZone: group.district.zone.name,
        scoutDistrictId: group.district.id,
        scoutDistrict: group.district.name,
        scoutGroupId: group.id,
        scoutGroup: group.name,
      };
    }
  }

  // 2. District ID resolves zone + district, and optionally matches group by name
  if (districtIdInput) {
    const district = await prisma.scoutDistrict.findUnique({
      where: { id: districtIdInput },
      include: {
        zone: true,
        groups: {
          where: { isActive: true },
          select: { id: true, name: true },
        },
      },
    });
    if (district) {
      const matchedGroup = groupNameInput
        ? district.groups.find(
            (g) =>
              normalizeTerritorialName(g.name) ===
              normalizeTerritorialName(groupNameInput)
          ) || null
        : null;
      return {
        scoutZoneId: district.zone.id,
        scoutZone: district.zone.name,
        scoutDistrictId: district.id,
        scoutDistrict: district.name,
        scoutGroupId: matchedGroup ? matchedGroup.id : null,
        scoutGroup: matchedGroup ? matchedGroup.name : groupNameInput,
      };
    }
  }

  // 3. Zone ID resolves zone, and optionally matches district/group by name inside that zone
  if (zoneIdInput) {
    const zone = await prisma.scoutZone.findUnique({
      where: { id: zoneIdInput },
      include: {
        districts: {
          where: { isActive: true },
          include: {
            groups: {
              where: { isActive: true },
              select: { id: true, name: true },
            },
          },
        },
      },
    });
    if (zone) {
      const matchedDistrict = districtNameInput
        ? zone.districts.find(
            (d) =>
              normalizeTerritorialName(d.name) ===
              normalizeTerritorialName(districtNameInput)
          ) || null
        : null;
      const matchedGroup =
        matchedDistrict && groupNameInput
          ? matchedDistrict.groups.find(
              (g) =>
                normalizeTerritorialName(g.name) ===
                normalizeTerritorialName(groupNameInput)
            ) || null
          : null;
      return {
        scoutZoneId: zone.id,
        scoutZone: zone.name,
        scoutDistrictId: matchedDistrict ? matchedDistrict.id : null,
        scoutDistrict: matchedDistrict ? matchedDistrict.name : districtNameInput,
        scoutGroupId: matchedGroup ? matchedGroup.id : null,
        scoutGroup: matchedGroup ? matchedGroup.name : groupNameInput,
      };
    }
  }

  // 4. Only string values (or explicit clear)
  if (!zoneNameInput && !districtNameInput && !groupNameInput) {
    return {
      scoutZoneId: null,
      scoutZone: null,
      scoutDistrictId: null,
      scoutDistrict: null,
      scoutGroupId: null,
      scoutGroup: null,
    };
  }

  const catalog = await getTerritorialCatalog();
  const matchedZone = zoneNameInput
    ? catalog.find(
        (z) =>
          normalizeTerritorialName(z.name) ===
          normalizeTerritorialName(zoneNameInput)
      ) || null
    : null;
  const matchedDistrict =
    matchedZone && districtNameInput
      ? matchedZone.districts.find(
          (d) =>
            normalizeTerritorialName(d.name) ===
            normalizeTerritorialName(districtNameInput)
        ) || null
      : null;
  const matchedGroup =
    matchedDistrict && groupNameInput
      ? matchedDistrict.groups.find(
          (g) =>
            normalizeTerritorialName(g.name) ===
            normalizeTerritorialName(groupNameInput)
        ) || null
      : null;

  return {
    scoutZoneId: matchedZone ? matchedZone.id : null,
    scoutZone: matchedZone ? matchedZone.name : zoneNameInput,
    scoutDistrictId: matchedDistrict ? matchedDistrict.id : null,
    scoutDistrict: matchedDistrict ? matchedDistrict.name : districtNameInput,
    scoutGroupId: matchedGroup ? matchedGroup.id : null,
    scoutGroup: matchedGroup ? matchedGroup.name : groupNameInput,
  };
}
