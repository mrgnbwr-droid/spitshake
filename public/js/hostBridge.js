/**
 * Universal Host Platform Adapter for SpitShake.
 * Bridges Zoom Apps SDK, Google Meet Add-ons SDK, Discord Activity SDK, and Web Iframe postMessage hosts.
 */
export async function initHostBridge({ onHostUtterance } = {}) {
  const params = new URLSearchParams(window.location.search);

  let platform = 'web-iframe';
  let roomId = params.get('room') || params.get('instance_id') || 'demo-call';
  let userId = params.get('userId') || sessionStorage.getItem('spitshake.userId');
  let userName = params.get('name') || localStorage.getItem('spitshake.userName') || '';
  let role = params.get('role') || 'Participant';

  if (!userId) {
    userId = `u_${Math.random().toString(36).slice(2, 9)}`;
    sessionStorage.setItem('spitshake.userId', userId);
  }

  // 1. Zoom Apps SDK Detection
  if (window.zoomSdk && typeof window.zoomSdk.config === 'function') {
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
  // 2. Google Meet Add-ons SDK Detection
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
  // 3. Discord Embedded App (Activity) Detection
  else if (params.has('instance_id') && params.has('channel_id')) {
    platform = 'discord-activity';
    roomId = `discord_${params.get('instance_id')}`;
  }

  if (!userName) {
    userName = `Guest ${userId.slice(-3).toUpperCase()}`;
  }

  // Listen to host window postMessage events (e.g., meeting captions / chat integration)
  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'spitshake:host-utterance' && typeof onHostUtterance === 'function') {
      onHostUtterance({
        senderId: data.senderId || userId,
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

  return {
    platform,
    roomId,
    userId,
    userName,
    role,
    notifyHostDealSealed
  };
}
