import crypto from 'node:crypto';

export const SPIT_TTL_MS = 30_000;      // Palm stays prepped for 30s if not yet extended
export const EXTEND_TTL_MS = 18_000;    // Outstretched hand waits 18s for counterparty
export const MAX_BUFFER_MESSAGES = 60;  // Rolling window of recent conversation

export class RoomManager {
  constructor({ spitTtlMs = SPIT_TTL_MS, extendTtlMs = EXTEND_TTL_MS } = {}) {
    this.spitTtlMs = spitTtlMs;
    this.extendTtlMs = extendTtlMs;
    this.rooms = new Map();
  }

  getOrCreateRoom(roomId) {
    if (!this.rooms.has(roomId)) {
      this.rooms.set(roomId, {
        roomId,
        participants: new Map(), // userId -> { id, name, role, state: 'IDLE'|'SPAT'|'EXTENDED'|'SHAKING', spatAt, extendedAt, expiresAt }
        messages: [],            // rolling conversation buffer
        lastShake: null
      });
    }
    return this.rooms.get(roomId);
  }

  upsertParticipant(roomId, { id, name, role = 'Participant' }) {
    const room = this.getOrCreateRoom(roomId);
    const existing = room.participants.get(id);
    if (existing) {
      existing.name = name || existing.name;
      existing.role = role || existing.role;
      return existing;
    }
    const created = {
      id,
      name: name || `Guest-${id.slice(0, 4)}`,
      role,
      state: 'IDLE',
      spatAt: null,
      extendedAt: null,
      expiresAt: null
    };
    room.participants.set(id, created);
    return created;
  }

  removeParticipant(roomId, userId) {
    const room = this.rooms.get(roomId);
    if (!room) return;
    room.participants.delete(userId);
  }

  addMessage(roomId, { senderId, senderName, text, source = 'chat', timestamp = null }) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return null;
    const room = this.getOrCreateRoom(roomId);
    this.upsertParticipant(roomId, { id: senderId, name: senderName });
    const message = {
      id: `msg_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
      senderId,
      senderName,
      text: trimmed,
      source,
      timestamp: timestamp || new Date().toISOString()
    };
    room.messages.push(message);
    if (room.messages.length > MAX_BUFFER_MESSAGES) {
      room.messages.splice(0, room.messages.length - MAX_BUFFER_MESSAGES);
    }
    return message;
  }

  clearMessages(roomId) {
    const room = this.getOrCreateRoom(roomId);
    room.messages = [];
  }

  /**
   * Prune expired SPAT or EXTENDED states based on `nowMs`.
   * Returns true if any state changed.
   */
  sweepExpired(roomId, nowMs = Date.now()) {
    const room = this.rooms.get(roomId);
    if (!room) return false;
    let changed = false;
    for (const p of room.participants.values()) {
      if ((p.state === 'SPAT' || p.state === 'EXTENDED') && p.expiresAt && nowMs >= p.expiresAt) {
        p.state = 'IDLE';
        p.spatAt = null;
        p.extendedAt = null;
        p.expiresAt = null;
        changed = true;
      }
    }
    return changed;
  }

  /**
   * Step 1: Participant spits in their digital palm.
   */
  spit(roomId, { userId, userName }, nowMs = Date.now()) {
    this.sweepExpired(roomId, nowMs);
    const p = this.upsertParticipant(roomId, { id: userId, name: userName });
    if (p.state === 'SHAKING') {
      return { ok: false, reason: 'Already mid-handshake' };
    }
    p.state = 'SPAT';
    p.spatAt = new Date(nowMs).toISOString();
    p.extendedAt = null;
    p.expiresAt = nowMs + this.spitTtlMs;
    return { ok: true, participant: { ...p } };
  }

  /**
   * Step 2: Participant holds out their prepped palm.
   * Requires having spat first! If another participant in the room is ALSO currently EXTENDED,
   * triggers an immediate mutual handshake lock!
   */
  extendHand(roomId, { userId, userName }, nowMs = Date.now()) {
    this.sweepExpired(roomId, nowMs);
    const room = this.getOrCreateRoom(roomId);
    const p = this.upsertParticipant(roomId, { id: userId, name: userName });

    if (p.state !== 'SPAT' && p.state !== 'EXTENDED') {
      return {
        ok: false,
        reason: 'Spit in your palm first before holding your hand out!'
      };
    }

    p.state = 'EXTENDED';
    p.extendedAt = new Date(nowMs).toISOString();
    p.expiresAt = nowMs + this.extendTtlMs;

    // Check if a counterparty is ALSO holding out a prepped hand right now
    const otherExtended = [...room.participants.values()].find(
      (other) => other.id !== p.id && other.state === 'EXTENDED' && (!other.expiresAt || other.expiresAt > nowMs)
    );

    if (otherExtended) {
      const shookAt = new Date(nowMs).toISOString();
      otherExtended.state = 'SHAKING';
      p.state = 'SHAKING';
      otherExtended.expiresAt = null;
      p.expiresAt = null;

      const matchedPair = [{ ...otherExtended }, { ...p }];
      const frozenMessages = room.messages.map((m) => ({ ...m }));

      return {
        ok: true,
        matched: true,
        shookAt,
        matchedPair,
        frozenMessages
      };
    }

    return {
      ok: true,
      matched: false,
      participant: { ...p }
    };
  }

  /**
   * Complete/reset the shaking animation back to IDLE for the matched participants.
   */
  completeShakeReset(roomId, participantIds, dealCard) {
    const room = this.rooms.get(roomId);
    if (!room) return;
    for (const id of participantIds) {
      const p = room.participants.get(id);
      if (p) {
        p.state = 'IDLE';
        p.spatAt = null;
        p.extendedAt = null;
        p.expiresAt = null;
      }
    }
    if (dealCard) {
      room.lastShake = {
        id: dealCard.id,
        headline: dealCard.summary.headline,
        shookAt: dealCard.shookAt,
        sha256: dealCard.sha256
      };
    }
  }

  retractHand(roomId, userId) {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false };
    const p = room.participants.get(userId);
    if (!p) return { ok: false };
    p.state = 'IDLE';
    p.spatAt = null;
    p.extendedAt = null;
    p.expiresAt = null;
    return { ok: true };
  }

  serializeRoom(roomId, nowMs = Date.now()) {
    this.sweepExpired(roomId, nowMs);
    const room = this.getOrCreateRoom(roomId);
    return {
      roomId: room.roomId,
      serverNow: nowMs,
      participants: [...room.participants.values()].map((p) => ({
        ...p,
        remainingMs: p.expiresAt ? Math.max(0, p.expiresAt - nowMs) : 0
      })),
      messages: room.messages.slice(-30),
      lastShake: room.lastShake
    };
  }
}
