import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import esbuild from 'esbuild';

const require = createRequire(import.meta.url);
const repoRoot = process.cwd();
const cacheParent = path.join(repoRoot, 'node_modules', '.cache');
fs.mkdirSync(cacheParent, { recursive: true });
const tmpDir = fs.mkdtempSync(path.join(cacheParent, 'agsch-geo-test-'));

async function loadTsModule(relativePath) {
  const outFile = path.join(
    tmpDir,
    `${path.basename(relativePath, '.ts')}-${Math.random().toString(36).slice(2)}.cjs`
  );

  await esbuild.build({
    entryPoints: [path.join(repoRoot, relativePath)],
    outfile: outFile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    alias: {
      '@': path.join(repoRoot, 'src'),
    },
    logLevel: 'silent',
  });

  return require(outFile);
}

async function runTests() {
  console.log('🧪 Running AGSCH Geolocation & Mobile Auth Verification Suite...\n');

  const [geoMod, authMod, pushMod, partAuthMod] = await Promise.all([
    loadTsModule('src/lib/geolocationService.ts'),
    loadTsModule('src/lib/auth.ts'),
    loadTsModule('src/lib/pushNotifications.ts'),
    loadTsModule('src/lib/participantAuth.ts'),
  ]);

  // 1. Coordinate bounds validation
  assert.deepEqual(geoMod.validateCoordinates(-33.4489, -70.6693), {
    valid: true,
    lat: -33.4489,
    lon: -70.6693,
  });
  assert.equal(geoMod.validateCoordinates(90, 180).valid, true);
  assert.equal(geoMod.validateCoordinates(-90, -180).valid, true);
  assert.equal(geoMod.validateCoordinates(90.0001, 0).valid, false);
  assert.equal(geoMod.validateCoordinates(-90.5, 0).valid, false);
  assert.equal(geoMod.validateCoordinates(0, 180.1).valid, false);
  assert.equal(geoMod.validateCoordinates(0, -181).valid, false);
  assert.equal(geoMod.validateCoordinates(Number.NaN, -70).valid, false);
  assert.equal(geoMod.validateCoordinates(Number.POSITIVE_INFINITY, -70).valid, false);
  assert.equal(geoMod.validateCoordinates('-33.4', -70).valid, false);
  assert.equal(geoMod.validateCoordinates(null, null).valid, false);
  console.log('✅ TEST 1: Coordinate validation bounds passed');

  // 2. Staff geolocation permissions
  const eventId = 'evt_wsj_2027';
  const makeUser = (globalRole, eventRole) => ({
    id: 'usr_1',
    email: 'staff@agsch.cl',
    name: 'Staff',
    role: globalRole,
    eventRoles: eventRole
      ? [
          {
            eventId,
            eventCode: 'WSJ-2027',
            eventName: 'Polonia 2027',
            role: eventRole,
          },
        ]
      : [],
  });

  assert.equal(
    authMod.getEventPermissions(makeUser('SUPER_ADMIN', null), eventId)
      .canGeolocateParticipants,
    true
  );
  assert.equal(
    authMod.getEventPermissions(makeUser('ADMIN', 'EVENT_ADMIN'), eventId)
      .canGeolocateParticipants,
    true
  );
  assert.equal(
    authMod.getEventPermissions(makeUser('ADMIN', 'COORDINATOR'), eventId)
      .canGeolocateParticipants,
    true
  );
  assert.equal(
    authMod.getEventPermissions(makeUser('ADMIN', 'MEDICAL_STAFF'), eventId)
      .canGeolocateParticipants,
    true
  );
  assert.equal(
    authMod.getEventPermissions(makeUser('ADMIN', 'TREASURER'), eventId)
      .canGeolocateParticipants,
    false
  );
  assert.equal(
    authMod.getEventPermissions(makeUser('USER', 'VIEWER'), eventId)
      .canGeolocateParticipants,
    false
  );
  assert.equal(
    authMod.getEventPermissions(makeUser('USER', null), eventId)
      .canGeolocateParticipants,
    false
  );
  console.log('✅ TEST 2: Staff role geolocation permissions passed');

  // 3. Expo Push validation, chunking & silent vs visible payloads
  assert.equal(
    pushMod.isValidExpoPushToken('ExponentPushToken[abcDEF123_-]'),
    true
  );
  assert.equal(pushMod.isValidExpoPushToken('ExpoPushToken[xyz789]'), true);
  assert.equal(pushMod.isValidExpoPushToken('invalid-token'), false);
  assert.equal(pushMod.isValidExpoPushToken(''), false);
  assert.equal(pushMod.isValidExpoPushToken(null), false);

  const chunks = pushMod.chunkArray(
    Array.from({ length: 250 }, (_, i) => i),
    100
  );
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 100);
  assert.equal(chunks[1].length, 100);
  assert.equal(chunks[2].length, 50);

  const silentMsg = pushMod.buildSilentLocationExpoMessage(
    'ExponentPushToken[abc123]',
    { requestId: 'req_1', participantId: 'part_1' }
  );
  assert.equal(silentMsg._contentAvailable, true);
  assert.equal(silentMsg.priority, 'high');
  assert.equal(silentMsg.title, undefined);
  assert.equal(silentMsg.body, undefined);
  assert.equal(silentMsg.sound, undefined);
  assert.equal(silentMsg.data?.type, 'LOCATION_REQUEST');
  assert.equal(silentMsg.data?.mode, 'SILENT');

  const visibleMsg = pushMod.buildVisibleLocationExpoMessage(
    'ExponentPushToken[abc123]',
    { requestId: 'req_1', participantId: 'part_1', eventName: 'Polonia 2027' }
  );
  assert.equal(visibleMsg.sound, 'default');
  assert.equal(visibleMsg.channelId, 'location-requests');
  assert.ok(visibleMsg.title && visibleMsg.title.length > 0);
  assert.ok(visibleMsg.body && visibleMsg.body.includes('Polonia 2027'));
  assert.equal(visibleMsg.data?.mode, 'VISIBLE');
  console.log('✅ TEST 3: Expo Push tokens, chunking, and silent/visible payloads passed');

  // 4. Portal OTP hashing & 90-day device token generation
  const otpHashA = partAuthMod.hashPortalOtpCode('p_1', '123456');
  const otpHashB = partAuthMod.hashPortalOtpCode('p_2', '123456');
  assert.equal(otpHashA, partAuthMod.hashPortalOtpCode('p_1', ' 123456 '));
  assert.notEqual(otpHashA, otpHashB);

  const issued = partAuthMod.issueDeviceToken();
  assert.ok(issued.rawToken.startsWith('agsch_dev_'));
  assert.equal(partAuthMod.hashDeviceToken(issued.rawToken), issued.tokenHash);
  const daysUntilExpiry =
    (issued.expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
  assert.ok(daysUntilExpiry >= 89 && daysUntilExpiry <= 91);
  console.log('✅ TEST 4: Portal OTP hashing and 90-day device token helpers passed');

  console.log('\n🎉 ALL GEOLOCATION VERIFICATION TESTS PASSED!');
}

runTests()
  .catch((err) => {
    console.error('❌ Verification failed:', err);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
