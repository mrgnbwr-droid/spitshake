const ROOM_ID = 'studio-call';

const SCENARIOS = {
  design: [
    { senderId: 'jordan', senderName: 'Jordan Vance', text: 'Hey Maya! So we just need the marketing landing page + pricing page refreshed before our launch.' },
    { senderId: 'maya', senderName: 'Maya Lin', text: "Totally doable. I'll design both pages in Figma plus mobile layouts and deliver final files by December 15." },
    { senderId: 'jordan', senderName: 'Jordan Vance', text: 'Does $4,500 flat work? I can wire $2,250 today and $2,250 when you hand off the Figma link.' },
    { senderId: 'maya', senderName: 'Maya Lin', text: "$4,500 flat split 50/50 works great for me, and I'll include two rounds of tweaks. Let's spit-shake on it!" }
  ],
  guitar: [
    { senderId: 'maya', senderName: 'Maya Lin', text: 'Just showed you the neck and fret wear on camera — original pickups, comes with the hardshell case.' },
    { senderId: 'jordan', senderName: 'Jordan Vance', text: "Sounds clean! Would you take $1,850 cash if I pick it up by Saturday afternoon?" },
    { senderId: 'maya', senderName: 'Maya Lin', text: "Deal — I'll hold the Telecaster for you until Saturday at $1,850 and throw in two fresh sets of strings." },
    { senderId: 'jordan', senderName: 'Jordan Vance', text: "Awesome, I'll bring $1,850 cash Saturday at 2pm. Hold out your hand!" }
  ],
  equity: [
    { senderId: 'jordan', senderName: 'Jordan Vance', text: 'Let’s keep this super simple while we test if anyone even wants this tool over the next 2 weeks.' },
    { senderId: 'maya', senderName: 'Maya Lin', text: "Agreed! I'll build the full prototype & backend in 2 weeks, and you'll run customer calls and land our first 5 paying teams." },
    { senderId: 'jordan', senderName: 'Jordan Vance', text: 'Since you are building the whole MVP, let’s do a 60/40 split in your favor on revenue and equity if we incorporate.' },
    { senderId: 'maya', senderName: 'Maya Lin', text: '60/40 feels super fair and honest. Let’s spit and shake!' }
  ],
  sublease: [
    { senderId: 'maya', senderName: 'Maya Lin', text: 'My place in Brooklyn is free May 1 for 2 months fully furnished while I am in Lisbon.' },
    { senderId: 'jordan', senderName: 'Jordan Vance', text: "I'll pay $1,400/month on the 1st, water the plants, and put down a $500 refundable deposit." },
    { senderId: 'maya', senderName: 'Maya Lin', text: "Perfect — I'll hand over the keys April 30 and return the $500 deposit the day you head out." }
  ]
};

const hostToast = document.getElementById('hostToast');
const hostToastText = document.getElementById('hostToastText');
const hostReceiptLink = document.getElementById('hostReceiptLink');
const sdkBackdrop = document.getElementById('sdkBackdrop');

async function loadScenario(key) {
  const lines = SCENARIOS[key];
  if (!lines) return;

  await fetch(`/api/rooms/${ROOM_ID}/clear`, { method: 'POST' });

  for (const item of lines) {
    await fetch(`/api/rooms/${ROOM_ID}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    });
    await new Promise((r) => setTimeout(r, 140));
  }
}

document.querySelectorAll('[data-scenario]').forEach((btn) => {
  btn.addEventListener('click', () => loadScenario(btn.dataset.scenario));
});

document.getElementById('clearRoomBtn').addEventListener('click', async () => {
  await fetch(`/api/rooms/${ROOM_ID}/clear`, { method: 'POST' });
  hostToast.classList.remove('visible');
});

document.getElementById('newLiveRoomBtn')?.addEventListener('click', () => {
  const slug = Math.random().toString(36).slice(2, 6) + '-' + Math.random().toString(36).slice(2, 6);
  window.open(`/plugin?room=deal-${slug}`, '_blank', 'noopener');
});

document.getElementById('sdkModalBtn').addEventListener('click', () => {
  sdkBackdrop.classList.add('open');
});
document.getElementById('closeSdkBtn').addEventListener('click', () => {
  sdkBackdrop.classList.remove('open');
});
sdkBackdrop.addEventListener('click', (e) => {
  if (e.target === sdkBackdrop) sdkBackdrop.classList.remove('open');
});

// Listen for host-level postMessage notifications from embedded plugin iframes
window.addEventListener('message', (event) => {
  if (event.data?.type === 'spitshake:deal-sealed') {
    const deal = event.data.deal;
    hostToastText.innerHTML = `<strong>Host Meeting Event Received:</strong> Sealed <em>"${deal.summary.headline}"</em> · SHA-256 <code>${deal.sha256.slice(
      0,
      16
    )}…</code>`;
    hostReceiptLink.href = `/api/ledger/${encodeURIComponent(deal.id)}/receipt.html`;
    hostToast.classList.add('visible');
  }
});

// Pre-seed the initial design conversation if room is empty so the demo is immediately rich
(async () => {
  try {
    const res = await fetch(`/api/rooms/${ROOM_ID}`);
    if (res.ok) {
      const room = await res.json();
      if (!room.messages || room.messages.length === 0) {
        await loadScenario('design');
      }
    }
  } catch {
    // Ignore on cold boot
  }
})();
