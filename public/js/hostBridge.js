/**
 * Universal Host Platform Adapter for SpitShake.
 * Bridges Zoom Apps SDK, Google Meet Add-ons SDK, Google Meet Chrome Extension,
 * Discord Activity SDK, and Web Iframe postMessage hosts.
 */
export async function initHostBridge({ onHostUtterance } = {}) {
  const params = new URLSearchParams(window.location.search);

  let platform = 'web-iframe';
  let roomId = params.get('room') || params.get('instance_id') || '';
  let userId = params.get('userId') || sessionStorage.getItem('spitshake.userId');
  const explicitName = params.get('name');
  const savedName = localStorage.getItem('spitshake.userName') || '';
  let userName = explicitName || savedName;
  let role = params.get('role') || 'Participant';
  const isEmbedded = params.get('embed') === '1' || window.parent !== window;

  if (!roomId) {
    // Generate a fresh shareable room slug if opened bare at /plugin
    const slug = Math.random().toString(36).slice(2, 6) + '-' + Math.random().toString(36).slice(2, 6);
    roomId = `deal-${slug}`;
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('room', roomId);
      window.history.replaceState({}, '', nextUrl.toString());
    } catch {
      // Ignore history restrictions in sandboxed iframes
    }
  }

  if (!userId) {
    userId = `u_${Math.random().toString(36).slice(2, 9)}`;
    sessionStorage.setItem('spitshake.userId', userId);
  }

  // 1. Google Meet Chrome Extension Host
  if (params.get('host') === 'google-meet') {
    platform = 'meet-extension';
  }
  // 2. Zoom Apps SDK Detection
  else if (window.zoomSdk && typeof window.zoomSdk.config === 'function') {
    platform = 'zoom-app';
    try {
      await window.zoomSdk.config({
        version: '0.16',
        capabilities: ['getMeetingUUID', 'getUserContext', 'onMessage', 'postMessage']
      });
      const uuidRes = await window.zoomSdk.getMeetingUUID().catch(() => null);
      if (uuidRes?.meetingUUID) {
        roomId = `zoom_${uuidRes.meetingUUID.replace(/[^a-zA-Z0-9_-]/g, '')}`;
      }
      const userCtx = await window.zoomSdk.getUserContext().catch(() => null);
      if (userCtx?.screenName) {
        userName = userCtx.screenName;
      }
      if (userCtx?.participantUUID) {
        userId = userCtx.participantUUID;
      }
    } catch (err) {
      console.warn('[SpitShake] Zoom SDK fallback:', err);
    }
  }
  // 3. Google Meet Add-ons SDK Detection
  else if (window.meet?.addon?.createAddonSession) {
    platform = 'google-meet';
    try {
      const session = await window.meet.addon.createAddonSession({
        cloudProjectNumber: params.get('gcpProject') || '000000000000'
      });
      const sidePanelClient = await session.createSidePanelClient();
      const meetingInfo = await sidePanelClient.getMeetingInfo?.().catch(() => null);
      if (meetingInfo?.meetingCode) {
        roomId = `meet_${meetingInfo.meetingCode}`;
      }
    } catch (err) {
      console.warn('[SpitShake] Google Meet SDK fallback:', err);
    }
  }
  // 4. Discord Embedded App (Activity) Detection
  else if (params.has('instance_id') && params.has('channel_id')) {
    platform = 'discord-activity';
    roomId = `discord_${params.get('instance_id')}`;
  }

  // Prompt user for a real display name when opening a standalone invite link without ?name=
  const needsNamePrompt = !explicitName && !isEmbedded && !savedName;

  if (!userName) {
    userName = `Guest ${userId.slice(-3).toUpperCase()}`;
  }

  // Listen to host window postMessage events (e.g., Google Meet live captions or host chat)
  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'spitshake:host-utterance' && typeof onHostUtterance === 'function') {
      onHostUtterance({
        senderId: data.senderId || null,
        senderName: data.senderName || userName,
        text: data.text,
        source: data.source || 'host-caption'
      });
    }
  });

  function notifyHostDealSealed(deal) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(
        {
          type: 'spitshake:deal-sealed',
          platform,
          roomId,
          deal
        },
        '*'
      );
    }
  }

  function notifyHostRitualAlert(detail) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(
        {
          type: 'spitshake:ritual-alert',
          platform,
          roomId,
          ...detail
        },
        '*'
      );
    }
  }

  function buildInviteUrl() {
    const invite = new URL('/plugin', window.location.origin);
    invite.searchParams.set('room', roomId);
    return invite.toString();
  }

  return {
    platform,
    roomId,
    userId,
    userName,
    role,
    isEmbedded,
    needsNamePrompt,
    hasExplicitName: Boolean(explicitName),
    notifyHostDealSealed,
    notifyHostRitualAlert,
    buildInviteUrl
  };
}
