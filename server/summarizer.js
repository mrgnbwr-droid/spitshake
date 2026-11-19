import crypto from 'node:crypto';

/**
 * Canonical JSON serializer (sorted object keys recursively) so SHA-256 verification
 * is deterministic across Node, browsers, and downloaded receipt files.
 */
export function canonicalize(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalize(item)).join(',') + ']';
  }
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

/**
 * Compute SHA-256 hex digest of the canonical deal payload.
 */
export function computeDealHash(payload) {
  const canonical = canonicalize(payload);
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/**
 * Verify an existing deal card's SHA-256 hash against its canonical payload.
 */
export function verifyDealCard(dealCard) {
  if (!dealCard || !dealCard.sha256) return { valid: false, reason: 'Missing sha256 digest' };
  const payload = buildHashablePayload(dealCard);
  const expected = computeDealHash(payload);
  return {
    valid: expected === dealCard.sha256,
    expected,
    actual: dealCard.sha256
  };
}

export function buildHashablePayload(deal) {
  return {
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
}

/**
 * Try optional LLM backends (Gemini API, OpenAI API, or opted-in Ollama) for rich natural-language
 * summarization; fall back immediately to deterministic plain-English heuristic extraction.
 */
async function tryLlmSummary(transcript, participants) {
  const formattedChat = transcript
    .map((m) => `[${new Date(m.timestamp).toISOString().slice(11, 19)}] ${m.senderName}: ${m.text}`)
    .join('\n');

  const partyNames = participants.map((p) => p.name).join(' and ');
  const systemPrompt = `You summarize informal, honest human agreements right after two people ("${partyNames}") do a virtual spit-shake in a chat/video call.
Avoid all legalese ("hereinafter", "whereas", "indemnify"). Write warmly, plainly, and concretely based ONLY on what they actually said.
Return strict JSON with keys:
{
  "headline": "Short 4-9 word plain title of what they agreed on",
  "plainSummary": "2-3 clear sentences capturing the heart of the agreement in everyday English.",
  "commitments": [
    { "party": "Name", "promise": "Concrete promise in plain English" }
  ],
  "keyTerms": [
    { "label": "Price / Timeline / Scope / Condition", "value": "Exact figure or detail discussed" }
  ],
  "goodFaithNote": "1 warm sentence capturing any flexibility, trust, or check-in they mentioned"
}`;

  // 1. Gemini API if GEMINI_API_KEY is present
  if (process.env.GEMINI_API_KEY) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(6000),
          body: JSON.stringify({
            contents: [{ parts: [{ text: `${systemPrompt}\n\nConversation:\n${formattedChat}` }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.2 }
          })
        }
      );
      if (resp.ok) {
        const data = await resp.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return { ...JSON.parse(text), engine: 'gemini-2.5-flash' };
      }
    } catch {
      // Fall through cleanly
    }
  }

  // 2. OpenAI API if OPENAI_API_KEY is present
  if (process.env.OPENAI_API_KEY) {
    try {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`
        },
        signal: AbortSignal.timeout(6000),
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          response_format: { type: 'json_object' },
          temperature: 0.2,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: formattedChat }
          ]
        })
      });
      if (resp.ok) {
        const data = await resp.json();
        const text = data?.choices?.[0]?.message?.content;
        if (text) return { ...JSON.parse(text), engine: 'gpt-4o-mini' };
      }
    } catch {
      // Fall through cleanly
    }
  }

  // 3. Optional local Ollama if SPITSHAKE_OLLAMA_MODEL is configured
  if (process.env.SPITSHAKE_OLLAMA_MODEL) {
    try {
      const baseUrl = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';
      const resp = await fetch(`${baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(6000),
        body: JSON.stringify({
          model: process.env.SPITSHAKE_OLLAMA_MODEL,
          prompt: `${systemPrompt}\n\nConversation:\n${formattedChat}`,
          format: 'json',
          stream: false
        })
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.response) return { ...JSON.parse(data.response), engine: `ollama:${process.env.SPITSHAKE_OLLAMA_MODEL}` };
      }
    } catch {
      // Fall through cleanly
    }
  }

  return null;
}

/**
 * Deterministic Plain-English Deal Extractor so SpitShake works out-of-the-box offline
 * with zero latency and faithful accuracy to the actual conversation.
 */
export function heuristicSummarize(transcript, participants) {
  const partyNames = participants.map((p) => p.name);
  const fullText = transcript.map((m) => m.text).join(' ');

  if (transcript.length === 0) {
    return {
      headline: `Mutual Spit-Shake between ${partyNames.join(' & ')}`,
      plainSummary: `${partyNames.join(' and ')} shook hands in good faith without prior chat messages in the rolling buffer.`,
      commitments: participants.map((p) => ({
        party: p.name,
        promise: 'Entered an unspoken good-faith spit-shake agreement during the live call.'
      })),
      keyTerms: [{ label: 'Format', value: 'Live verbal / unspoken spit-shake' }],
      goodFaithNote: 'Honest people keep their word — reach out directly if memories ever drift.',
      engine: 'spitshake-local-nlp'
    };
  }

  // Extract money amounts ($4,500, $50/hr, 2500 USD, etc.)
  const moneyMatches = [
    ...new Set(
      (fullText.match(/\$\s?\d[\d,]*(?:\.\d{1,2})?(?:\s?(?:k|K|\/hr|\/mo|\/month|per hour|flat))?|\b\d[\d,]*\s?(?:USD|dollars|bucks)\b/g) || []).map((s) =>
        s.trim()
      )
    )
  ];

  // Extract percentages / splits (e.g. 50/50, 60/40, 15%)
  const splitMatches = [
    ...new Set((fullText.match(/\b\d{1,3}\/\d{1,3}\b|\b\d{1,3}%\b/g) || []).map((s) => s.trim()))
  ];

  // Extract dates / timeframes (by Friday, Dec 15, 2 weeks, Monday, tomorrow, end of month, etc.)
  const dateRegex =
    /\b(?:by\s+(?:next\s+)?(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|tomorrow|tonight|end of (?:week|month|day))|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?|\bin\s+\d+\s+(?:days?|weeks?|months?|hours?)|\b\d+\s+(?:business\s+)?(?:days?|weeks?|months?)\b)/gi;
  const timeMatches = [...new Set((fullText.match(dateRegex) || []).map((s) => s.trim()))];

  // Identify subject / topic keywords for headline
  const topicPatterns = [
    { re: /\b(landing page|website|redesign|figma|brand|logo|ui|design)\b/i, label: 'Design & Web Project' },
    { re: /\b(guitar|amp|bike|car|laptop|camera|table|couch|pickup)\b/i, label: 'Direct Item Sale' },
    { re: /\b(equity|co-?founder|vesting|split|prototype|mvp|startup)\b/i, label: 'Co-Founder & Project Split' },
    { re: /\b(sublease|apartment|rent|keys|deposit|room)\b/i, label: 'Sublease & Handover' },
    { re: /\b(api|backend|feature|sprint|bug|deploy|integration|app)\b/i, label: 'Software Build Agreement' },
    { re: /\b(consulting|advisory|retainer|workshop|coaching)\b/i, label: 'Advisory & Retainer' }
  ];
  let detectedTopic = 'Good-Faith Handshake Deal';
  for (const tp of topicPatterns) {
    if (tp.re.test(fullText)) {
      detectedTopic = tp.label;
      break;
    }
  }

  const headlineParts = [detectedTopic];
  if (moneyMatches[0]) headlineParts.push(`(${moneyMatches[0]})`);
  else if (splitMatches[0]) headlineParts.push(`(${splitMatches[0]} Split)`);
  if (timeMatches[0]) headlineParts.push(`— ${timeMatches[0]}`);
  const headline = headlineParts.join(' ');

  // Extract per-participant commitments based on action/commitment statements
  const commitmentCue =
    /\b(i(?:'ll| will| can)|we(?:'ll| will| can)|happy to|works for me|deal|agreed|count me in|send|deliver|pay|venmo|wire|ship|finish|hand over|split|cover|include)\b/i;

  const commitments = participants.map((p) => {
    const ownMessages = transcript.filter(
      (m) => m.senderId === p.id || m.senderName.toLowerCase() === p.name.toLowerCase()
    );
    const substantive = ownMessages
      .map((m) => m.text.trim())
      .filter((t) => t.length > 10 && !/^(deal!?|spit.?shake!?|let'?s shake|shake on it!?)$/i.test(t));

    const actionLines = substantive.filter((t) => commitmentCue.test(t));
    const chosen = (actionLines.length > 0 ? actionLines.slice(-2) : substantive.slice(-2)).join(' ');

    return {
      party: p.name,
      promise:
        chosen ||
        `Confirmed mutual agreement with ${partyNames.find((n) => n !== p.name) || 'counterparty'} and shook on the conversation above.`
    };
  });

  const keyTerms = [];
  if (moneyMatches.length > 0) {
    keyTerms.push({ label: 'Amount / Rate', value: moneyMatches.join(' · ') });
  }
  if (splitMatches.length > 0) {
    keyTerms.push({ label: 'Share / Percentage', value: splitMatches.join(' · ') });
  }
  if (timeMatches.length > 0) {
    keyTerms.push({ label: 'Timing', value: timeMatches.join(' · ') });
  }
  keyTerms.push({
    label: 'Context Window',
    value: `${transcript.length} message${transcript.length === 1 ? '' : 's'} leading up to the shake`
  });

  // Compose plain-English 2-3 sentence summary
  const summaryBits = [`${partyNames.join(' and ')} discussed terms openly and sealed a ${detectedTopic.toLowerCase()} with a mutual spit-shake.`];
  if (moneyMatches.length > 0 || splitMatches.length > 0 || timeMatches.length > 0) {
    const specifics = [
      moneyMatches.length ? `pricing/amounts of ${moneyMatches.join(', ')}` : null,
      splitMatches.length ? `splits/percentages of ${splitMatches.join(', ')}` : null,
      timeMatches.length ? `timing around ${timeMatches.join(', ')}` : null
    ].filter(Boolean);
    summaryBits.push(`Key points on the table right before the shake included ${specifics.join(' and ')}.`);
  }
  const closingUtterance = transcript[transcript.length - 1];
  if (closingUtterance) {
    summaryBits.push(
      `Right before clasping hands, ${closingUtterance.senderName} closed with: "${closingUtterance.text}"`
    );
  }

  return {
    headline,
    plainSummary: summaryBits.join(' '),
    commitments,
    keyTerms,
    goodFaithNote:
      'Captured without fine print: just an honest shared memory of what both sides meant when they spat and shook.',
    engine: 'spitshake-local-nlp'
  };
}

/**
 * Build a complete, cryptographically hashed SpitShake Deal Card from the recent conversation.
 */
export async function createDealCard({ roomId, participants, messages, shookAt, windowLimit = 25 }) {
  const sortedMessages = [...messages]
    .filter((m) => !m.timestamp || new Date(m.timestamp).getTime() <= new Date(shookAt).getTime() + 1000)
    .slice(-windowLimit);

  const llmResult = await tryLlmSummary(sortedMessages, participants);
  const summary = llmResult || heuristicSummarize(sortedMessages, participants);

  const dealBase = {
    id: `shake_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    roomId,
    shookAt,
    participants: participants.map((p) => ({
      id: p.id,
      name: p.name,
      role: p.role || 'Participant',
      spatAt: p.spatAt,
      extendedAt: p.extendedAt
    })),
    summary: {
      headline: summary.headline,
      plainSummary: summary.plainSummary,
      commitments: summary.commitments || [],
      keyTerms: summary.keyTerms || [],
      goodFaithNote:
        summary.goodFaithNote ||
        'Captured in good faith — no fine print, just what two honest humans agreed to.',
      engine: summary.engine || 'spitshake-local-nlp'
    },
    transcript: sortedMessages.map((m) => ({
      id: m.id || crypto.randomUUID(),
      senderId: m.senderId,
      senderName: m.senderName,
      text: m.text,
      source: m.source || 'chat',
      timestamp: m.timestamp
    }))
  };

  const sha256 = computeDealHash(buildHashablePayload(dealBase));
  return {
    ...dealBase,
    sha256
  };
}
