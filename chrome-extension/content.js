/**
 * SpitShake for Google Meet — Content Script
 * Injects a collapsible SpitShake side-panel synced to the active Meet code
 * and streams Google Meet live closed captions into SpitShake's ephemeral rolling buffer.
 */
(() => {
  const {
    extractMeetingCode,
    CaptionStabilizer,
    findMeetCaptionRegion,
    scrapeCaptionEntries,
    detectMeetSelfName
  } = window.SpitShakeMeet;

  const DEFAULT_SETTINGS = {
    serverUrl: '',
    displayName: '',
    autoCaptions: true
  };

  let settings = { ...DEFAULT_SETTINGS };
  let activeMeetCode = null;
  let drawerOpen = false;
  let launcherEl = null;
  let drawerEl = null;
  let iframeEl = null;
  let ccPillEl = null;
  let ccHintEl = null;
  let captionObserver = null;
  let captionPollInterval = null;
  let stabilizer = null;
  let captionsDetected = false;

  function normalizeServerUrl(url) {
    return String(url || '')
      .trim()
      .replace(/\/+$/, '');
  }

  function loadSettings() {
    return new Promise((resolve) => {
      if (!chrome?.storage?.sync) {
        resolve({ ...DEFAULT_SETTINGS });
        return;
      }
      chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
        resolve({
          serverUrl: normalizeServerUrl(items.serverUrl),
          displayName: String(items.displayName || '').trim(),
          autoCaptions: items.autoCaptions !== false
        });
      });
    });
  }

  function saveServerUrl(url) {
    const clean = normalizeServerUrl(url);
    settings.serverUrl = clean;
    if (chrome?.storage?.sync) {
      chrome.storage.sync.set({ serverUrl: clean });
    }
  }

  function buildIframeSrc() {
    if (!settings.serverUrl || !activeMeetCode) return '';
    const detectedName = settings.displayName || detectMeetSelfName(document) || '';
    const url = new URL('/plugin', settings.serverUrl);
    url.searchParams.set('room', `meet-${activeMeetCode}`);
    url.searchParams.set('host', 'google-meet');
    url.searchParams.set('embed', '1');
    if (detectedName) url.searchParams.set('name', detectedName);
    return url.toString();
  }

  function postCaptionToPlugin(utterance) {
    if (!iframeEl || !iframeEl.contentWindow || !settings.serverUrl) return;
    let targetOrigin = '*';
    try {
      targetOrigin = new URL(settings.serverUrl).origin;
    } catch {
      targetOrigin = '*';
    }
    iframeEl.contentWindow.postMessage(
      {
        type: 'spitshake:host-utterance',
        senderName: utterance.senderName,
        text: utterance.text,
        source: 'meet-caption'
      },
      targetOrigin
    );
  }

  function updateCcIndicator(active) {
    captionsDetected = active;
    if (!ccPillEl || !ccHintEl) return;
    if (!settings.autoCaptions) {
      ccPillEl.textContent = 'CC Sync: Paused';
      ccPillEl.classList.remove('live');
      ccHintEl.textContent = 'Auto-caption sync paused in extension settings · Or use 🎙️ Listen inside panel';
      return;
    }
    if (active) {
      ccPillEl.textContent = 'CC Sync: Live';
      ccPillEl.classList.add('live');
      ccHintEl.textContent = 'Streaming Google Meet captions into ephemeral 5m buffer';
    } else {
      ccPillEl.textContent = 'CC Sync: Idle';
      ccPillEl.classList.remove('live');
      ccHintEl.textContent = 'Tip: Press "c" in Meet for hands-free CC sync, or tap 🎙️ Listen inside panel';
    }
  }

  function scanMeetCaptions() {
    if (!settings.autoCaptions || !activeMeetCode || !stabilizer) return;
    const region = findMeetCaptionRegion(document);
    if (!region) {
      if (captionsDetected) updateCcIndicator(false);
      return;
    }
    if (!captionsDetected) updateCcIndicator(true);
    const selfName = settings.displayName || detectMeetSelfName(document) || 'You';
    const entries = scrapeCaptionEntries(region, selfName);
    for (const entry of entries) {
      stabilizer.ingest(entry.speaker, entry.text);
    }
  }

  function startCaptionWatcher() {
    stopCaptionWatcher();
    stabilizer = new CaptionStabilizer({
      settleMs: 1600,
      onEmit: (utterance) => postCaptionToPlugin(utterance)
    });

    captionObserver = new MutationObserver(() => {
      scanMeetCaptions();
    });
    captionObserver.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });

    captionPollInterval = setInterval(scanMeetCaptions, 1200);
  }

  function stopCaptionWatcher() {
    if (captionObserver) {
      captionObserver.disconnect();
      captionObserver = null;
    }
    if (captionPollInterval) {
      clearInterval(captionPollInterval);
      captionPollInterval = null;
    }
    if (stabilizer) {
      stabilizer.destroy();
      stabilizer = null;
    }
  }

  function renderDrawerBody() {
    const bodyEl = drawerEl?.querySelector('.spitshake-ext-body');
    if (!bodyEl) return;

    if (!settings.serverUrl) {
      iframeEl = null;
      bodyEl.innerHTML = `
        <div class="spitshake-ext-setup">
          <h3>Connect Your SpitShake Server</h3>
          <p>Paste your live Railway URL (or <code>http://localhost:3847</code>) once. Every Google Meet call automatically gets its own synced SpitShake room (<code>meet-${activeMeetCode}</code>).</p>
          <input id="spitshakeSetupUrl" class="spitshake-ext-input" type="url" placeholder="https://spitshake-production-xxxx.up.railway.app" />
          <button id="spitshakeSetupSave" class="spitshake-ext-save-btn" type="button">Connect &amp; Open SpitShake →</button>
        </div>
      `;
      const input = bodyEl.querySelector('#spitshakeSetupUrl');
      const saveBtn = bodyEl.querySelector('#spitshakeSetupSave');
      saveBtn.addEventListener('click', () => {
        const val = normalizeServerUrl(input.value);
        if (!/^https?:\/\//i.test(val)) {
          input.style.borderColor = '#dc2626';
          input.focus();
          return;
        }
        saveServerUrl(val);
        renderDrawerBody();
      });
      return;
    }

    const src = buildIframeSrc();
    bodyEl.innerHTML = '';
    const iframe = document.createElement('iframe');
    iframe.className = 'spitshake-ext-iframe';
    iframe.src = src;
    iframe.allow = 'microphone; clipboard-write';
    iframe.title = 'SpitShake Google Meet Panel';
    bodyEl.appendChild(iframe);
    iframeEl = iframe;
  }

  function setDrawerOpen(open) {
    drawerOpen = Boolean(open);
    if (drawerEl) drawerEl.classList.toggle('open', drawerOpen);
    if (launcherEl) {
      launcherEl.style.display = drawerOpen ? 'none' : 'inline-flex';
      if (drawerOpen) {
        launcherEl.classList.remove('alerting');
        launcherEl.textContent = '💧🤝 SpitShake';
      }
    }
  }

  function mountUi(meetCode) {
    unmountUi();
    activeMeetCode = meetCode;

    launcherEl = document.createElement('button');
    launcherEl.type = 'button';
    launcherEl.className = 'spitshake-ext-launcher';
    launcherEl.textContent = '💧🤝 SpitShake';
    launcherEl.title = `Open SpitShake for Meet room ${meetCode}`;
    launcherEl.addEventListener('click', () => setDrawerOpen(true));
    document.body.appendChild(launcherEl);

    drawerEl = document.createElement('aside');
    drawerEl.className = 'spitshake-ext-drawer';
    drawerEl.innerHTML = `
      <div class="spitshake-ext-drawer-head">
        <div class="spitshake-ext-head-title">
          <span>💧🤝 SpitShake</span>
          <span class="spitshake-ext-cc-pill">CC Sync: Idle</span>
        </div>
        <div class="spitshake-ext-head-actions">
          <button type="button" class="spitshake-ext-icon-btn" data-act="reload" title="Reload SpitShake panel">↻</button>
          <button type="button" class="spitshake-ext-icon-btn" data-act="close" title="Minimize panel">✕</button>
        </div>
      </div>
      <div class="spitshake-ext-body"></div>
      <div class="spitshake-ext-cc-hint"></div>
    `;

    ccPillEl = drawerEl.querySelector('.spitshake-ext-cc-pill');
    ccHintEl = drawerEl.querySelector('.spitshake-ext-cc-hint');

    drawerEl.querySelector('[data-act="close"]').addEventListener('click', () => setDrawerOpen(false));
    drawerEl.querySelector('[data-act="reload"]').addEventListener('click', () => renderDrawerBody());

    document.body.appendChild(drawerEl);
    renderDrawerBody();
    updateCcIndicator(false);
    startCaptionWatcher();
  }

  function unmountUi() {
    stopCaptionWatcher();
    if (launcherEl) launcherEl.remove();
    if (drawerEl) drawerEl.remove();
    launcherEl = null;
    drawerEl = null;
    iframeEl = null;
    ccPillEl = null;
    ccHintEl = null;
    activeMeetCode = null;
    drawerOpen = false;
  }

  // Listen for live alerts from the embedded SpitShake iframe (e.g., counterparty holding out hand!)
  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'spitshake:ritual-alert' && launcherEl && !drawerOpen) {
      if (data.action === 'extend') {
        launcherEl.classList.add('alerting');
        launcherEl.textContent = `🤝 ${data.actorName || 'Counterparty'} is holding out their hand!`;
      } else if (data.action === 'spit') {
        launcherEl.classList.add('alerting');
        launcherEl.textContent = `💧 ${data.actorName || 'Counterparty'} spat in their palm!`;
      } else if (data.action === 'clear') {
        launcherEl.classList.remove('alerting');
        launcherEl.textContent = '💧🤝 SpitShake';
      }
    }
  });

  // React to live updates from the Chrome Extension popup
  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      let needsReload = false;
      if (changes.serverUrl) {
        settings.serverUrl = normalizeServerUrl(changes.serverUrl.newValue);
        needsReload = true;
      }
      if (changes.displayName) {
        settings.displayName = String(changes.displayName.newValue || '').trim();
        needsReload = true;
      }
      if (changes.autoCaptions) {
        settings.autoCaptions = changes.autoCaptions.newValue !== false;
        updateCcIndicator(captionsDetected);
      }
      if (needsReload && activeMeetCode) {
        renderDrawerBody();
      }
    });
  }

  async function syncRoute() {
    const code = extractMeetingCode(window.location.pathname);
    if (code && code !== activeMeetCode) {
      settings = await loadSettings();
      mountUi(code);
    } else if (!code && activeMeetCode) {
      unmountUi();
    }
  }

  // Watch Google Meet SPA URL transitions cleanly
  syncRoute();
  setInterval(syncRoute, 1200);
})();
