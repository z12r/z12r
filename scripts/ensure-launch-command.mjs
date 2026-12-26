// Ensures the ZZUE Discord application has a PRIMARY_ENTRY_POINT ("Launch")
// global command so the Activity appears in Discord's App Launcher /
// Activity Shelf with a Launch button.
//
// Discord creates a default "Launch" command automatically when Activities
// are enabled in the Developer Portal. This script is only a safety net for
// the case where that default command was deleted or overwritten (for
// example by a bot that bulk-overwrites global commands).
//
// Usage (needs the *bot token* of the ZZUE application itself — NOT the
// Client Secret, and NOT the self-bot token used by the main branch):
//   DISCORD_BOT_TOKEN=... DISCORD_CLIENT_ID=1566764007904518144 node scripts/ensure-launch-command.mjs
//
// Behavior:
//   1. Lists existing global application commands.
//   2. If a type-4 PRIMARY_ENTRY_POINT command already exists, reports it
//      and changes nothing.
//   3. Otherwise creates one: { name: "Launch", type: 4, handler: 2 }
//      handler 2 = DISCORD_LAUNCH_ACTIVITY, so Discord opens the Activity
//      itself; no bot interaction handler is required.
// The token is read from the environment and never printed.

const API = 'https://discord.com/api/v10';

const token = process.env.DISCORD_BOT_TOKEN || '';
const clientId = process.env.DISCORD_CLIENT_ID || '1566764007904518144';

if (!token) {
  console.error('Missing DISCORD_BOT_TOKEN. Pass the ZZUE bot token via the environment (never commit it).');
  process.exit(1);
}

async function discord(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      Authorization: `Bot ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, ok: res.ok, data };
}

const list = await discord(`/applications/${clientId}/commands`);
if (!list.ok) {
  console.error(`Failed to list commands (HTTP ${list.status}). Check that DISCORD_BOT_TOKEN belongs to application ${clientId}.`);
  if (list.data && typeof list.data === 'object') {
    console.error(`Discord error: ${list.data.message || JSON.stringify(list.data)}`);
  }
  process.exit(1);
}

const commands = Array.isArray(list.data) ? list.data : [];
for (const c of commands) {
  console.log(`existing command: name=${c.name} type=${c.type} id=${c.id} handler=${c.handler ?? '-'}`);
}

const entryPoint = commands.find((c) => c.type === 4);
if (entryPoint) {
  console.log(`Launch command already exists (name="${entryPoint.name}", handler=${entryPoint.handler}). Nothing to do.`);
  console.log('If it still does not show on desktop, check Supported Platforms (Desktop/Web) and Developer Mode in the portal/client.');
  process.exit(0);
}

const created = await discord(`/applications/${clientId}/commands`, {
  method: 'POST',
  body: JSON.stringify({
    name: 'Launch',
    description: 'Launch ZZUE Party Activity',
    type: 4, // PRIMARY_ENTRY_POINT
    handler: 2, // DISCORD_LAUNCH_ACTIVITY — Discord opens the Activity itself
  }),
});

if (!created.ok) {
  console.error(`Failed to create Launch command (HTTP ${created.status}).`);
  if (created.data && typeof created.data === 'object') {
    console.error(`Discord error: ${created.data.message || JSON.stringify(created.data)}`);
  }
  process.exit(1);
}

console.log(`Created Launch command: id=${created.data.id} name=${created.data.name} type=${created.data.type} handler=${created.data.handler}`);
console.log('It can take a little while to appear in every client. Also verify Supported Platforms includes Desktop/Web.');
