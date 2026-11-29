const DEFAULT_SETTINGS = {
  serverUrl: '',
  displayName: '',
  autoCaptions: true
};

const urlEl = document.getElementById('serverUrl');
const nameEl = document.getElementById('displayName');
const ccEl = document.getElementById('autoCaptions');
const saveBtn = document.getElementById('saveBtn');
const testBtn = document.getElementById('testBtn');
const statusBox = document.getElementById('statusBox');

function cleanUrl(raw) {
  return String(raw || '')
    .trim()
    .replace(/\/+$/, '');
}

function setStatus(kind, message) {
  statusBox.className = `status-box ${kind}`;
  statusBox.textContent = message;
}

chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
  urlEl.value = items.serverUrl || '';
  nameEl.value = items.displayName || '';
  ccEl.checked = items.autoCaptions !== false;
});

saveBtn.addEventListener('click', () => {
  const serverUrl = cleanUrl(urlEl.value);
  if (serverUrl && !/^https?:\/\//i.test(serverUrl)) {
    setStatus('err', 'Server URL must start with https:// or http://');
    return;
  }
  chrome.storage.sync.set(
    {
      serverUrl,
      displayName: nameEl.value.trim(),
      autoCaptions: ccEl.checked
    },
    () => {
      setStatus('ok', '✓ Saved! Active Google Meet tabs will update automatically.');
    }
  );
});

testBtn.addEventListener('click', async () => {
  const serverUrl = cleanUrl(urlEl.value);
  if (!/^https?:\/\//i.test(serverUrl)) {
    setStatus('err', 'Enter your Railway URL (https://...) first.');
    return;
  }
  setStatus('ok', 'Checking server health…');
  try {
    const resp = await fetch(`${serverUrl}/api/health`);
    if (!resp.ok) {
      setStatus('err', `Server responded with HTTP ${resp.status}`);
      return;
    }
    const data = await resp.json();
    if (data?.service === 'spitshake') {
      setStatus('ok', `✓ Connected to SpitShake v${data.version || '1.0'}!`);
    } else {
      setStatus('err', 'Reached server, but it does not look like a SpitShake instance.');
    }
  } catch (err) {
    setStatus('err', `Could not reach ${serverUrl} — double-check your Railway domain.`);
  }
});
