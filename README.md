# 💧🤝 SpitShake

**Honest, human-first contracting for virtual chat & meeting apps.**

Most humans are fundamentally honest. Instead of turning every good-faith agreement into a 40-page redlined PDF, **SpitShake** gives virtual calls a tactile ritual:

1. **Talk openly** in your call (via Google Meet live captions, built-in **🎙️ Listen** ephemeral voice capture, or chat).
2. **Spit in your digital palm** (`💧 1. Spit in Palm` — or click your open palm directly).
3. **Hold out your hand** (`🤝 2. Hold Out Hand`), starting an 18-second mutual countdown.
4. **If your counterparty spits and holds out their hand before the timer drops**, both hands clasp and shake — automatically freezing the recent conversation, generating a **plain-English Deal Card**, computing a canonical **SHA-256 fingerprint**, saving it to the ledger, and letting both sides download a printable receipt.

---

## Live Call Features

- **1-Click Handshake Rooms & Invite Links:** Launch a fresh room from the studio header (`🤝 Start Live Handshake Room`), tap **🔗 Invite**, and drop the link in Zoom, Meet, or Slack. New participants get a 1-second display-name join prompt.
- **Ephemeral 5-Minute Rolling Voice Buffer:** Tap **🎙️ Listen** inside `/plugin` to stream spoken phrases into memory hands-free. Unsealed text auto-clears after 5 minutes unless **both** parties explicitly spit and shake.
- **Google Meet Chrome Extension (`chrome-extension/`):** Embeds SpitShake directly into Google Meet calls, auto-syncs everyone in the same Meet URL (`meet-<code>`), pulses when a counterparty holds out their hand while minimized, and streams Meet's live closed captions (`CC`) automatically.

---

## Install the Google Meet Chrome Extension (30 Seconds)

1. Open Chrome and navigate to `chrome://extensions`.
2. Toggle **Developer mode** ON (top-right corner).
3. Click **Load unpacked** and select the `chrome-extension/` folder inside this repo.
4. Click the **SpitShake** toolbar icon, paste your live Railway URL (e.g., `https://<your-app>.up.railway.app`), click **Save Settings**, and test connection.
5. Join any `https://meet.google.com/...` call and click the floating **💧🤝 SpitShake** pill in the bottom-right! *(Press **`c`** in Google Meet to enable Captions for automatic hands-free capture, or tap **🎙️ Listen** inside the panel.)*

---

## Quick Start (Local Development)

```bash
npm install
npm test
npm start
```

- **Two-Party Live Meeting Studio:** http://localhost:3847
- **Standalone Embeddable Plugin Widget:** http://localhost:3847/plugin

### Optional AI Summarizer Upgrade

Out of the box, SpitShake includes a zero-latency local plain-English deal extractor (`server/summarizer.js`). To upgrade to an LLM summarizer automatically, set any one of:

- `GEMINI_API_KEY=...` (uses `gemini-2.5-flash`)
- `OPENAI_API_KEY=...` (uses `gpt-4o-mini`)
- `SPITSHAKE_OLLAMA_MODEL=gemma3:4b` (uses local Ollama at `http://127.0.0.1:11434`)
