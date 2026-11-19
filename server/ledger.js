import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyDealCard } from './summarizer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_LEDGER_PATH = path.resolve(__dirname, '..', 'data', 'ledger.json');

export class DealLedger {
  constructor(filePath = DEFAULT_LEDGER_PATH) {
    this.filePath = filePath;
    this._writeChain = Promise.resolve();
  }

  async _ensureLoaded() {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed.deals) ? parsed.deals : [];
    } catch {
      return [];
    }
  }

  async list(roomId = null) {
    const deals = await this._ensureLoaded();
    const filtered = roomId ? deals.filter((d) => d.roomId === roomId) : deals;
    return filtered.sort((a, b) => new Date(b.shookAt).getTime() - new Date(a.shookAt).getTime());
  }

  async getById(id) {
    const deals = await this._ensureLoaded();
    return deals.find((d) => d.id === id) || null;
  }

  async save(dealCard) {
    const op = async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const deals = await this._ensureLoaded();
      const idx = deals.findIndex((d) => d.id === dealCard.id);
      if (idx >= 0) deals[idx] = dealCard;
      else deals.unshift(dealCard);

      const tmp = `${this.filePath}.tmp`;
      await fs.writeFile(
        tmp,
        JSON.stringify(
          {
            schema: 'spitshake.ledger.v1',
            updatedAt: new Date().toISOString(),
            deals
          },
          null,
          2
        ),
        'utf8'
      );
      await fs.rename(tmp, this.filePath);
      return dealCard;
    };
    this._writeChain = this._writeChain.then(op, op);
    return this._writeChain;
  }

  async verify(id) {
    const deal = await this.getById(id);
    if (!deal) return { found: false, valid: false, reason: 'Deal not found in ledger' };
    return { found: true, ...verifyDealCard(deal), deal };
  }
}

/**
 * Format a Deal Card as a clean standalone printable HTML receipt card.
 */
export function renderReceiptHtml(deal) {
  const esc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const parties = deal.participants.map((p) => esc(p.name)).join(' × ');
  const formattedTime = new Date(deal.shookAt).toUTCString();

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>SpitShake Receipt — ${esc(deal.summary.headline)}</title>
<style>
  :root {
    --ink: #1a1917;
    --muted: #656058;
    --paper: #fcfaf5;
    --card: #ffffff;
    --border: #e5dec9;
    --accent: #0f766e;
    --warm: #b45309;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 36px 20px;
    background: var(--paper);
    color: var(--ink);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif;
    line-height: 1.55;
  }
  .receipt {
    max-width: 720px;
    margin: 0 auto;
    background: var(--card);
    border: 2px solid var(--ink);
    border-radius: 16px;
    padding: 32px 36px;
    box-shadow: 0 12px 0 var(--ink);
  }
  .badge-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    border-bottom: 1.5px dashed var(--border);
    padding-bottom: 16px;
    margin-bottom: 20px;
  }
  .seal {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    font-size: 13px;
    color: var(--accent);
    background: #ecfdf5;
    border: 1px solid #a7f3d0;
    padding: 6px 12px;
    border-radius: 999px;
  }
  .meta-id {
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 12px;
    color: var(--muted);
  }
  h1 {
    font-size: 26px;
    margin: 0 0 8px;
    line-height: 1.25;
  }
  .parties {
    font-size: 15px;
    color: var(--muted);
    margin-bottom: 20px;
  }
  .summary-box {
    background: #faf7ef;
    border-left: 4px solid var(--accent);
    padding: 16px 18px;
    border-radius: 8px;
    margin-bottom: 24px;
    font-size: 15px;
  }
  h2 {
    font-size: 13px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--muted);
    margin: 24px 0 10px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 12px;
  }
  .card-item {
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 12px 14px;
  }
  .card-item strong {
    display: block;
    font-size: 13px;
    color: var(--warm);
    margin-bottom: 4px;
  }
  .transcript {
    background: #f8f8f7;
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px 16px;
    font-size: 13.5px;
  }
  .utterance {
    margin-bottom: 8px;
  }
  .utterance:last-child { margin-bottom: 0; }
  .hash-footer {
    margin-top: 28px;
    padding-top: 16px;
    border-top: 1.5px dashed var(--border);
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 11.5px;
    color: var(--muted);
    word-break: break-all;
  }
  @media print {
    body { background: #fff; padding: 0; }
    .receipt { box-shadow: none; }
  }
</style>
</head>
<body>
  <article class="receipt">
    <div class="badge-row">
      <span class="seal">💧🤝 Verified Spit-Shake Receipt</span>
      <span class="meta-id">${esc(deal.id)} · ${esc(formattedTime)}</span>
    </div>
    <h1>${esc(deal.summary.headline)}</h1>
    <div class="parties">Between <strong>${parties}</strong> in room <code>${esc(deal.roomId)}</code></div>

    <div class="summary-box">
      ${esc(deal.summary.plainSummary)}
    </div>

    <h2>What Each Person Shook On</h2>
    <div class="grid">
      ${deal.summary.commitments
        .map(
          (c) => `<div class="card-item">
        <strong>${esc(c.party)}</strong>
        <div>${esc(c.promise)}</div>
      </div>`
        )
        .join('')}
    </div>

    <h2>Key Details Mentioned</h2>
    <div class="grid">
      ${deal.summary.keyTerms
        .map(
          (t) => `<div class="card-item">
        <strong>${esc(t.label)}</strong>
        <div>${esc(t.value)}</div>
      </div>`
        )
        .join('')}
    </div>

    <h2>Ritual Timestamps</h2>
    <div class="grid">
      ${deal.participants
        .map(
          (p) => `<div class="card-item">
        <strong>${esc(p.name)}</strong>
        <div>Spat in palm: ${esc(new Date(p.spatAt).toISOString().slice(11, 23))}Z</div>
        <div>Held out hand: ${esc(new Date(p.extendedAt).toISOString().slice(11, 23))}Z</div>
      </div>`
        )
        .join('')}
    </div>

    <h2>Conversation Leading Up to the Shake</h2>
    <div class="transcript">
      ${
        deal.transcript.length === 0
          ? '<em>(No text messages recorded prior to handshake)</em>'
          : deal.transcript
              .map(
                (m) =>
                  `<div class="utterance"><strong>${esc(m.senderName)}</strong> <span style="color:#888;font-size:11px">[${esc(
                    new Date(m.timestamp).toISOString().slice(11, 19)
                  )}Z]</span>: ${esc(m.text)}</div>`
              )
              .join('')
      }
    </div>

    <div class="hash-footer">
      <div><strong>Good-Faith Note:</strong> ${esc(deal.summary.goodFaithNote)}</div>
      <div style="margin-top:8px"><strong>SHA-256 Canonical Proof:</strong> ${esc(deal.sha256)}</div>
    </div>
  </article>
</body>
</html>`;
}
