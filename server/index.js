import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { RoomManager } from './ritualStateMachine.js';
import { createDealCard } from './summarizer.js';
import { DealLedger, renderReceiptHtml } from './ledger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const MANIFESTS_DIR = path.resolve(__dirname, '..', 'manifests');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

export function createSpitShakeServer({ ledgerPath } = {}) {
  const rooms = new RoomManager();
  const ledger = new DealLedger(ledgerPath);

  // Track WebSocket clients per room: roomId -> Set<ws>
  const clientsByRoom = new Map();

  function broadcastToRoom(roomId, payload) {
    const set = clientsByRoom.get(roomId);
    if (!set) return;
    const serialized = JSON.stringify(payload);
    for (const client of set) {
      if (client.readyState === 1) {
        client.send(serialized);
      }
    }
  }

  function broadcastRoomState(roomId) {
    broadcastToRoom(roomId, {
      type: 'room:state',
      room: rooms.serializeRoom(roomId)
    });
  }

  async function readJsonBody(req) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    return raw ? JSON.parse(raw) : {};
  }

  function sendJson(res, status, data, extraHeaders = {}) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      ...extraHeaders
    });
    res.end(JSON.stringify(data, null, 2));
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
        });
        res.end();
        return;
      }

      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = decodeURIComponent(url.pathname);

      // --- API Routes ---
      if (pathname === '/api/health' && req.method === 'GET') {
        sendJson(res, 200, { status: 'ok', service: 'spitshake', version: '1.0.0' });
        return;
      }

      const roomMatch = pathname.match(/^\/api\/rooms\/([^/]+)(?:\/(messages|clear))?$/);
      if (roomMatch) {
        const roomId = roomMatch[1];
        const sub = roomMatch[2];

        if (!sub && req.method === 'GET') {
          sendJson(res, 200, rooms.serializeRoom(roomId));
          return;
        }
        if (sub === 'messages' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const msg = rooms.addMessage(roomId, {
            senderId: body.senderId || 'external',
            senderName: body.senderName || 'Speaker',
            text: body.text,
            source: body.source || 'chat',
            timestamp: body.timestamp
          });
          if (!msg) {
            sendJson(res, 400, { error: 'Message text is required' });
            return;
          }
          broadcastToRoom(roomId, { type: 'chat:message', message: msg });
          broadcastRoomState(roomId);
          sendJson(res, 201, { message: msg });
          return;
        }
        if (sub === 'clear' && req.method === 'POST') {
          rooms.clearMessages(roomId);
          broadcastRoomState(roomId);
          sendJson(res, 200, { ok: true });
          return;
        }
      }

      if (pathname === '/api/ledger' && req.method === 'GET') {
        const roomId = url.searchParams.get('roomId');
        const deals = await ledger.list(roomId || null);
        sendJson(res, 200, { deals });
        return;
      }

      const dealReceiptMatch = pathname.match(/^\/api\/ledger\/([^/]+)\/receipt\.html$/);
      if (dealReceiptMatch && req.method === 'GET') {
        const deal = await ledger.getById(dealReceiptMatch[1]);
        if (!deal) {
          sendJson(res, 404, { error: 'Deal not found' });
          return;
        }
        const html = renderReceiptHtml(deal);
        const dl = url.searchParams.get('download') === '1';
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          ...(dl ? { 'Content-Disposition': `attachment; filename="${deal.id}-receipt.html"` } : {})
        });
        res.end(html);
        return;
      }

      const dealVerifyMatch = pathname.match(/^\/api\/ledger\/([^/]+)\/verify$/);
      if (dealVerifyMatch && req.method === 'GET') {
        const verification = await ledger.verify(dealVerifyMatch[1]);
        sendJson(res, verification.found ? 200 : 404, verification);
        return;
      }

      const dealSingleMatch = pathname.match(/^\/api\/ledger\/([^/]+)$/);
      if (dealSingleMatch && req.method === 'GET') {
        const deal = await ledger.getById(dealSingleMatch[1]);
        if (!deal) {
          sendJson(res, 404, { error: 'Deal not found' });
          return;
        }
        const dl = url.searchParams.get('download') === '1';
        sendJson(
          res,
          200,
          deal,
          dl ? { 'Content-Disposition': `attachment; filename="${deal.id}.json"` } : {}
        );
        return;
      }

      // --- Platform Manifests ---
      if (pathname.startsWith('/manifests/')) {
        const rel = pathname.slice('/manifests/'.length);
        const safePath = path.resolve(MANIFESTS_DIR, rel);
        if (!safePath.startsWith(MANIFESTS_DIR)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const content = await fs.readFile(safePath);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(content);
        return;
      }

      // --- Static Files ---
      let targetRel = pathname === '/' ? 'index.html' : pathname === '/plugin' ? 'plugin.html' : pathname.slice(1);
      const filePath = path.resolve(PUBLIC_DIR, targetRel);
      if (!filePath.startsWith(PUBLIC_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      const stat = await fs.stat(filePath).catch(() => null);
      if (!stat || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      const buf = await fs.readFile(filePath);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        // Allow embedding inside Zoom / Google Meet / Discord / Demo iframes
        'Access-Control-Allow-Origin': '*'
      });
      res.end(buf);
    } catch (err) {
      console.error('[SpitShake HTTP Error]', err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal server error' });
      }
    }
  });

  // --- WebSocket Server ---
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    let joinedRoomId = null;
    let joinedUserId = null;

    ws.on('message', async (rawData) => {
      let msg;
      try {
        msg = JSON.parse(rawData.toString());
      } catch {
        return;
      }

      const { type } = msg;

      if (type === 'room:join') {
        const roomId = String(msg.roomId || 'lobby').trim();
        const userId = String(msg.userId || `u_${Math.random().toString(36).slice(2, 8)}`);
        const userName = String(msg.userName || 'Participant').trim();
        const role = String(msg.role || 'Participant').trim();

        if (joinedRoomId && clientsByRoom.has(joinedRoomId)) {
          clientsByRoom.get(joinedRoomId).delete(ws);
        }

        joinedRoomId = roomId;
        joinedUserId = userId;
        if (!clientsByRoom.has(roomId)) clientsByRoom.set(roomId, new Set());
        clientsByRoom.get(roomId).add(ws);

        rooms.upsertParticipant(roomId, { id: userId, name: userName, role });
        broadcastRoomState(roomId);
        return;
      }

      if (!joinedRoomId) return;

      if (type === 'user:rename') {
        rooms.upsertParticipant(joinedRoomId, {
          id: joinedUserId,
          name: String(msg.userName || '').trim(),
          role: msg.role
        });
        broadcastRoomState(joinedRoomId);
        return;
      }

      if (type === 'chat:send') {
        const isCaption = msg.source === 'meet-caption' || msg.source === 'host-caption';
        const saved = rooms.addMessage(joinedRoomId, {
          senderId: isCaption ? (msg.senderId || null) : joinedUserId,
          senderName: msg.senderName || 'Participant',
          text: msg.text,
          source: msg.source || 'chat'
        });
        if (saved) {
          broadcastToRoom(joinedRoomId, { type: 'chat:message', message: saved });
          broadcastRoomState(joinedRoomId);
        }
        return;
      }

      if (type === 'ritual:spit') {
        const result = rooms.spit(joinedRoomId, {
          userId: joinedUserId,
          userName: msg.userName
        });
        if (result.ok) {
          broadcastToRoom(joinedRoomId, {
            type: 'ritual:event',
            action: 'spit',
            actorId: joinedUserId,
            actorName: result.participant.name
          });
          broadcastRoomState(joinedRoomId);
        }
        return;
      }

      if (type === 'ritual:extend') {
        const activeRoomId = joinedRoomId;
        const result = rooms.extendHand(activeRoomId, {
          userId: joinedUserId,
          userName: msg.userName
        });

        if (!result.ok) {
          ws.send(JSON.stringify({ type: 'ritual:error', reason: result.reason }));
          return;
        }

        if (!result.matched) {
          broadcastToRoom(activeRoomId, {
            type: 'ritual:event',
            action: 'extend',
            actorId: joinedUserId,
            actorName: result.participant.name,
            expiresAt: result.participant.expiresAt
          });
          broadcastRoomState(activeRoomId);
          return;
        }

        // MUTUAL SPIT-SHAKE MATCHED!
        broadcastToRoom(activeRoomId, {
          type: 'ritual:shaking',
          shookAt: result.shookAt,
          participants: result.matchedPair
        });
        broadcastRoomState(activeRoomId);

        const dealCard = await createDealCard({
          roomId: activeRoomId,
          participants: result.matchedPair,
          messages: result.frozenMessages,
          shookAt: result.shookAt
        });
        await ledger.save(dealCard);

        setTimeout(() => {
          rooms.completeShakeReset(
            activeRoomId,
            result.matchedPair.map((p) => p.id),
            dealCard
          );
          broadcastToRoom(activeRoomId, {
            type: 'handshake:complete',
            deal: dealCard
          });
          broadcastRoomState(activeRoomId);
        }, 1500);
        return;
      }

      if (type === 'ritual:retract') {
        rooms.retractHand(joinedRoomId, joinedUserId);
        broadcastToRoom(joinedRoomId, {
          type: 'ritual:event',
          action: 'retract',
          actorId: joinedUserId
        });
        broadcastRoomState(joinedRoomId);
      }
    });

    ws.on('close', () => {
      if (joinedRoomId && clientsByRoom.has(joinedRoomId)) {
        const roomClients = clientsByRoom.get(joinedRoomId);
        roomClients.delete(ws);
        // Check if user has another socket open in same room; if not, remove participant
        if (joinedUserId) {
          rooms.removeParticipant(joinedRoomId, joinedUserId);
          broadcastRoomState(joinedRoomId);
        }
      }
    });
  });

  // Periodic expiry sweep so outstretched hands retract smoothly when countdown hits 0
  const sweepInterval = setInterval(() => {
    const now = Date.now();
    for (const roomId of rooms.rooms.keys()) {
      if (rooms.sweepExpired(roomId, now)) {
        broadcastToRoom(roomId, {
          type: 'ritual:expired',
          roomId
        });
        broadcastRoomState(roomId);
      }
    }
  }, 1000);
  sweepInterval.unref?.();

  return { server, wss, rooms, ledger, sweepInterval };
}

// Start server if invoked directly
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const PORT = Number(process.env.PORT || 3847);
  const HOST = process.env.HOST || '0.0.0.0';
  const { server } = createSpitShakeServer({ ledgerPath: process.env.LEDGER_PATH || undefined });
  server.listen(PORT, HOST, () => {
    console.log(`\n💧🤝 SpitShake Meeting Plugin & Live Two-Party Studio running at:`);
    console.log(`   -> Studio & Two-Party Demo: http://localhost:${PORT}`);
    console.log(`   -> Embeddable Plugin Widget: http://localhost:${PORT}/plugin?room=demo-call&name=Maya\n`);
  });
}
