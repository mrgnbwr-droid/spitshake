/**
 * Resilient Google Meet URL + Live Closed-Caption scraper & utterance stabilizer.
 * Works both inside Chrome content scripts (attaches to window.SpitShakeMeet)
 * and as a CommonJS/ESM-testable module in Node.
 */
(function initSpitShakeCaptionModule(globalScope) {
  const MEET_CODE_REGEX = /^\/([a-z]{3}-[a-z]{4}-[a-z]{3})(?:\/|$)/i;

  function extractMeetingCode(pathname) {
    const match = String(pathname || '').match(MEET_CODE_REGEX);
    return match ? match[1].toLowerCase() : null;
  }

  function normalizeText(str) {
    return String(str || '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Google Meet updates caption DOM nodes word-by-word as people speak.
   * CaptionStabilizer buffers incremental updates per speaker and flushes
   * clean, complete sentences after a brief silence window (default 1600ms)
   * while suppressing duplicate re-renders.
   */
  class CaptionStabilizer {
    constructor({ onEmit, settleMs = 1600, dedupMs = 20_000 } = {}) {
      this.onEmit = onEmit || (() => {});
      this.settleMs = settleMs;
      this.dedupMs = dedupMs;
      this.pending = new Map();       // speakerKey -> { speaker, text, timer }
      this.recentEmitted = new Map(); // fingerprint -> timestampMs
    }

    ingest(speakerName, rawText, nowMs = Date.now()) {
      const speaker = normalizeText(speakerName) || 'Speaker';
      const text = normalizeText(rawText);
      if (text.length < 3) return;

      const key = speaker.toLowerCase();
      const prev = this.pending.get(key);

      // If Google Meet appends more words to the same caption block, replace the pending text & reset settle timer
      if (prev) {
        clearTimeout(prev.timer);
      }

      // If text grew very long (>220 chars), flush immediately so long monologues still stream smoothly
      if (text.length >= 220) {
        this.pending.delete(key);
        this._emitIfFresh(speaker, text, nowMs);
        return;
      }

      const entry = {
        speaker,
        text,
        timer: setTimeout(() => {
          this.pending.delete(key);
          this._emitIfFresh(speaker, text, Date.now());
        }, this.settleMs)
      };
      this.pending.set(key, entry);
    }

    flushAll(nowMs = Date.now()) {
      for (const [key, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        this.pending.delete(key);
        this._emitIfFresh(entry.speaker, entry.text, nowMs);
      }
    }

    _emitIfFresh(speaker, text, nowMs) {
      // Prune old dedup entries
      for (const [fp, ts] of this.recentEmitted.entries()) {
        if (nowMs - ts > this.dedupMs) this.recentEmitted.delete(fp);
      }

      const fp = `${speaker.toLowerCase()}::${text.toLowerCase()}`;
      if (this.recentEmitted.has(fp)) return;

      // Also skip if text is a strict prefix/substring of something we just emitted for this speaker
      for (const existingFp of this.recentEmitted.keys()) {
        if (existingFp.startsWith(`${speaker.toLowerCase()}::`)) {
          const prevText = existingFp.slice(speaker.length + 2);
          if (prevText.endsWith(text.toLowerCase())) return;
        }
      }

      this.recentEmitted.set(fp, nowMs);
      this.onEmit({
        senderName: speaker,
        text,
        source: 'meet-caption'
      });
    }

    destroy() {
      for (const entry of this.pending.values()) clearTimeout(entry.timer);
      this.pending.clear();
      this.recentEmitted.clear();
    }
  }

  /**
   * Attempt to detect Google Meet's active caption container using resilient semantic selectors
   * (resilient across Meet's rotating obfuscated CSS class hashes).
   */
  function findMeetCaptionRegion(doc = document) {
    const selectors = [
      'div[role="region"][aria-label*="Caption" i]',
      'div[aria-label*="Caption" i][aria-live]',
      'div[role="region"][aria-live="polite"]',
      '.a4cQT' // Legacy Meet caption container fallback
    ];
    for (const sel of selectors) {
      const el = doc.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  /**
   * Extract latest speaker + text pairs from a Google Meet caption region DOM node.
   */
  function scrapeCaptionEntries(regionEl, selfDisplayName = 'You') {
    if (!regionEl) return [];
    const results = [];

    // Meet typically renders one block per speaker turn with speaker label + text span(s)
    const blocks = regionEl.querySelectorAll(':scope > div, div[data-self-name], .nMcdL, .TBMuR');
    const candidates = blocks.length > 0 ? [...blocks] : [regionEl];

    for (const block of candidates) {
      // Prefer structured child pairs: first short label = speaker, remaining text = utterance
      const speakerEl = block.querySelector('.NWpY1d, .zs7s8d, .KcIKyf, [data-sender-name]');
      const textEls = block.querySelectorAll('.ygicle, .VbkSUe, .iTTPOb, .bh44bd');

      if (speakerEl && textEls.length > 0) {
        let speaker = normalizeText(speakerEl.textContent);
        if (/^you$/i.test(speaker) && selfDisplayName) speaker = selfDisplayName;
        const text = normalizeText([...textEls].map((n) => n.textContent).join(' '));
        if (speaker && text) {
          results.push({ speaker, text });
          continue;
        }
      }

      // Generic structural fallback (resilient if Meet renames classes):
      // Split visible non-empty lines inside a single speaker block
      const rawLines = (block.innerText || '')
        .split('\n')
        .map((l) => normalizeText(l))
        .filter(Boolean);

      if (rawLines.length >= 2 && rawLines[0].length <= 42) {
        let speaker = rawLines[0];
        if (/^you$/i.test(speaker) && selfDisplayName) speaker = selfDisplayName;
        const text = normalizeText(rawLines.slice(1).join(' '));
        if (text.length >= 3) {
          results.push({ speaker, text });
        }
      }
    }

    return results;
  }

  /**
   * Best-effort detection of the current user's display name inside Google Meet.
   */
  function detectMeetSelfName(doc = document) {
    const selfNodes = [
      doc.querySelector('[data-self-name]'),
      doc.querySelector('[aria-label*="Yourself" i]')
    ].filter(Boolean);

    for (const node of selfNodes) {
      const attr = node.getAttribute('data-self-name');
      if (attr && !/^you$/i.test(attr.trim())) return attr.trim();
    }

    // Look for Meet's bottom-corner tile name ending in "(You)"
    const spans = doc.querySelectorAll('[data-participant-id] span, [data-requested-participant-id] span');
    for (const span of spans) {
      const txt = normalizeText(span.textContent);
      const m = txt.match(/^(.+?)\s*\(You\)$/i);
      if (m && m[1].length >= 2) return m[1].trim();
    }
    return '';
  }

  const api = {
    extractMeetingCode,
    CaptionStabilizer,
    findMeetCaptionRegion,
    scrapeCaptionEntries,
    detectMeetSelfName
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (globalScope) {
    globalScope.SpitShakeMeet = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
