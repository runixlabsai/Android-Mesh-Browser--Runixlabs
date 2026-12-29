import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NetworkResilienceEngine,
  computePowerGovernor,
  raceMultipath,
} from '../server/networkResilience.ts';

test('power governor adapts to battery, Save-Data, and offline states', () => {
  assert.equal(
    computePowerGovernor({ online: false, batteryPercent: 80, charging: false, saveData: false }).mode,
    'eco'
  );
  assert.equal(
    computePowerGovernor({ online: true, batteryPercent: 8, charging: false, saveData: false }).mode,
    'critical'
  );
  assert.equal(
    computePowerGovernor({ online: true, batteryPercent: 18, charging: false, saveData: false }).mode,
    'eco'
  );
  assert.equal(
    computePowerGovernor({ online: true, batteryPercent: 90, charging: false, saveData: true }).mode,
    'balanced'
  );
  assert.equal(
    computePowerGovernor({ online: true, batteryPercent: 9, charging: true, saveData: false }).mode,
    'normal'
  );
});

test('transport ladder applies hysteresis before demoting and prioritizes TLS 443 on captive portal', () => {
  const engine = new NetworkResilienceEngine();
  const t0 = 1_000_000;

  // Single failure should NOT demote (hysteresis threshold = 2)
  const afterOneFail = engine.recordOutcome('scion_multipath', false, 200, 'timeout', t0);
  assert.equal(afterOneFail?.status, 'healthy');

  // Second consecutive failure demotes to degraded
  const afterTwoFails = engine.recordOutcome('scion_multipath', false, 250, 'timeout', t0 + 100);
  assert.equal(afterTwoFails?.status, 'degraded');

  // Recovery before cooldown expires stays degraded
  const earlyRecovery = engine.recordOutcome('scion_multipath', true, 20, undefined, t0 + 500);
  assert.equal(earlyRecovery?.status, 'degraded');

  // Two consecutive successes after cooldown restore healthy
  engine.recordOutcome('scion_multipath', true, 18, undefined, t0 + 25_000);
  const fullRecovery = engine.recordOutcome('scion_multipath', true, 16, undefined, t0 + 26_000);
  assert.equal(fullRecovery?.status, 'healthy');

  // Captive portal elevates WebSocket over TLS 443
  engine.updateNetworkState({ online: true, captivePortalDetected: true });
  const portalLadder = engine.getRankedLadder(t0 + 27_000);
  assert.equal(portalLadder[0].id, 'ws_tls_443');

  // Offline prioritizes DTN outbox first
  engine.updateNetworkState({ online: false, captivePortalDetected: false });
  const offlineLadder = engine.getRankedLadder(t0 + 28_000);
  assert.equal(offlineLadder[0].id, 'dtn_outbox_queue');
});

test('raceMultipath resolves with fastest candidate and aborts slower losers', async () => {
  let slowAborted = false;

  const outcome = await raceMultipath([
    {
      label: 'slow-relay',
      run: (signal) =>
        new Promise<string>((resolve, reject) => {
          const timer = setTimeout(() => resolve('slow'), 500);
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            slowAborted = true;
            reject(new Error('aborted'));
          });
        }),
    },
    {
      label: 'fast-relay',
      run: async () => {
        await new Promise((r) => setTimeout(r, 15));
        return 'fast';
      },
    },
  ]);

  assert.equal(outcome.winnerLabel, 'fast-relay');
  assert.equal(outcome.value, 'fast');
  assert.deepEqual(outcome.abortedCandidates, ['slow-relay']);
  assert.equal(slowAborted, true);
});

test('DTN bundle store deduplicates by SHA-256, orders by priority, enforces TTL and hop limits', () => {
  const engine = new NetworkResilienceEngine();
  const now = Date.now();

  const first = engine.addDtnBundle({
    payload: 'hello-mesh',
    channel: 'edge',
    priority: 'bulk',
    ttlSeconds: 120,
    createdAt: now,
  });
  assert.equal(first.deduplicated, false);

  const dup = engine.addDtnBundle({
    id: first.bundle.id,
    payload: 'hello-mesh',
    channel: 'edge',
    priority: 'bulk',
    createdAt: now,
  });
  assert.equal(dup.deduplicated, true);

  engine.addDtnBundle({
    payload: 'urgent-alert',
    channel: 'edge',
    priority: 'critical',
    ttlSeconds: 120,
    createdAt: now + 1,
  });

  const listed = engine.listDtnBundles();
  assert.equal(listed[0].priority, 'critical');
  assert.equal(listed[1].priority, 'bulk');

  // Hop limit enforcement
  assert.throws(() => {
    engine.addDtnBundle({
      payload: 'too-many-hops',
      hops: 6,
      maxHops: 6,
    });
  }, /maximum hop count/);

  // TTL expiration pruning
  const removed = engine.pruneExpiredBundles(now + 130_000);
  assert.equal(removed, 2);
  assert.equal(engine.listDtnBundles().length, 0);
});
