import { DiscordSDK } from '@discord/embedded-app-sdk';

export function isRunningInDiscord() {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return Boolean(params.get('frame_id') && params.get('instance_id'));
}

export function getApiBase() {
  return '';
}

export function getSocketPath() {
  // Discord routes relative Activity URLs through the configured proxy. Keep
  // Socket.IO on the server's canonical path rather than adding /.proxy.
  return '/socket.io';
}

// Show "Playing قروب العيال" on the user's Discord profile while they are
// inside the Activity. Needs the rpc.activities.write scope; failures are
// ignored so presence problems never block joining.
const presenceStartedAt = Date.now();
export async function updateDiscordPresence(discordSdk, details, state, partySize) {
  if (!discordSdk?.commands?.setActivity) return;
  try {
    const activity = {
      type: 0,
      // Firas wants only the current menu/game line plus the party count,
      // no "يلعب في قروب العيال" line. Trailing LRM keeps Discord's
      // "(1 of 10)" party text in correct order after the Arabic state.
      state: `${state || details || 'القائمة الرئيسية'}\u200e`,
      timestamps: { start: presenceStartedAt },
      // Art asset uploaded in the Developer Portal (Activities > Art Assets).
      assets: { large_image: 'embedded_cover', large_text: 'قروب العيال' },
    };
    if (partySize > 0) {
      activity.party = { id: discordSdk.instanceId || 'zzue-party', size: [partySize, 10] };
    }
    try {
      await discordSdk.commands.setActivity({ activity });
    } catch {
      // If Discord rejects the art asset or party fields, fall back to a
      // plain activity so the Playing card still appears on the profile.
      const { assets, party, ...plain } = activity;
      await discordSdk.commands.setActivity({ activity: plain });
    }
  } catch {
    // Presence is best-effort only.
  }
}

export async function initDiscordSession() {
  const inDiscord = isRunningInDiscord();
  if (!inDiscord) {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room') || 'ZZUE-LOBBY';
    const nameParam = params.get('name');
    const savedName = sessionStorage.getItem('zzue_player_name');
    const savedId = sessionStorage.getItem('zzue_player_id');
    const id = savedId || `guest-${Math.random().toString(36).slice(2, 9)}`;
    sessionStorage.setItem('zzue_player_id', id);

    return {
      mode: 'browser',
      roomId: roomParam,
      needsNamePrompt: !nameParam && !savedName,
      user: {
        id,
        name: nameParam || savedName || '',
        avatar: null,
      },
      discordSdk: null,
      channelName: roomParam,
    };
  }

  // Inside Discord Activity iframe
  let clientId = import.meta.env.VITE_DISCORD_CLIENT_ID || '';
  if (!clientId || clientId === 'YOUR_ZZUE_CLIENT_ID_HERE') {
    try {
      const cfgRes = await fetch('/api/config');
      const cfg = await cfgRes.json();
      if (cfg.clientId) clientId = cfg.clientId;
    } catch {
      // Fallback handled below
    }
  }

  if (!clientId || clientId === 'YOUR_ZZUE_CLIENT_ID_HERE') {
    throw new Error('لم يتم ضبط DISCORD_CLIENT_ID الخاص بالبوت في ملف .env');
  }

  const discordSdk = new DiscordSDK(clientId);
  await discordSdk.ready();

  const { code } = await discordSdk.commands.authorize({
    client_id: clientId,
    response_type: 'code',
    state: '',
    prompt: 'none',
    scope: ['identify', 'rpc.activities.write'],
  });

  const tokenRes = await fetch('/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });

  if (!tokenRes.ok) {
    const errBody = await tokenRes.json().catch(() => ({}));
    throw new Error(errBody.details || errBody.error || 'فشل تبادل رمز التحقق مع Discord');
  }

  const { access_token } = await tokenRes.json();
  const auth = await discordSdk.commands.authenticate({ access_token });
  if (!auth?.user) {
    throw new Error('فشلت مصادقة حساب Discord داخل الـ Activity');
  }

  updateDiscordPresence(discordSdk);

  const u = auth.user;
  // Served via our server: the Activity sandbox blocks direct Discord CDN images.
  const avatarUrl = u.avatar ? `/.proxy/api/avatar/${u.id}/${u.avatar}` : null;

  return {
    mode: 'discord',
    roomId: discordSdk.instanceId || discordSdk.channelId || 'ZZUE-VOICE',
    needsNamePrompt: false,
    // Keep the OAuth credential in memory only; never persist or log it.
    accessToken: access_token,
    user: {
      id: u.id,
      name: u.global_name || u.username || 'لاعب',
      avatar: avatarUrl,
    },
    discordSdk,
    channelName: discordSdk.channelId ? `قناة صوتية` : 'ZZUE Voice',
  };
}
