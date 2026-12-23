import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

function clean(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

function normalizeName(value) {
  return clean(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

async function main() {
  const dataPath = path.resolve(
    process.cwd(),
    'prisma/data/territorial_structure.json'
  );
  const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8'));

  const zonesSorted = [...new Set(raw.zones.map(clean).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })
  );

  console.log(
    `Cargando estructura territorial: ${zonesSorted.length} zonas, ${raw.districts.length} distritos, ${raw.groups.length} grupos...`
  );

  // 1. Upsert Zonas
  const zoneMap = new Map();
  for (let i = 0; i < zonesSorted.length; i++) {
    const name = zonesSorted[i];
    const z = await prisma.scoutZone.upsert({
      where: { name },
      update: { isActive: true, sortOrder: i },
      create: { name, isActive: true, sortOrder: i },
    });
    zoneMap.set(normalizeName(name), z);
  }

  // 2. Upsert Distritos agrupados por zona
  const districtsByZone = new Map();
  for (const d of raw.districts) {
    const zKey = normalizeName(d.zone);
    if (!zoneMap.has(zKey)) {
      throw new Error(`Distrito "${d.name}" referencia zona inexistente: "${d.zone}"`);
    }
    if (!districtsByZone.has(zKey)) districtsByZone.set(zKey, []);
    districtsByZone.get(zKey).push(clean(d.name));
  }

  const districtMap = new Map();
  for (const [zKey, distNames] of districtsByZone.entries()) {
    const zone = zoneMap.get(zKey);
    const uniqueSorted = [...new Set(distNames.filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, 'es', { sensitivity: 'base' })
    );
    for (let i = 0; i < uniqueSorted.length; i++) {
      const name = uniqueSorted[i];
      const dist = await prisma.scoutDistrict.upsert({
        where: { zoneId_name: { zoneId: zone.id, name } },
        update: { isActive: true, sortOrder: i },
        create: { zoneId: zone.id, name, isActive: true, sortOrder: i },
      });
      districtMap.set(`${zKey}||${normalizeName(name)}`, {
        ...dist,
        zone,
      });
    }
  }

  // 3. Upsert Grupos agrupados por distrito
  const groupsByDistrict = new Map();
  for (const g of raw.groups) {
    const dk = `${normalizeName(g.zone)}||${normalizeName(g.district)}`;
    if (!districtMap.has(dk)) {
      throw new Error(
        `Grupo "${g.name}" referencia distrito inexistente: "${g.zone}" -> "${g.district}"`
      );
    }
    if (!groupsByDistrict.has(dk)) groupsByDistrict.set(dk, new Map());
    groupsByDistrict.get(dk).set(normalizeName(g.name), {
      name: clean(g.name),
      socioeconomicType: g.socioeconomicType ? clean(g.socioeconomicType) : null,
    });
  }

  const groupMap = new Map();
  for (const [dk, grpEntries] of groupsByDistrict.entries()) {
    const dist = districtMap.get(dk);
    const sorted = [...grpEntries.values()].sort((a, b) =>
      a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
    );
    for (let i = 0; i < sorted.length; i++) {
      const g = sorted[i];
      const created = await prisma.scoutGroup.upsert({
        where: { districtId_name: { districtId: dist.id, name: g.name } },
        update: {
          socioeconomicType: g.socioeconomicType,
          isActive: true,
          sortOrder: i,
        },
        create: {
          districtId: dist.id,
          name: g.name,
          socioeconomicType: g.socioeconomicType,
          isActive: true,
          sortOrder: i,
        },
      });
      groupMap.set(`${dk}||${normalizeName(g.name)}`, created);
    }
  }

  // 4. Backfill existing participants
  const participants = await prisma.participant.findMany({
    select: {
      id: true,
      scoutZone: true,
      scoutDistrict: true,
      scoutGroup: true,
      scoutZoneId: true,
      scoutDistrictId: true,
      scoutGroupId: true,
    },
  });

  let linkedZone = 0;
  let linkedDistrict = 0;
  let linkedGroup = 0;
  const pendingUpdates = [];

  for (const p of participants) {
    const zClean = clean(p.scoutZone);
    const dClean = clean(p.scoutDistrict);
    const gClean = clean(p.scoutGroup);

    const zKey = zClean ? normalizeName(zClean) : '';
    const dKey = zKey && dClean ? `${zKey}||${normalizeName(dClean)}` : '';
    const gKey = dKey && gClean ? `${dKey}||${normalizeName(gClean)}` : '';

    const matchedZone = zKey ? zoneMap.get(zKey) || null : null;
    const matchedDistrict = dKey ? districtMap.get(dKey) || null : null;
    const matchedGroup = gKey ? groupMap.get(gKey) || null : null;

    if (matchedZone) linkedZone++;
    if (matchedDistrict) linkedDistrict++;
    if (matchedGroup) linkedGroup++;

    const nextZoneId = matchedZone ? matchedZone.id : null;
    const nextZoneName = matchedZone ? matchedZone.name : p.scoutZone;
    const nextDistrictId = matchedDistrict ? matchedDistrict.id : null;
    const nextDistrictName = matchedDistrict ? matchedDistrict.name : p.scoutDistrict;
    const nextGroupId = matchedGroup ? matchedGroup.id : null;
    const nextGroupName = matchedGroup ? matchedGroup.name : p.scoutGroup;

    if (
      nextZoneId !== p.scoutZoneId ||
      nextZoneName !== p.scoutZone ||
      nextDistrictId !== p.scoutDistrictId ||
      nextDistrictName !== p.scoutDistrict ||
      nextGroupId !== p.scoutGroupId ||
      nextGroupName !== p.scoutGroup
    ) {
      pendingUpdates.push({
        id: p.id,
        data: {
          scoutZoneId: nextZoneId,
          scoutZone: nextZoneName,
          scoutDistrictId: nextDistrictId,
          scoutDistrict: nextDistrictName,
          scoutGroupId: nextGroupId,
          scoutGroup: nextGroupName,
        },
      });
    }
  }

  const CHUNK_SIZE = 50;
  for (let i = 0; i < pendingUpdates.length; i += CHUNK_SIZE) {
    const chunk = pendingUpdates.slice(i, i + CHUNK_SIZE);
    await Promise.all(
      chunk.map((item) =>
        prisma.participant.update({
          where: { id: item.id },
          data: item.data,
        })
      )
    );
  }

  const [dbZones, dbDistricts, dbGroups] = await Promise.all([
    prisma.scoutZone.count(),
    prisma.scoutDistrict.count(),
    prisma.scoutGroup.count(),
  ]);

  console.log(
    JSON.stringify(
      {
        dbCounts: { zones: dbZones, districts: dbDistricts, groups: dbGroups },
        participantsTotal: participants.length,
        updatedParticipants: pendingUpdates.length,
        linked: {
          zone: linkedZone,
          district: linkedDistrict,
          group: linkedGroup,
        },
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error('Error seeding territorial structure:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
