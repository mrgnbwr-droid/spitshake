import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { WebSocket } from 'ws';
import { RoomManager } from '../server/ritualStateMachine.js';
import { createDealCard, verifyDealCard } from '../server/summarizer.js';
import { createSpitShakeServer } from '../server/index.js';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const meetScraper = require('../chrome-extension/captionScraper.js');

test('RoomManager enforces spitting in palm before holding out hand and expires outstretched hands', () => {
  const mgr = new RoomManager({ spitTtlMs: 5000, extendTtlMs: 3000 });
  const t0 = 1_700_000_000_000;

  // Trying to extend with a dry palm should be rejected
  const dryAttempt = mgr.extendHand('room-1', { userId: 'alice', userName: 'Alice' }, t0);
  assert.equal(dryAttempt.ok, false);
  assert.match(dryAttempt.reason, /Spit in your palm first/i);

  // Alice spits and extends
  const spitRes = mgr.spit('room-1', { userId: 'alice', userName: 'Alice' }, t0 + 100);
  assert.equal(spitRes.ok, true);
  assert.equal(spitRes.participant.state, 'SPAT');

  const extRes = mgr.extendHand('room-1', { userId: 'alice', userName: 'Alice' }, t0 + 200);
  assert.equal(extRes.ok, true);
  assert.equal(extRes.matched, false);

  // Advance past extendTtlMs (3000ms) -> Bob spits & extends AFTER Alice's hand dropped
  const bobSpit = mgr.spit('room-1', { userId: 'bob', userName: 'Bob' }, t0 + 3500);
  assert.equal(bobSpit.ok, true);
  const bobExt = mgr.extendHand('room-1', { userId: 'bob', userName: 'Bob' }, t0 + 3600);
  assert.equal(bobExt.ok, true);
  assert.equal(bobExt.matched, false, 'Expired hand must not falsely match');
});

test('RoomManager prunes ephemeral rolling messages after TTL and deduplicates multi-client captions', () => {
  const mgr = new RoomManager({ messageTtlMs: 60_000, dedupWindowMs: 10_000 });
  const t0 = 1_700_000_000_000;

  const first = mgr.addMessage(
    'meet-abc-defg-hij',
    { senderName: 'Maya', text: "I'll send the revised deck by Friday.", source: 'meet-caption', timestamp: new Date(t0).toISOString() },
    t0
  );
  assert.ok(first);

  // Second Chrome Extension client in same Google Meet observes identical caption 1.2s later -> suppressed!
  const dup = mgr.addMessage(
    'meet-abc-defg-hij',
    { senderName: 'maya', text: "I'll send the revised deck by Friday. ", source: 'meet-caption', timestamp: new Date(t0 + 1200).toISOString() },
    t0 + 1200
  );
  assert.equal(dup, null, 'Duplicate Meet caption within dedup window must be ignored');

  // Captions should NOT create phantom participants on the hand stage
  const snap1 = mgr.serializeRoom('meet-abc-defg-hij', t0 + 2000);
  assert.equal(snap1.messages.length, 1);
  assert.equal(snap1.participants.length, 0);

  // Advance past 60s ephemeral TTL -> old unsealed utterance auto-purges from RAM
  const snap2 = mgr.serializeRoom('meet-abc-defg-hij', t0 + 65_000);
  assert.equal(snap2.messages.length, 0, 'Unsealed ephemeral messages should expire after TTL');
});

test('Summarizer creates plain-English deal card and verifies canonical SHA-256 integrity', async () => {
  const shookAt = '2026-11-18T01:25:00.000Z';
  const deal = await createDealCard({
    roomId: 'design-sync',
    shookAt,
    participants: [
      { id: 'maya', name: 'Maya Lin', spatAt: '2026-11-18T01:24:52.000Z', extendedAt: '2026-11-18T01:24:55.000Z' },
      { id: 'jordan', name: 'Jordan Vance', spatAt: '2026-11-18T01:24:57.000Z', extendedAt: '2026-11-18T01:25:00.000Z' }
    ],
    messages: [
      {
        senderId: 'maya',
        senderName: 'Maya Lin',
        text: "I'll deliver the full Figma website redesign by December 15.",
        timestamp: '2026-11-18T01:24:30.000Z'
      },
      {
        senderId: 'jordan',
        senderName: 'Jordan Vance',
        text: "Awesome, I'll pay $4,500 split 50/50.",
        timestamp: '2026-11-18T01:24:42.000Z'
      }
    ]
  });

  assert.match(deal.summary.headline, /\$4,500/);
  assert.equal(deal.participants.length, 2);
  assert.equal(verifyDealCard(deal).valid, true);

  // Tamper with a single digit and confirm SHA-256 catches it
  const tampered = structuredClone(deal);
  tampered.summary.plainSummary = tampered.summary.plainSummary.replace('$4,500', '$9,500');
  assert.equal(verifyDealCard(tampered).valid, false);
});

test('End-to-end WebSocket mutual spit-shake saves verified deal card and serves printable receipt', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spitshake-test-'));
  const ledgerPath = path.join(tmpDir, 'ledger.json');
  const { server, wss, sweepInterval } = createSpitShakeServer({ ledgerPath });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseHttp = `http://127.0.0.1:${port}`;
  const baseWs = `ws://127.0.0.1:${port}/ws`;

  const wsA = new WebSocket(baseWs);
  const wsB = new WebSocket(baseWs);

  await Promise.all([
    new Promise((res) => wsA.once('open', res)),
    new Promise((res) => wsB.once('open', res))
  ]);

  const sealedPromise = new Promise((resolve) => {
    wsA.on('message', (raw) => {
      const data = JSON.parse(raw.toString());
      if (data.type === 'handshake:complete') resolve(data.deal);
    });
  });

  wsA.send(JSON.stringify({ type: 'room:join', roomId: 'e2e-room', userId: 'u_maya', userName: 'Maya' }));
  wsB.send(JSON.stringify({ type: 'room:join', roomId: 'e2e-room', userId: 'u_jordan', userName: 'Jordan' }));
  await new Promise((r) => setTimeout(r, 80));

  wsA.send(
    JSON.stringify({
      type: 'chat:send',
      senderName: 'Maya',
      text: "I'll ship the API integration in 2 weeks for $3,200."
    })
  );
  wsB.send(
    JSON.stringify({
      type: 'chat:send',
      senderName: 'Jordan',
      text: "Deal! I'll wire $1,600 upfront today and $1,600 on delivery."
    })
  );
  await new Promise((r) => setTimeout(r, 80));

  // Maya spits & holds out her hand
  wsA.send(JSON.stringify({ type: 'ritual:spit', userName: 'Maya' }));
  wsA.send(JSON.stringify({ type: 'ritual:extend', userName: 'Maya' }));
  await new Promise((r) => setTimeout(r, 50));

  // Jordan spits & holds out his hand -> triggers mutual shake!
  wsB.send(JSON.stringify({ type: 'ritual:spit', userName: 'Jordan' }));
  wsB.send(JSON.stringify({ type: 'ritual:extend', userName: 'Jordan' }));

  const sealedDeal = await sealedPromise;
  assert.ok(sealedDeal.id.startsWith('shake_'));
  assert.match(sealedDeal.summary.headline, /\$3,200/);

  // Verify ledger API & receipt HTML endpoint
  const verifyRes = await fetch(`${baseHttp}/api/ledger/${sealedDeal.id}/verify`);
  const verifyJson = await verifyRes.json();
  assert.equal(verifyJson.valid, true);

  const receiptRes = await fetch(`${baseHttp}/api/ledger/${sealedDeal.id}/receipt.html`);
  assert.equal(receiptRes.status, 200);
  const receiptHtml = await receiptRes.text();
  assert.match(receiptHtml, /Verified Spit-Shake Receipt/);
  assert.match(receiptHtml, new RegExp(sealedDeal.sha256));

  wsA.close();
  wsB.close();
  clearInterval(sweepInterval);
  wss.close();
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(tmpDir, { recursive: true, force: true });
});

test('Google Meet Chrome Extension manifest, assets, URL parsing, and CaptionStabilizer work cleanly', async () => {
  const extDir = path.resolve('chrome-extension');
  const manifest = JSON.parse(await fs.readFile(path.join(extDir, 'manifest.json'), 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  for (const iconRel of Object.values(manifest.icons)) {
    const stat = await fs.stat(path.join(extDir, iconRel));
    assert.ok(stat.size > 0, `Icon ${iconRel} should exist and be non-empty`);
  }
  for (const cs of manifest.content_scripts) {
    for (const f of [...(cs.js || []), ...(cs.css || [])]) {
      const stat = await fs.stat(path.join(extDir, f));
      assert.ok(stat.size > 0, `Content script asset ${f} should exist`);
    }
  }
  await fs.stat(path.join(extDir, manifest.action.default_popup));

  // Meeting code extraction
  assert.equal(meetScraper.extractMeetingCode('/abc-defg-hij'), 'abc-defg-hij');
  assert.equal(meetScraper.extractMeetingCode('/XYZ-mnop-QRS/'), 'xyz-mnop-qrs');
  assert.equal(meetScraper.extractMeetingCode('/'), null);
  assert.equal(meetScraper.extractMeetingCode('/landing'), null);

  // CaptionStabilizer coalesces incremental words into one clean finalized utterance
  const emitted = [];
  const stab = new meetScraper.CaptionStabilizer({
    settleMs: 40,
    onEmit: (u) => emitted.push(u)
  });
  stab.ingest('Jordan', "I'll");
  stab.ingest('Jordan', "I'll wire");
  stab.ingest('Jordan', "I'll wire $1,500 by Friday.");
  await new Promise((r) => setTimeout(r, 90));

  // Re-render of identical caption should be suppressed
  stab.ingest('Jordan', "I'll wire $1,500 by Friday.");
  await new Promise((r) => setTimeout(r, 90));

  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].senderName, 'Jordan');
  assert.equal(emitted[0].text, "I'll wire $1,500 by Friday.");
  assert.equal(emitted[0].source, 'meet-caption');
  stab.destroy();
});
