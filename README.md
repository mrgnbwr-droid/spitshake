# 💧🤝 SpitShake

**Honest, human-first contracting for virtual chat & meeting apps.**

Most humans are fundamentally honest. Instead of turning every good-faith agreement into a 40-page redlined PDF, **SpitShake** gives virtual calls a tactile ritual:

1. **Talk openly** in your call or chat.
2. **Spit in your digital palm** (`💧 1. Spit in Palm` — or click your open palm directly).
3. **Hold out your hand** (`🤝 2. Hold Out Hand`), starting an 18-second mutual countdown.
4. **If your counterparty spits and holds out their hand before the timer drops**, both hands clasp and shake — automatically freezing the recent conversation, generating a **plain-English Deal Card**, computing a canonical **SHA-256 fingerprint**, saving it to the local ledger, and letting both sides download a printable receipt.

---

## Quick Start

```bash
npm install
npm start
```

- **Two-Party Live Meeting Studio:** http://localhost:3847
- **Standalone Embeddable Plugin Widget:** http://localhost:3847/plugin?room=my-call&name=Maya
- **Run Automated Tests:** `npm test`

### Optional AI Summarizer Upgrade

Out of the box, SpitShake includes a zero-latency local plain-English deal extractor (`server/summarizer.js`) so it works 100% offline with zero API keys. To upgrade to an LLM summarizer automatically, set any one of:

- `GEMINI_API_KEY=...` (uses `gemini-2.5-flash`)
- `OPENAI_API_KEY=...` (uses `gpt-4o-mini`)
- `SPITSHAKE_OLLAMA_MODEL=gemma3:4b` (uses local Ollama at `http://127.0.0.1:11434`)

---

## Platform Compatibility

The `/plugin` widget (`public/js/hostBridge.js`) auto-detects and bridges:

- **Zoom Apps SDK** (`manifests/zoom-app-manifest.json`)
- **Google Meet Add-ons SDK** (`manifests/google-meet-addon-manifest.json`)
- **Discord Embedded App SDK / Activities** (`manifests/discord-activity-manifest.json`)
- **Any WebRTC / Chat App via `<iframe>` + `postMessage`**
