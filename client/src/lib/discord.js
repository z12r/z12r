import { DiscordSDK } from '@discord/embedded-app-sdk';

const PLACEHOLDER_CLIENT_ID = 'YOUR_ZZUE_CLIENT_ID_HERE';

function isUsableClientId(value) {
  return typeof value === 'string' && value.trim() !== '' && value !== PLACEHOLDER_CLIENT_ID;
}

export function clientIdFromHostname() {
  if (typeof window === 'undefined') return '';
  const host = window.location.hostname || '';
  // Discord serves Activities from https://<client_id>.discordsays.com/
  // The subdomain is always the application's Client ID, so it is a
  // reliable fallback even if /api/config cannot be reached from the iframe.
  if (host.endsWith('.discordsays.com')) {
    const sub = host.slice(0, -'.discordsays.com'.length);
    if (/^\d+$/.test(sub)) return sub;
  }
  return '';
}

export function isRunningInDiscord() {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('frame_id') && params.get('instance_id')) return true;
  // Fallback: some Discord clients strip query params when loading the
  // proxied Activity URL; the discordsays hostname still proves we are
  // inside Discord's Activity iframe/proxy.
  return Boolean(clientIdFromHostname());
}

export function getApiBase() {
  // Inside Discord, API calls must go through the /.proxy prefix that
  // Discord's URL Mapping forwards to this server (official sample uses
  // fetch('/.proxy/api/token', ...)). Plain '/api/...' can be blocked or
  // mis-routed inside the sandboxed iframe.
  return isRunningInDiscord() ? '/.proxy' : '';
}

export function getSocketPath() {
  // Discord's proxy forwards /.proxy/socket.io to the server's /socket.io.
  // The server also rewrites /.proxy/socket.io itself as a safety net.
  return isRunningInDiscord() ? '/.proxy/socket.io' : '/socket.io';
}

async function fetchFirstJson(paths, options) {
  let lastError = null;
  for (const url of paths) {
    try {
      const res = await fetch(url, options);
      const data = await res.json().catch(() => null);
      if (res.ok && data !== null) return { ok: true, status: res.status, data, url };
      lastError = new Error(`HTTP ${res.status} from ${url}${data?.error ? `: ${data.error}` : ''}`);
      // A JSON error body (e.g. Discord rejected the code) is authoritative;
      // still try the next path in case the first one hit a proxy error page
      // that happened to return JSON. The authorization code is single-use
      // only on success, so retrying after a failed exchange is safe.
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('Request failed');
}

async function resolveClientId() {
  const fromBuild = import.meta.env.VITE_DISCORD_CLIENT_ID || '';
  if (isUsableClientId(fromBuild)) return fromBuild;

  const fromHost = clientIdFromHostname();
  if (isUsableClientId(fromHost)) return fromHost;

  try {
    const { data } = await fetchFirstJson(['/.proxy/api/config', '/api/config']);
    if (isUsableClientId(data?.clientId)) return data.clientId;
  } catch {
    // Fall through to the clear error below.
  }
  return '';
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
  const clientId = await resolveClientId();
  if (!isUsableClientId(clientId)) {
    throw new Error(
      'تعذّر جلب Client ID الخاص بتطبيق Discord من الخادم. ' +
      'إعدادات الخادم على Render مضبوطة، وقد تكون المشكلة مؤقتة في الاتصال داخل Discord — جرّب إعادة فتح الـ Activity من القناة الصوتية.'
    );
  }

  const discordSdk = new DiscordSDK(clientId);
  try {
    await discordSdk.ready();
  } catch (err) {
    throw new Error(`فشل تهيئة Discord SDK (ready): ${err?.message || err}`);
  }

  let code;
  try {
    ({ code } = await discordSdk.commands.authorize({
      client_id: clientId,
      response_type: 'code',
      state: '',
      prompt: 'none',
      scope: ['identify'],
    }));
  } catch (err) {
    throw new Error(`فشل ترخيص Discord (authorize): ${err?.message || err}`);
  }

  let tokenData;
  try {
    // Official Discord sample exchanges the code via /.proxy/api/token.
    // Fall back to /api/token in case the proxy mapping forwards without
    // the prefix. Never log the code or the access token.
    ({ data: tokenData } = await fetchFirstJson(['/.proxy/api/token', '/api/token'], {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    }));
  } catch (err) {
    throw new Error(`فشل تبادل رمز التحقق مع Discord عبر الخادم: ${err?.message || err}`);
  }

  const access_token = tokenData?.access_token;
  if (typeof access_token !== 'string' || !access_token) {
    throw new Error('فشل تبادل رمز التحقق مع Discord: لم يُرجع الخادم رمز وصول');
  }

  let auth;
  try {
    auth = await discordSdk.commands.authenticate({ access_token });
  } catch (err) {
    throw new Error(`فشلت مصادقة حساب Discord داخل الـ Activity (authenticate): ${err?.message || err}`);
  }
  if (!auth?.user) {
    throw new Error('فشلت مصادقة حساب Discord داخل الـ Activity');
  }

  const u = auth.user;
  const avatarUrl = u.avatar
    ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128`
    : null;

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
