import { SoundEngine } from './soundEngine.js';
import { initHostBridge } from './hostBridge.js';
import { VoiceCapture } from './voiceCapture.js';

const EXTEND_MAX_MS = 18_000;
const LOCAL_LEDGER_KEY = 'spitshake.localLedger.v1';

const sound = new SoundEngine();

const els = {
  platformBadge: document.getElementById('platformBadge'),
  inviteBtn: document.getElementById('inviteBtn'),
  muteBtn: document.getElementById('muteBtn'),
  ledgerBtn: document.getElementById('ledgerBtn'),
  ledgerCount: document.getElementById('ledgerCount'),
  nameInput: document.getElementById('nameInput'),
  roomLabel: document.getElementById('roomLabel'),
  counterpartyBanner: document.getElementById('counterpartyBanner'),
  bannerText: document.getElementById('bannerText'),
  bannerTimer: document.getElementById('bannerTimer'),
  themName: document.getElementById('themName'),
  themStatusChip: document.getElementById('themStatusChip'),
  centerStatusPill: document.getElementById('centerStatusPill'),
  themHandGroup: document.getElementById('themHandGroup'),
  themDroplets: document.getElementById('themDroplets'),
  youHandGroup: document.getElementById('youHandGroup'),
  youDroplets: document.getElementById('youDroplets'),
  spitArc: document.getElementById('spitArc'),
  claspBurst: document.getElementById('claspBurst'),
  youStageName: document.getElementById('youStageName'),
  youStatusChip: document.getElementById('youStatusChip'),
  spitBtn: document.getElementById('spitBtn'),
  spitSubtext: document.getElementById('spitSubtext'),
  extendBtn: document.getElementById('extendBtn'),
  extendSubtext: document.getElementById('extendSubtext'),
  countdownTrack: document.getElementById('countdownTrack'),
  countdownFill: document.getElementById('countdownFill'),
  retractRow: document.getElementById('retractRow'),
  countdownLabel: document.getElementById('countdownLabel'),
  retractBtn: document.getElementById('retractBtn'),
  voiceBtn: document.getElementById('voiceBtn'),
  voiceInterimBar: document.getElementById('voiceInterimBar'),
  voiceStatusNote: document.getElementById('voiceStatusNote'),
  msgCountLabel: document.getElementById('msgCountLabel'),
  chatFeed: document.getElementById('chatFeed'),
  chatForm: document.getElementById('chatForm'),
  chatInput: document.getElementById('chatInput'),
  joinOverlay: document.getElementById('joinOverlay'),
  joinRoomLabel: document.getElementById('joinRoomLabel'),
  joinForm: document.getElementById('joinForm'),
  joinNameInput: document.getElementById('joinNameInput'),
  copyToast: document.getElementById('copyToast'),
  drawerBackdrop: document.getElementById('drawerBackdrop'),
  drawerBadge: document.getElementById('drawerBadge'),
  closeDrawerBtn: document.getElementById('closeDrawerBtn'),
  drawerBody: document.getElementById('drawerBody')
};

const state = {
  ctx: null,
  ws: null,
  voice: null,
  serverClockOffsetMs: 0,
  room: { participants: [], messages: [] },
  deals: [],
  lastTickSecond: null,
  toastTimer: null
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(text, durationMs = 2600) {
  els.copyToast.textContent = text;
  els.copyToast.classList.add('show');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => els.copyToast.classList.remove('show'), durationMs);
}

function loadLocalDeals() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_LEDGER_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveDealLocally(deal) {
  const existing = loadLocalDeals();
  const idx = existing.findIndex((d) => d.id === deal.id);
  if (idx >= 0) existing[idx] = deal;
  else existing.unshift(deal);
  localStorage.setItem(LOCAL_LEDGER_KEY, JSON.stringify(existing.slice(0, 100)));
}

async function refreshLedger() {
  try {
    const resp = await fetch(`/api/ledger?roomId=${encodeURIComponent(state.ctx.roomId)}`);
    if (resp.ok) {
      const data = await resp.json();
      const serverDeals = data.deals || [];
      serverDeals.forEach(saveDealLocally);
      state.deals = serverDeals;
    } else {
      state.deals = loadLocalDeals().filter((d) => d.roomId === state.ctx.roomId);
    }
  } catch {
    state.deals = loadLocalDeals().filter((d) => d.roomId === state.ctx.roomId);
  }
  els.ledgerCount.textContent = `(${state.deals.length})`;
}

function getMe() {
  return state.room.participants.find((p) => p.id === state.ctx.userId) || {
    id: state.ctx.userId,
    name: state.ctx.userName,
    state: 'IDLE',
    expiresAt: null
  };
}

function getCounterparty() {
  const others = state.room.participants.filter((p) => p.id !== state.ctx.userId);
  if (others.length === 0) return null;
  const rank = { SHAKING: 4, EXTENDED: 3, SPAT: 2, IDLE: 1 };
  return others.sort((a, b) => (rank[b.state] || 0) - (rank[a.state] || 0))[0];
}

function triggerSpitFlightAnimation() {
  els.spitArc.classList.remove('shoot');
  void els.spitArc.offsetWidth;
  els.spitArc.classList.add('shoot');
}

function triggerClaspBurstAnimation() {
  els.claspBurst.classList.remove('boom');
  void els.claspBurst.offsetWidth;
  els.claspBurst.classList.add('boom');
}

function renderStage() {
  const nowServer = Date.now() + state.serverClockOffsetMs;
  const me = getMe();
  const them = getCounterparty();

  els.youStageName.textContent = me.name || state.ctx.userName;

  // --- Render Your Hand ---
  els.youHandGroup.classList.remove('state-IDLE', 'state-SPAT', 'state-EXTENDED', 'state-SHAKING');
  els.youHandGroup.classList.add(`state-${me.state}`);
  els.youDroplets.classList.toggle('visible', me.state === 'SPAT' || me.state === 'EXTENDED' || me.state === 'SHAKING');

  els.youStatusChip.className = 'status-chip';
  if (me.state === 'SPAT') {
    els.youStatusChip.classList.add('spat');
    els.youStatusChip.textContent = '💧 Palm prepped';
  } else if (me.state === 'EXTENDED') {
    els.youStatusChip.classList.add('extended');
    const sec = me.expiresAt ? Math.max(0, Math.ceil((me.expiresAt - nowServer) / 1000)) : 0;
    els.youStatusChip.textContent = `🤝 Outstretched (${sec}s)`;
  } else if (me.state === 'SHAKING') {
    els.youStatusChip.classList.add('extended');
    els.youStatusChip.textContent = '🤝 Shaking!';
  } else {
    els.youStatusChip.textContent = 'Dry palm';
  }

  // --- Render Counterparty Hand ---
  els.themHandGroup.classList.remove('state-IDLE', 'state-SPAT', 'state-EXTENDED', 'state-SHAKING');
  if (!them) {
    els.themName.textContent = 'Tap 🔗 Invite to bring counterparty';
    els.themStatusChip.className = 'status-chip';
    els.themStatusChip.textContent = 'Waiting';
    els.themDroplets.classList.remove('visible');
    els.counterpartyBanner.classList.remove('visible');
  } else {
    els.themName.textContent = them.name;
    els.themHandGroup.classList.add(`state-${them.state}`);
    els.themDroplets.classList.toggle(
      'visible',
      them.state === 'SPAT' || them.state === 'EXTENDED' || them.state === 'SHAKING'
    );

    els.themStatusChip.className = 'status-chip';
    if (them.state === 'SPAT') {
      els.themStatusChip.classList.add('spat');
      els.themStatusChip.textContent = '💧 Spat in palm!';
    } else if (them.state === 'EXTENDED') {
      els.themStatusChip.classList.add('extended');
      const sec = them.expiresAt ? Math.max(0, Math.ceil((them.expiresAt - nowServer) / 1000)) : 0;
      els.themStatusChip.textContent = `🤝 Holding out (${sec}s)`;
    } else if (them.state === 'SHAKING') {
      els.themStatusChip.classList.add('extended');
      els.themStatusChip.textContent = '🤝 Shaking!';
    } else {
      els.themStatusChip.textContent = 'Resting';
    }

    if (them.state === 'EXTENDED' && me.state !== 'EXTENDED' && me.state !== 'SHAKING') {
      const sec = them.expiresAt ? Math.max(0, Math.ceil((them.expiresAt - nowServer) / 1000)) : 0;
      els.counterpartyBanner.classList.add('visible');
      els.bannerText.textContent =
        me.state === 'SPAT'
          ? `${them.name}'s hand is out — press "Hold Out Hand" to shake!`
          : `${them.name} spat & held out their hand! Spit & hold out yours!`;
      els.bannerTimer.textContent = `${sec}s`;
    } else {
      els.counterpartyBanner.classList.remove('visible');
    }
  }

  // --- Center Status Pill ---
  els.centerStatusPill.classList.remove('shaking');
  if (me.state === 'SHAKING' || them?.state === 'SHAKING') {
    els.centerStatusPill.classList.add('shaking');
    els.centerStatusPill.textContent = '💧🤝 SPIT-SHAKE! Summarizing deal…';
  } else if (me.state === 'EXTENDED') {
    const sec = me.expiresAt ? Math.max(0, Math.ceil((me.expiresAt - nowServer) / 1000)) : 0;
    els.centerStatusPill.textContent = `Waiting for ${them ? them.name : 'counterparty'}… (${sec}s)`;
  } else if (them?.state === 'EXTENDED') {
    els.centerStatusPill.textContent =
      me.state === 'SPAT' ? `Tap "2. Hold Out Hand" to clasp!` : `Tap "1. Spit in Palm" to meet ${them.name}!`;
  } else if (me.state === 'SPAT') {
    els.centerStatusPill.textContent = 'Palm prepped! Now hold out your hand';
  } else {
    els.centerStatusPill.textContent = 'Spit in your palm to start a shake';
  }

  // --- Step Buttons & Countdown Bar ---
  if (me.state === 'SHAKING') {
    els.spitBtn.disabled = true;
    els.extendBtn.disabled = true;
    els.countdownTrack.classList.remove('active');
    els.retractRow.classList.remove('active');
  } else if (me.state === 'EXTENDED') {
    els.spitBtn.disabled = true;
    els.spitBtn.classList.add('done');
    els.spitSubtext.textContent = 'Palm prepped ✓';

    els.extendBtn.disabled = true;
    els.extendBtn.classList.add('waiting');
    els.extendSubtext.textContent = 'Hand outstretched…';

    const remMs = me.expiresAt ? Math.max(0, me.expiresAt - nowServer) : 0;
    const pct = Math.min(100, (remMs / EXTEND_MAX_MS) * 100);
    els.countdownTrack.classList.add('active');
    els.countdownFill.style.width = `${pct}%`;

    const remSec = Math.ceil(remMs / 1000);
    els.retractRow.classList.add('active');
    els.countdownLabel.textContent = `Hand outstretched — ${remSec}s left before you drop it`;

    if (remSec > 0 && remSec <= 5 && state.lastTickSecond !== remSec) {
      state.lastTickSecond = remSec;
      sound.playTick();
    }
  } else if (me.state === 'SPAT') {
    state.lastTickSecond = null;
    els.spitBtn.disabled = false;
    els.spitBtn.classList.add('done');
    els.spitSubtext.textContent = 'Freshly spat ✓ (spit again?)';

    els.extendBtn.disabled = false;
    els.extendBtn.classList.remove('waiting');
    els.extendSubtext.textContent = them?.state === 'EXTENDED' ? `Shake ${them.name}'s hand now!` : 'Reach into the center';

    els.countdownTrack.classList.remove('active');
    els.retractRow.classList.remove('active');
  } else {
    state.lastTickSecond = null;
    els.spitBtn.disabled = false;
    els.spitBtn.classList.remove('done');
    els.spitSubtext.textContent = 'Prep your hand';

    els.extendBtn.disabled = true;
    els.extendBtn.classList.remove('waiting');
    els.extendSubtext.textContent = 'Spit first to unlock';

    els.countdownTrack.classList.remove('active');
    els.retractRow.classList.remove('active');
  }
}

function renderChat() {
  const msgs = state.room.messages || [];
  els.msgCountLabel.textContent = `${msgs.length} line${msgs.length === 1 ? '' : 's'}`;
  if (msgs.length === 0) {
    els.chatFeed.innerHTML = `<div class="chat-empty">Talk out loud (tap 🎙️ Listen) or type what you're agreeing to — when you both spit &amp; shake, SpitShake summarizes it.</div>`;
    return;
  }
  els.chatFeed.innerHTML = msgs
    .slice(-20)
    .map((m) => {
      const mine = m.senderId === state.ctx.userId;
      const badge =
        m.source === 'voice'
          ? '<span class="source-tag">🎙️</span>'
          : m.source === 'meet-caption' || m.source === 'host-caption'
          ? '<span class="source-tag">CC</span>'
          : '';
      return `<div class="chat-line ${mine ? 'mine' : ''}">${badge}<strong>${esc(m.senderName)}:</strong> ${esc(m.text)}</div>`;
    })
    .join('');
  els.chatFeed.scrollTop = els.chatFeed.scrollHeight;
}

function canonicalize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
  const keys = Object.keys(value).sort();
  return (
    '{' +
    keys
      .filter((k) => value[k] !== undefined)
      .map((k) => JSON.stringify(k) + ':' + canonicalize(value[k]))
      .join(',') +
    '}'
  );
}

async function verifyDealInBrowser(deal) {
  const payload = {
    id: deal.id,
    roomId: deal.roomId,
    shookAt: deal.shookAt,
    participants: deal.participants.map((p) => ({
      id: p.id,
      name: p.name,
      spatAt: p.spatAt,
      extendedAt: p.extendedAt
    })),
    summary: {
      headline: deal.summary.headline,
      plainSummary: deal.summary.plainSummary,
      commitments: deal.summary.commitments,
      keyTerms: deal.summary.keyTerms,
      goodFaithNote: deal.summary.goodFaithNote
    },
    transcript: deal.transcript.map((m) => ({
      senderId: m.senderId,
      senderName: m.senderName,
      text: m.text,
      timestamp: m.timestamp
    }))
  };
  const encoded = new TextEncoder().encode(canonicalize(payload));
  const hashBuf = await crypto.subtle.digest('SHA-256', encoded);
  const hex = [...new Uint8Array(hashBuf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { valid: hex === deal.sha256, computed: hex };
}

function buildMarkdownReceipt(deal) {
  const parties = deal.participants.map((p) => p.name).join(' × ');
  const lines = [
    `# 💧🤝 SpitShake Deal Card: ${deal.summary.headline}`,
    ``,
    `- **Deal ID:** \`${deal.id}\``,
    `- **Between:** ${parties}`,
    `- **Room:** \`${deal.roomId}\``,
    `- **Sealed At:** ${deal.shookAt}`,
    `- **Summary Engine:** ${deal.summary.engine || 'spitshake-local-nlp'}`,
    `- **SHA-256 Proof:** \`${deal.sha256}\``,
    ``,
    `## Plain-English Summary`,
    deal.summary.plainSummary,
    ``,
    `## What Each Person Shook On`,
    ...deal.summary.commitments.map((c) => `- **${c.party}:** ${c.promise}`),
    ``,
    `## Key Details`,
    ...deal.summary.keyTerms.map((t) => `- **${t.label}:** ${t.value}`),
    ``,
    `## Conversation Leading Up to the Shake`,
    ...(deal.transcript.length
      ? deal.transcript.map((m) => `- **[${new Date(m.timestamp).toISOString().slice(11, 19)}Z] ${m.senderName}:** ${m.text}`)
      : ['_No text messages prior to handshake._']),
    ``,
    `> ${deal.summary.goodFaithNote}`
  ];
  return lines.join('\n');
}

function downloadBlob(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openDealCardModal(deal) {
  els.drawerBadge.textContent = '💧🤝 Spit-Shake Deal Card';
  const parties = deal.participants.map((p) => esc(p.name)).join(' × ');
  const timeStr = new Date(deal.shookAt).toLocaleString();

  els.drawerBody.innerHTML = `
    <h2 class="deal-headline">${esc(deal.summary.headline)}</h2>
    <div class="deal-meta">
      <strong>${parties}</strong> · ${esc(timeStr)} · <code>${esc(deal.id)}</code>
    </div>
    <div class="deal-summary-box">
      ${esc(deal.summary.plainSummary)}
    </div>

    <div class="section-label">What Each Person Shook On</div>
    <div class="commitments-list">
      ${deal.summary.commitments
        .map(
          (c) => `<div class="mini-box">
            <strong>${esc(c.party)}</strong>
            <div>${esc(c.promise)}</div>
          </div>`
        )
        .join('')}
    </div>

    <div class="section-label">Key Details</div>
    <div class="terms-grid">
      ${deal.summary.keyTerms
        .map(
          (t) => `<div class="mini-box">
            <strong>${esc(t.label)}</strong>
            <div>${esc(t.value)}</div>
          </div>`
        )
        .join('')}
    </div>

    <div class="hash-card">
      <div><strong>SHA-256:</strong> ${esc(deal.sha256)}</div>
      <div id="verifyResultLine" style="margin-top:5px;color:var(--teal);font-weight:700;"></div>
    </div>

    <div class="export-row">
      <a class="export-btn primary" href="/api/ledger/${encodeURIComponent(deal.id)}/receipt.html?download=1" download="${esc(deal.id)}-receipt.html">
        ⬇ Receipt (.html)
      </a>
      <button id="dlMdBtn" class="export-btn" type="button">⬇ Markdown (.md)</button>
      <button id="dlJsonBtn" class="export-btn" type="button">⬇ JSON (.json)</button>
      <button id="verifyHashBtn" class="export-btn" type="button">✓ Verify SHA-256</button>
    </div>
    <div style="margin-top:10px;text-align:right;">
      <button id="backToLedgerBtn" class="link-btn" type="button">View all saved shakes (${state.deals.length}) →</button>
    </div>
  `;

  document.getElementById('dlMdBtn').addEventListener('click', () => {
    downloadBlob(`${deal.id}.md`, buildMarkdownReceipt(deal), 'text/markdown;charset=utf-8');
  });
  document.getElementById('dlJsonBtn').addEventListener('click', () => {
    downloadBlob(`${deal.id}.json`, JSON.stringify(deal, null, 2), 'application/json;charset=utf-8');
  });
  document.getElementById('verifyHashBtn').addEventListener('click', async () => {
    const out = document.getElementById('verifyResultLine');
    const localCheck = await verifyDealInBrowser(deal);
    out.textContent = localCheck.valid
      ? '✓ Verified! Web Crypto SHA-256 matches canonical transcript & summary.'
      : '⚠ Hash mismatch detected!';
    out.style.color = localCheck.valid ? 'var(--teal)' : '#b91c1c';
  });
  document.getElementById('backToLedgerBtn').addEventListener('click', openLedgerListModal);

  els.drawerBackdrop.classList.add('open');
}

async function openLedgerListModal() {
  await refreshLedger();
  els.drawerBadge.textContent = `📜 Local Deal Ledger (${state.deals.length})`;
  if (state.deals.length === 0) {
    els.drawerBody.innerHTML = `<p style="color:var(--muted);font-size:13px;">No spit-shakes recorded in room <code>${esc(
      state.ctx.roomId
    )}</code> yet. Discuss terms, spit in your palm, and hold out your hand!</p>`;
  } else {
    els.drawerBody.innerHTML = state.deals
      .map(
        (d, idx) => `
      <div class="ledger-item" data-idx="${idx}">
        <div style="font-weight:800;font-size:14px;">${esc(d.summary.headline)}</div>
        <div style="font-size:11.5px;color:var(--muted);margin:3px 0;">
          ${d.participants.map((p) => esc(p.name)).join(' × ')} · ${esc(new Date(d.shookAt).toLocaleTimeString())}
        </div>
        <div style="font-size:12px;">${esc(d.summary.plainSummary.slice(0, 120))}${
          d.summary.plainSummary.length > 120 ? '…' : ''
        }</div>
      </div>`
      )
      .join('');
    els.drawerBody.querySelectorAll('.ledger-item').forEach((node) => {
      node.addEventListener('click', () => {
        const deal = state.deals[Number(node.dataset.idx)];
        if (deal) openDealCardModal(deal);
      });
    });
  }
  els.drawerBackdrop.classList.add('open');
}

function sendWs(payload) {
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify(payload));
  }
}

function connectWebSocket() {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
  state.ws = ws;

  ws.addEventListener('open', () => {
    sendWs({
      type: 'room:join',
      roomId: state.ctx.roomId,
      userId: state.ctx.userId,
      userName: state.ctx.userName,
      role: state.ctx.role
    });
  });

  ws.addEventListener('message', async (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }

    if (msg.type === 'room:state') {
      if (msg.room.serverNow) {
        state.serverClockOffsetMs = msg.room.serverNow - Date.now();
      }
      state.room = msg.room;
      renderStage();
      renderChat();
    } else if (msg.type === 'ritual:event') {
      if (msg.actorId !== state.ctx.userId) {
        if (msg.action === 'extend') {
          sound.playCounterpartyWaiting();
          state.ctx.notifyHostRitualAlert({
            action: 'extend',
            actorName: msg.actorName,
            expiresAt: msg.expiresAt
          });
        } else if (msg.action === 'spit') {
          state.ctx.notifyHostRitualAlert({
            action: 'spit',
            actorName: msg.actorName
          });
        } else if (msg.action === 'retract') {
          state.ctx.notifyHostRitualAlert({ action: 'clear' });
        }
      }
    } else if (msg.type === 'ritual:expired') {
      state.ctx.notifyHostRitualAlert({ action: 'clear' });
    } else if (msg.type === 'ritual:shaking') {
      sound.playHandshakeSeal();
      triggerClaspBurstAnimation();
      state.ctx.notifyHostRitualAlert({ action: 'clear' });
    } else if (msg.type === 'handshake:complete' && msg.deal) {
      saveDealLocally(msg.deal);
      await refreshLedger();
      state.ctx.notifyHostDealSealed(msg.deal);
      openDealCardModal(msg.deal);
    }
  });

  ws.addEventListener('close', () => {
    setTimeout(connectWebSocket, 1500);
  });
}

function performSpit() {
  sound.playSpit();
  triggerSpitFlightAnimation();
  sendWs({
    type: 'ritual:spit',
    userName: state.ctx.userName
  });
}

function performExtend() {
  sound.playExtend();
  sendWs({
    type: 'ritual:extend',
    userName: state.ctx.userName
  });
}

async function copyInviteLink() {
  const url = state.ctx.buildInviteUrl();
  try {
    await navigator.clipboard.writeText(url);
    showToast('🔗 Invite link copied! Paste in Zoom, Meet, or Slack.');
  } catch {
    window.prompt('Copy this invite link for your counterparty:', url);
  }
}

function setupVoiceCapture() {
  const voice = new VoiceCapture({
    onFinalTranscript: (transcript) => {
      sendWs({
        type: 'chat:send',
        senderName: state.ctx.userName,
        text: transcript,
        source: 'voice'
      });
    },
    onInterimTranscript: (interim) => {
      if (interim) {
        els.voiceInterimBar.textContent = `🎙️ "${interim}"`;
        els.voiceInterimBar.classList.add('active');
      } else {
        els.voiceInterimBar.textContent = '';
        els.voiceInterimBar.classList.remove('active');
      }
    },
    onStatusChange: ({ listening, error }) => {
      els.voiceBtn.classList.toggle('listening', listening);
      els.voiceBtn.textContent = listening ? '🔴 Listening' : '🎙️ Listen';
      els.voiceStatusNote.textContent = error || (listening ? 'Mic active' : '');
      if (error) showToast(error, 3400);
    }
  });

  if (!voice.supported) {
    els.voiceBtn.title = 'Live voice capture requires Chrome, Edge, or Safari';
    els.voiceBtn.style.opacity = '0.55';
  }

  els.voiceBtn.addEventListener('click', () => {
    voice.toggle();
  });

  state.voice = voice;
}

async function boot() {
  const ctx = await initHostBridge({
    onHostUtterance: ({ senderId, senderName, text, source }) => {
      const cleaned = String(text || '').trim();
      if (!cleaned) return;
      sendWs({
        type: 'chat:send',
        senderId: senderId || null,
        senderName: senderName || state.ctx?.userName || 'Speaker',
        text: cleaned,
        source: source || 'host-caption'
      });
    }
  });
  state.ctx = ctx;

  const platformNames = {
    'meet-extension': 'Google Meet',
    'zoom-app': 'Zoom App',
    'google-meet': 'Meet Add-on',
    'discord-activity': 'Discord',
    'web-iframe': 'Live Room'
  };
  els.platformBadge.textContent = platformNames[ctx.platform] || 'Plugin';
  els.roomLabel.textContent = ctx.roomId;
  els.nameInput.value = ctx.userName;

  // Quick 1-second join prompt if opened via a shared invite link without a saved name
  if (ctx.needsNamePrompt) {
    els.joinRoomLabel.textContent = ctx.roomId;
    els.joinOverlay.classList.add('open');
    setTimeout(() => els.joinNameInput.focus(), 60);
    els.joinForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = els.joinNameInput.value.trim();
      if (!val) return;
      state.ctx.userName = val;
      els.nameInput.value = val;
      localStorage.setItem('spitshake.userName', val);
      els.joinOverlay.classList.remove('open');
      sendWs({ type: 'user:rename', userName: val, role: state.ctx.role });
      showToast(`👋 Joined as ${val}`);
    });
  }

  // Wire controls
  els.inviteBtn.addEventListener('click', copyInviteLink);
  els.spitBtn.addEventListener('click', performSpit);
  els.extendBtn.addEventListener('click', performExtend);

  els.youHandGroup.addEventListener('click', () => {
    const me = getMe();
    if (me.state === 'IDLE') performSpit();
    else if (me.state === 'SPAT') performExtend();
  });

  els.retractBtn.addEventListener('click', () => {
    sendWs({ type: 'ritual:retract' });
  });

  els.nameInput.addEventListener('change', () => {
    const val = els.nameInput.value.trim();
    if (!val) return;
    state.ctx.userName = val;
    if (!state.ctx.hasExplicitName) {
      localStorage.setItem('spitshake.userName', val);
    }
    sendWs({ type: 'user:rename', userName: val, role: state.ctx.role });
  });

  els.muteBtn.addEventListener('click', () => {
    sound.setMuted(!sound.muted);
    els.muteBtn.textContent = sound.muted ? '🔇' : '🔊';
  });

  els.ledgerBtn.addEventListener('click', openLedgerListModal);
  els.closeDrawerBtn.addEventListener('click', () => {
    els.drawerBackdrop.classList.remove('open');
  });
  els.drawerBackdrop.addEventListener('click', (e) => {
    if (e.target === els.drawerBackdrop) els.drawerBackdrop.classList.remove('open');
  });

  els.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = els.chatInput.value.trim();
    if (!text) return;
    sendWs({
      type: 'chat:send',
      senderName: state.ctx.userName,
      text,
      source: 'plugin-chat'
    });
    els.chatInput.value = '';
  });

  setupVoiceCapture();
  await refreshLedger();
  connectWebSocket();

  setInterval(renderStage, 200);
}

boot();
