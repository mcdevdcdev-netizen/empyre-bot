const {
  Client,
  GatewayIntentBits,
  Partials,
  ChannelType,
  PermissionsBitField,
  AuditLogEvent,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  REST,
  Routes,
  SlashCommandBuilder
} = require("discord.js");

const {
  joinVoiceChannel,
  getVoiceConnection,
  VoiceConnectionStatus,
  entersState,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  NoSubscriberBehavior
} = require("@discordjs/voice");

const play = require("play-dl");
const { LavalinkManager } = require("lavalink-client");
// Lavalink streams tracks directly through its configured source plugins.
const fs = require("fs");
const path = require("path");
const os = require("os");
// Keep all server configuration on Railway's persistent volume. This also
// migrates existing JSON settings from the old application directory.
const DATA_DIR = process.env.RAILWAY_VOLUME_MOUNT_PATH || "/data";
try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (_) {}
function persistentFile(name) {
  const target = path.join(DATA_DIR, name);
  const legacy = path.join(__dirname, name);
  try {
    if (!fs.existsSync(target) && fs.existsSync(legacy)) {
      fs.copyFileSync(legacy, target);
      console.log("[DATA] Migrated persistent settings:", name);
    }
  } catch (error) {
    console.error("[DATA] Could not migrate settings file " + name + ":", error?.message || error);
  }
  return target;
}


const { handleTeamCommand, handleTeamInteraction, trackTeamMessage } = require("./team-system");
const { handleGiveawayCommand, handleGiveawayInteraction, handleGiveawayButton, restoreGiveaways } = require("./giveaway-system");
const { createDashboardServer } = require("./dashboard-server");
const youtubeNotifications = require("./youtube-notifications");
// Public Minecraft Java status lookup (no API key required).
async function fetchMinecraftStatus(serverAddress) {
  const host = String(serverAddress || "").trim().replace(/^https?:\/\//i, "").split(/[/?#]/)[0];
  if (!host || host.length > 255 || !/^[a-zA-Z0-9.:-]+$/.test(host)) {
    throw new Error("Enter a valid Minecraft Java server address, e.g. play.example.net");
  }
  const response = await fetch("https://api.mcsrvstat.us/3/" + encodeURIComponent(host), {
    headers: { "User-Agent": "ZOYA-Discord-Bot/1.0" },
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("Minecraft status service is temporarily unavailable (" + response.status + ").");
  const data = await response.json();
  const online = data.online === true;
  const players = data.players || {};
  const sample = Array.isArray(players.sample) ? players.sample : [];
  const names = sample.map(player => String(player.name || "").replace(/[\`*_~|]/g, "")).filter(Boolean).slice(0, 25);
  const motd = Array.isArray(data.motd?.clean) ? data.motd.clean.join("\n") : String(data.motd?.clean || "No server description provided.");
  const e = new EmbedBuilder()
    .setColor(online ? 0x2ECC71 : 0xE74C3C)
    .setTitle((online ? "<a:online:1581298615928885379> Minecraft Server Online" : "<a:offline:1581298590016344134> Minecraft Server Offline"))
    .setDescription("**Server:** \`" + host + "\`\n" + (online ? "The server is online and responding." : "The server did not respond or is offline."))
    .addFields(
      { name: "Players Online", value: online ? String(Number(players.online || 0)) + "/" + String(Number(players.max || 0)) : "0/0", inline: true },
      { name: "Player Progress", value: (() => { const max = Math.max(0, Number(players.max || 0)); const count = Math.max(0, Number(players.online || 0)); const filled = max > 0 ? Math.min(8, Math.round((count / max) * 8)) : 0; return "🟩".repeat(filled) + "⬛".repeat(8 - filled); })(), inline: false },
      { name: "Version", value: online ? String(data.version || "Unknown").slice(0, 100) : "Unavailable", inline: true },
      { name: "MOTD", value: motd.slice(0, 1024) || "No description", inline: false }
    )
    .setFooter({ text: "ZOYA Bot • Minecraft Java Status" })
    .setTimestamp();
  if (online) {
    e.addFields({ name: "Online Player Names", value: names.length ? names.join(", ").slice(0, 1024) : (Number(players.online || 0) > 0 ? "This server does not expose its player list." : "Nobody is online."), inline: false });
    // Discord embed thumbnails require an HTTP(S) URL; mcsrvstat.us returns a data URI, so do not pass it to setThumbnail.
  }
  return e;
}


const MINECRAFT_PANEL_FILE = persistentFile("minecraft-status-panels.json");
let minecraftPanelSettings = {};
try { minecraftPanelSettings = JSON.parse(fs.readFileSync(MINECRAFT_PANEL_FILE, "utf8")); } catch (_) {}
function saveMinecraftPanelSettings() {
  fs.writeFileSync(MINECRAFT_PANEL_FILE, JSON.stringify(minecraftPanelSettings, null, 2));
}
const minecraftPanelLocks = new Set();
const minecraftPanelCache = new Map();
const minecraftPanelLastPayload = new Map();
async function getCachedMinecraftPanelEmbed(serverAddress) {
  const key = String(serverAddress).toLowerCase();
  const cached = minecraftPanelCache.get(key);
  if (cached && Date.now() - cached.at < 10000) return cached.embed;
  const statusEmbed = await fetchMinecraftStatus(serverAddress);
  minecraftPanelCache.set(key, { at: Date.now(), embed: statusEmbed });
  return statusEmbed;
}
async function refreshMinecraftPanel(guildId, force = false, throwOnError = false) {
  const cfg = minecraftPanelSettings[guildId];
  if (!cfg) {
    if (throwOnError) throw new Error("Minecraft panel configuration was not saved.");
    return false;
  }
  if (minecraftPanelLocks.has(guildId)) {
    if (throwOnError) throw new Error("Minecraft panel is already being updated. Please try again in a few seconds.");
    return false;
  }
  minecraftPanelLocks.add(guildId);
  try {
    const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) throw new Error("ZOYA cannot access this Discord server. Check that the bot is still a member.");
    const channel = await guild.channels.fetch(cfg.channelId).catch(() => null);
    if (!channel) throw new Error("The selected channel was not found. Select a channel that still exists.");
    if (!channel.isTextBased?.() || !channel.isSendable?.()) throw new Error("Select a normal text channel where messages can be sent.");
    const me = guild.members.me || await guild.members.fetchMe();
    const perms = channel.permissionsFor(me);
    if (!perms?.has(PermissionsBitField.Flags.ViewChannel)) throw new Error("ZOYA needs View Channel permission in the selected channel.");
    if (!perms.has(PermissionsBitField.Flags.SendMessages)) throw new Error("ZOYA needs Send Messages permission in the selected channel.");
    if (!perms.has(PermissionsBitField.Flags.EmbedLinks)) throw new Error("ZOYA needs Embed Links permission in the selected channel.");
    const statusEmbed = await getCachedMinecraftPanelEmbed(cfg.serverAddress);
    const signature = JSON.stringify(statusEmbed.toJSON());
    if (cfg.messageId) {
      const existing = await channel.messages.fetch(cfg.messageId).catch(() => null);
      if (existing) {
        if (force || minecraftPanelLastPayload.get(guildId) !== signature) {
          await existing.edit({ embeds: [statusEmbed] });
          minecraftPanelLastPayload.set(guildId, signature);
        }
        return true;
      }
      cfg.messageId = null;
      saveMinecraftPanelSettings();
    }
    const created = await channel.send({ embeds: [statusEmbed] });
    cfg.messageId = created.id;
    minecraftPanelLastPayload.set(guildId, signature);
    saveMinecraftPanelSettings();
    console.log("[MC PANEL] Created/restored panel in guild " + guildId);
    return true;
  } catch (error) {
    console.error("[MC PANEL] Refresh failed in guild " + guildId + ":", error?.stack || error?.message || error);
    if (throwOnError) {
      if (error?.code === 50013) throw new Error("Discord denied the action (Missing Permissions). Give ZOYA View Channel, Send Messages and Embed Links in that channel.");
      if (error?.code === 50001) throw new Error("ZOYA is missing access to that channel. Check channel permissions and category overrides.");
      throw new Error(error?.message || "Unknown Minecraft panel error.");
    }
    return false;
  } finally {
    minecraftPanelLocks.delete(guildId);
  }
}
function startMinecraftPanelLoop() {
  for (const guildId of Object.keys(minecraftPanelSettings)) refreshMinecraftPanel(guildId, true);
  if (globalThis.__zoyaMinecraftPanelTimer) clearInterval(globalThis.__zoyaMinecraftPanelTimer);
  // Check every 2 seconds; public Minecraft API responses are cached for 10 seconds to avoid rate limits.
  globalThis.__zoyaMinecraftPanelTimer = setInterval(() => {
    for (const guildId of Object.keys(minecraftPanelSettings)) refreshMinecraftPanel(guildId);
  }, 2000);
}
// Minecraft panel delete listeners are attached after the Discord client is initialized.

const PREFIX = "!";
const BOT_OWNER_ID = "1578992006716199004";
const SUPPORT_SERVER_URL = "https://discord.gg/GXZwVcZQ3c";
const PREMIUM_DATA_DIR = process.env.RAILWAY_VOLUME_MOUNT_PATH || "/data";
try { fs.mkdirSync(PREMIUM_DATA_DIR, { recursive: true }); } catch (_) {}
const PREMIUM_FILE = path.join(PREMIUM_DATA_DIR, "premium-servers.json");
let premiumServers = new Set();
try {
  premiumServers = new Set(JSON.parse(fs.readFileSync(PREMIUM_FILE, "utf8")));
} catch (_) {
  // Migrate grants from the old app-directory file into the persistent Railway volume.
  try {
    premiumServers = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, "premium-servers.json"), "utf8")));
    fs.writeFileSync(PREMIUM_FILE, JSON.stringify([...premiumServers], null, 2));
  } catch (_) {}
}
function savePremiumServers() {
  fs.mkdirSync(PREMIUM_DATA_DIR, { recursive: true });
  fs.writeFileSync(PREMIUM_FILE, JSON.stringify([...premiumServers], null, 2));
}
function isPremiumGuild(guildId) { return premiumServers.has(String(guildId)); }

const topggVoteCache = new Map();
const premiumNoticeCooldowns = new Map();
const PREMIUM_FEATURE_COMMANDS = new Map([
  ["!make", "AI Image Generator"], ["!automod", "AutoMod"],
  ["!antinuke", "Anti-Nuke"], ["!antinuke-notify", "Anti-Nuke"],
  ["!antinuke-whitelist", "Anti-Nuke"], ["!white", "Anti-Nuke"], ["!e", "Anti-Nuke"],
  ["!invite", "Invite Tracking"]
]);
const PREMIUM_SLASH_COMMANDS = new Map([
  ["make", "AI Image Generator"], ["automod", "AutoMod"],
  ["antinuke", "Anti-Nuke"], ["antinuke-notify", "Anti-Nuke"],
  ["antinuke-whitelist", "Anti-Nuke"], ["invite", "Invite Tracking"]
]);

async function hasTopGGVoted(userId) {
  const token = process.env.TOPGG_TOKEN;
  if (!token || !client.user?.id) return { voted: false, configured: false };
  const cached = topggVoteCache.get(String(userId));
  if (cached && Date.now() - cached.checkedAt < 60000) return { voted: cached.voted, configured: true };
  try {
    const response = await fetch("https://top.gg/api/bots/" + client.user.id + "/check?userId=" + encodeURIComponent(String(userId)), {
      headers: { Authorization: token },
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) {
      console.warn("[TOP.GG] Vote check failed:", response.status);
      return { voted: false, configured: true, error: true };
    }
    const data = await response.json();
    const voted = Number(data.voted) === 1 || data.voted === true;
    topggVoteCache.set(String(userId), { voted, checkedAt: Date.now() });
    return { voted, configured: true };
  } catch (error) {
    console.warn("[TOP.GG] Vote verification error:", error?.message || error);
    return { voted: false, configured: true, error: true };
  }
}

async function canUsePremiumFeature(guildId, userId) {
  // Premium is granted per Discord server ID. No user (including the bot owner)
  // may bypass this server-level allowlist.
  const allowed = isPremiumGuild(guildId);
  return { allowed, premium: allowed, configured: true };
}

function premiumVoteEmbed(feature) {
  const body = "**" + feature + "** is locked for this server.\n\n" +
    "This Discord server does not have Premium access. The bot owner must grant access using `/premium access give SERVER_ID` or `!premium access give SERVER_ID`.\n\n" +
    "Access is checked by server ID only. The bot owner and server administrators are also blocked until this exact server is granted access.";
  return embed("ZOYA Premium • Server access required", body);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildInvites,
    GatewayIntentBits.GuildEmojisAndStickers
  ],
  partials: [Partials.Channel]
});

client.on("messageDelete", deletedMessage => {
  const guildId = deletedMessage.guildId || deletedMessage.guild?.id;
  const cfg = guildId && minecraftPanelSettings[guildId];
  if (!cfg || cfg.messageId !== deletedMessage.id) return;
  cfg.messageId = null;
  try { saveMinecraftPanelSettings(); } catch (error) { console.error("[MC PANEL] Save failed:", error); }
  setTimeout(() => refreshMinecraftPanel(guildId, true), 1000);
});
client.on("messageDeleteBulk", deletedMessages => {
  for (const deletedMessage of deletedMessages.values()) {
    const guildId = deletedMessage.guildId || deletedMessage.guild?.id;
    const cfg = guildId && minecraftPanelSettings[guildId];
    if (!cfg || cfg.messageId !== deletedMessage.id) continue;
    cfg.messageId = null;
    try { saveMinecraftPanelSettings(); } catch (error) { console.error("[MC PANEL] Save failed:", error); }
    setTimeout(() => refreshMinecraftPanel(guildId, true), 1000);
  }
});

const rawLavalinkHost = process.env.LAVALINK_HOST || "zoya-lavalink-production.up.railway.app";
const lavalinkHost = rawLavalinkHost.replace("https://", "").replace("http://", "").replace("wss://", "").replace("ws://", "").split("/")[0];
const lavalinkPort = Number(process.env.LAVALINK_PORT || 443);
const lavalinkPassword = process.env.LAVALINK_PASSWORD || process.env.LAVALINK_AUTHORIZATION || process.env.LAVALINK_SECRET;

const lavalinkNodes = [{
  id: "lavalink-primary",
  host: lavalinkHost,
  port: lavalinkPort,
  authorization: lavalinkPassword,
  secure: String(process.env.LAVALINK_SECURE ?? (lavalinkPort === 443 ? "true" : "false")).toLowerCase() === "true",
  requestTimeout: 10000,
  retryAmount: 10,
  retryDelay: 5000
}];
if (process.env.LAVALINK2_HOST && process.env.LAVALINK2_PASSWORD) {
  const host2 = process.env.LAVALINK2_HOST.replace("https://", "").replace("http://", "").replace("wss://", "").replace("ws://", "").split("/")[0];
  const port2 = Number(process.env.LAVALINK2_PORT || 443);
  lavalinkNodes.push({
    id: "lavalink-secondary",
    host: host2,
    port: port2,
    authorization: process.env.LAVALINK2_PASSWORD,
    secure: String(process.env.LAVALINK2_SECURE ?? (port2 === 443 ? "true" : "false")).toLowerCase() === "true",
    requestTimeout: 10000,
    retryAmount: 10,
    retryDelay: 5000
  });
}
client.lavalink = new LavalinkManager({
  nodes: lavalinkNodes,
  sendToShard: (guildId, payload) => client.guilds.cache.get(guildId)?.shard?.send(payload),
  client: { id: process.env.CLIENT_ID || process.env.DISCORD_CLIENT_ID || "0", username: "ZOYA BOT" },
  autoSkip: true,
  playerOptions: {
    defaultSearchPlatform: "ytsearch",
    onDisconnect: { autoReconnect: true, destroyPlayer: false },
    onEmptyQueue: { destroyAfterMs: 60000, destroyPlayer: true }
  },
  queueOptions: { maxPreviousTracks: 25 }
});

async function resolveMusicRequest(player, query, requester) {
  const input = String(query || "").trim();
  const isUrl = /^https?:\/\//i.test(input);
  const candidates = isUrl
    ? [input]
    : ["ytsearch:", "ytmsearch:", "scsearch:", "spsearch:"].map(prefix => prefix + input);
  let lastError = null;
  for (const candidate of candidates) {
    try {
      const result = await player.search({ query: candidate }, requester);
      if (result?.tracks?.length) {
        console.log("[MUSIC] Resolved", { source: candidate.split(":")[0] || "direct-url", count: result.tracks.length, loadType: result.loadType });
        return result;
      }
    } catch (error) {
      lastError = error;
      console.warn("[MUSIC] Source failed:", candidate.split(":")[0] || "direct-url", error?.message || error);
    }
  }
  // Spotify's public oEmbed endpoint can supply metadata when a node returns no
  // playable Spotify result. Resolve that metadata through the configured sources.
  if (isUrl && /open\.spotify\.com\/(track|album|playlist)/i.test(input)) {
    try {
      const cleanUrl = new URL(input);
      cleanUrl.search = "";
      const response = await fetch("https://open.spotify.com/oembed?url=" + encodeURIComponent(cleanUrl.toString()), {
        headers: { "User-Agent": "ZOYA-MusicBot/1.0" },
        signal: AbortSignal.timeout(8000)
      });
      if (response.ok) {
        const metadata = await response.json();
        const title = String(metadata.title || "").trim();
        const artist = String(metadata.author_name || "").trim();
        if (title) {
          for (const prefix of ["ytsearch:", "ytmsearch:", "scsearch:"]) {
            try {
              const result = await player.search({ query: prefix + (artist + " " + title).trim() }, requester);
              if (result?.tracks?.length) return result;
            } catch (error) {
              lastError = error;
              console.warn("[MUSIC] Spotify metadata fallback failed:", error?.message || error);
            }
          }
        }
      }
    } catch (error) {
      lastError = error;
      console.warn("[MUSIC] Spotify metadata lookup failed:", error?.message || error);
    }
  }
  if (lastError) console.warn("[MUSIC] All search sources exhausted:", lastError?.message || lastError);
  return null;
}
async function enqueueMusicResult(player, result, requester) {
  const tracks = (Array.isArray(result?.tracks) ? result.tracks : []).filter(track => track?.info).slice(0, 100);
  if (!tracks.length) return { added: 0, started: false };
  const wasIdle = !player.playing && !player.paused && !player.queue.current;
  const first = tracks.shift();
  if (wasIdle) await player.play({ clientTrack: first });
  else await player.queue.add(first);
  for (const track of tracks) await player.queue.add(track);
  return { added: tracks.length + 1, started: wasIdle, title: first.info.title || "Unknown track" };
}

client.on("raw", data => client.lavalink.sendRawData(data));
const nowPlayingNotices = new Map();
client.lavalink.on("trackStart", (player, startedTrack, payload) => {
  musicFallbackGuilds.delete(player.guildId);
  const title = startedTrack?.info?.title || "Unknown track";
  const trackKey = String(startedTrack?.info?.identifier || startedTrack?.info?.uri || title);
  const noticeKey = String(player.guildId) + ":" + trackKey;
  const now = Date.now();
  const lastNotice = nowPlayingNotices.get(noticeKey) || 0;
  console.log("[MUSIC] TRACK_START", JSON.stringify({ guildId: player.guildId, title }));
  // Ignore duplicate Lavalink start events for the same track within 12 seconds.
  if (now - lastNotice < 12000) return;
  nowPlayingNotices.set(noticeKey, now);
  for (const [key, timestamp] of nowPlayingNotices) if (now - timestamp > 60000) nowPlayingNotices.delete(key);
  const channel = client.channels.cache.get(player.textChannelId);
  if (channel) channel.send({ embeds: [embed("<a:minecreft:1581298392271691919> Now Playing", "**" + title + "**\nRequested by " + (startedTrack?.requester?.tag || startedTrack?.requester?.username || "Unknown"))] }).catch(() => {});
});
const musicFallbackGuilds = new Set();
client.lavalink.on("trackError", async (player, failedTrack, payload) => {
  console.error("[MUSIC] TRACK_ERROR", JSON.stringify({ guildId: player.guildId, title: failedTrack?.info?.title, payload }));
  const channel = client.channels.cache.get(player.textChannelId);
  const title = failedTrack?.info?.title || "";
  const author = failedTrack?.info?.author || "";
  // Recover from provider-specific playback blocks by trying other enabled sources once.
  if (title && !musicFallbackGuilds.has(player.guildId)) {
    musicFallbackGuilds.add(player.guildId);
    const cleanTitle = title
      .replace(/\b(official|music|video|audio|lyrics?|4k|hd)\b/gi, " ")
      .replace(/[|()[\]{}]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const requester = failedTrack?.requester || failedTrack?.userData?.requester || null;
    // YouTube can reject individual videos with login/bot checks. Retry on the
    // enabled SoundCloud source using both the cleaned title and artist/title.
    try {
      let fallbackTrack = null;
      for (const searchText of [author + " " + cleanTitle, cleanTitle].filter(Boolean)) {
        const fallback = await player.search({ query: "ytsearch:" + searchText }, requester);
        fallbackTrack = fallback?.tracks?.find(item =>
          item?.info?.identifier !== failedTrack?.info?.identifier &&
          String(item?.info?.sourceName || "").toLowerCase() === "youtube"
        ) || null;
        if (fallbackTrack) break;
      }
      if (fallbackTrack) {
        const playableFallback = fallbackTrack;
        if (player.playing || player.paused || player.queue.current) {
          await player.queue.add(playableFallback);
          await player.skip();
        } else {
          await player.play({ clientTrack: playableFallback });
        }
        if (channel) await channel.send({ embeds: [embed("Trying alternate source", "The first result could not play, so Zoya is trying another result: **" + fallbackTrack.info.title + "**.")] }).catch(() => {});
        return;
      }
      console.warn("[MUSIC] No alternate YouTube result for:", cleanTitle);
    } catch (fallbackError) {
      console.warn("[MUSIC] Alternate YouTube result failed:", fallbackError?.message || fallbackError);
    }
  }
  if (channel) channel.send({ embeds: [embed("Music playback failed", "The selected provider blocked this track. Try another song or use a Spotify link only after the Spotify app owner meets Spotify's Premium API requirement.")] }).catch(() => {});
});

client.lavalink.on("trackStuck", (player, track, payload) => {
  console.error("[MUSIC] TRACK_STUCK", JSON.stringify({ guildId: player.guildId, title: track?.info?.title, payload }));
});
client.lavalink.on("queueEnd", player => {
  console.log("[MUSIC] QUEUE_END", player.guildId);
  const channel = client.channels.cache.get(player.textChannelId);
  if (channel) channel.send({ embeds: [embed("Queue finished", "No more tracks are waiting.")] }).catch(() => {});
});
client.lavalink.nodeManager.on("connect", node => console.log("[LAVALINK] Connected:", node.id));
client.lavalink.nodeManager.on("error", (node, error, payload) => console.error("[LAVALINK] NODE_ERROR", node.id, error?.message || error, payload));
client.lavalink.on("debug", (eventKey, eventData) => console.log("[LAVALINK DEBUG]", eventKey, JSON.stringify(eventData)));

// No external yt-dlp binary/proxy required; use Lavalink native source plugins.

// Reject malformed Gemini outputs globally so no AI feature can send letter spam.
function isMalformedAIText(value) {
  const clean = String(value || "").trim();
  if (!clean) return true;
  const tokens = clean.toLowerCase().match(/[a-z]+/g) || [];
  if (!tokens.length) return true;
  const singleLetterRuns = tokens.filter(token => /^(.)\1{0,20}$/.test(token));
  if (tokens.length >= 3 && singleLetterRuns.length === tokens.length) return true;
  if (tokens.length >= 4 && tokens.every(token => token === tokens[0])) return true;
  const letters = clean.toLowerCase().replace(/[^a-z]/g, "");
  if (letters.length >= 5 && new Set(letters).size <= 2) return true;
  return false;
}
// Google Gemini REST API client. Uses the GEMINI_API_KEY already configured in Railway.
async function generateAIText(prompt, model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite") {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is missing in Railway Variables.");
  const selectedModel = String(model || process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
  const timeoutMs = Math.max(5000, Number(process.env.AI_REQUEST_TIMEOUT_SECONDS || 18) * 1000);
  let lastError;
  // One quick retry for temporary rate-limit/server/network failures.
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(selectedModel) + ":generateContent?key=" + encodeURIComponent(apiKey), {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: String(prompt || "") }] }],
          generationConfig: { maxOutputTokens: 1200, temperature: 0.7 }
        }),
        signal: controller.signal
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail = payload?.error?.message || ("HTTP " + response.status);
        const error = new Error("Gemini API error: " + detail);
        error.status = response.status;
        if ([400, 401, 403, 404].includes(response.status)) throw error;
        lastError = error;
      } else {
        const answer = (payload?.candidates?.[0]?.content?.parts || [])
          .map(part => typeof part.text === "string" ? part.text : "")
          .join("\n").trim();
        if (!answer) throw new Error("Gemini returned an empty response.");
        if (isMalformedAIText(answer)) {
          console.error("[AI] Blocked malformed Gemini output:", answer.slice(0, 100));
          return "Sorry, my chat glitched for a moment. Please say that again.";
        }
        return answer;
      }
    } catch (error) {
      lastError = error;
      if (error?.status && [400, 401, 403, 404].includes(error.status)) throw error;
    } finally {
      clearTimeout(timer);
    }
    if (attempt < 1) await new Promise(resolve => setTimeout(resolve, 400));
  }
  throw lastError || new Error("Gemini request failed.");
}
// Persist which Discord servers have AI chat enabled.
const AI_SETTINGS_FILE = persistentFile("ai-chat-settings.json");
const aiEnabled = new Set();
try {
  const savedAISettings = JSON.parse(fs.readFileSync(AI_SETTINGS_FILE, "utf8"));
  const enabledGuilds = Array.isArray(savedAISettings) ? savedAISettings : (Array.isArray(savedAISettings.enabledGuilds) ? savedAISettings.enabledGuilds : []);
  for (const guildId of enabledGuilds) if (typeof guildId === "string" && guildId) aiEnabled.add(guildId);
} catch (_) {}
function saveAISettings() {
  fs.writeFileSync(AI_SETTINGS_FILE, JSON.stringify([...aiEnabled], null, 2));
}
const aiConversations = new Map();
// Separate Player AI settings and per-member conversation history.
const PLAYER_AI_FILE = persistentFile("player-ai-settings.json");
const playerAiEnabled = new Set();
try {
  const savedPlayerAI = JSON.parse(fs.readFileSync(PLAYER_AI_FILE, "utf8"));
  for (const guildId of (Array.isArray(savedPlayerAI) ? savedPlayerAI : [])) {
    if (typeof guildId === "string" && guildId) playerAiEnabled.add(guildId);
  }
} catch (_) {}
function savePlayerAISettings() {
  fs.writeFileSync(PLAYER_AI_FILE, JSON.stringify([...playerAiEnabled], null, 2));
}
const playerAiConversations = new Map();
const playerAiCooldowns = new Map();
// DM AI conversations are isolated per Discord user and have a short cooldown.
const dmAiConversations = new Map();
const dmAiCooldowns = new Map();
const dmAiInFlight = new Set();
const aiPausedUsers = new Set();
const aiRequestVersions = new Map();
const WELCOME_DATA_DIR = process.env.WELCOME_DATA_DIR || "/data";
try { fs.mkdirSync(WELCOME_DATA_DIR, { recursive: true }); } catch (_) {}
const WELCOME_SETTINGS_FILE = path.join(WELCOME_DATA_DIR, "welcome-settings.json");
const DEFAULT_WELCOME_IMAGE = "https://cdn.discordapp.com/attachments/1581320733483868190/1584947436936237148/IMG-20261218-WA0001.jpg?ex=6b2be0d3&is=6b2a8f53&hm=f3bb82b887d380a306af5c50a72c9250886c359d85ae6feaee221bb572645b64&";
const DEFAULT_WELCOME_TITLE = "<:1stplace:1581299164925665381> WELCOME TO THE {server}";
const DEFAULT_WELCOME_DESCRIPTION = "Congratulations {user}! <a:boost:1581997922742960288>\n\nYou've officially become part of our family.\n\n<:crystal:1581299669210767541> Respect everyone.\n<:crystal:1581299669210767541> Follow the guidelines.\n<:crystal:1581299669210767541> Be active and enjoy!\n\n**Stay awesome. Stay legendary.**";
let welcomeSettings = {};
try { welcomeSettings = JSON.parse(fs.readFileSync(WELCOME_SETTINGS_FILE, "utf8")); } catch (_) {}
function saveWelcomeSettings() {
  fs.mkdirSync(WELCOME_DATA_DIR, { recursive: true });
  fs.writeFileSync(WELCOME_SETTINGS_FILE, JSON.stringify(welcomeSettings, null, 2));
}

createDashboardServer({ client, welcomeSettings, saveWelcomeSettings });
function getWelcomeEmbed(member) {
  const cfg = welcomeSettings[member.guild.id] || {};
  const replace = value => String(value ?? "").replace(/\{user\}/gi, member.toString()).replace(/\{username\}/gi, member.user.username).replace(/\{server\}/gi, member.guild.name).replace(/\{count\}/gi, String(member.guild.memberCount));
  const colorText = String(cfg.color || "7C4DFF").replace(/^#/, "");
  const color = /^[0-9a-f]{6}$/i.test(colorText) ? parseInt(colorText, 16) : 0x7C4DFF;
  const e = new EmbedBuilder().setColor(color)
    .setTitle(replace(cfg.title || DEFAULT_WELCOME_TITLE))
    .setDescription(replace(cfg.description || DEFAULT_WELCOME_DESCRIPTION))
    .setFooter({ text: replace(cfg.footer || "{server}") });
  if (cfg.avatar !== false) e.setThumbnail(member.user.displayAvatarURL({ extension: "png", size: 256 }));
  if (cfg.image) e.setImage(cfg.image);
  return e;
}

const INVITE_TRACKING_DIR = process.env.INVITE_TRACKING_DIR || "/data";
const INVITE_TRACKING_FILE = path.join(INVITE_TRACKING_DIR, "invite-tracking-settings.json");
let inviteTrackingSettings = {};
const inviteSnapshots = new Map();
try { fs.mkdirSync(INVITE_TRACKING_DIR, { recursive: true }); } catch (_) {}
try { inviteTrackingSettings = JSON.parse(fs.readFileSync(INVITE_TRACKING_FILE, "utf8")); } catch (_) {}
function saveInviteTrackingSettings() {
  fs.mkdirSync(INVITE_TRACKING_DIR, { recursive: true });
  fs.writeFileSync(INVITE_TRACKING_FILE, JSON.stringify(inviteTrackingSettings, null, 2));
}
function inviteTemplate(text, values) {
  return String(text || "").replace(/\{(user|username|inviter|invitername|code|uses|server|count)\}/gi, (match, key) =>
    String(values[key.toLowerCase()] ?? match));
}
async function refreshInviteSnapshot(guild) {
  try {
    const invites = await guild.invites.fetch();
    inviteSnapshots.set(guild.id, new Map(invites.map(inv => [inv.code, {
      uses: Number(inv.uses || 0), inviterId: inv.inviter?.id || null, inviterName: inv.inviter?.tag || inv.inviter?.username || null
    }])));
  } catch (error) { console.warn("[INVITE TRACKING] Snapshot failed for " + guild.id + ": " + (error?.message || error)); }
}
async function sendInviteTrackingMessage(guild, member, attribution, isTest = false) {
  const cfg = inviteTrackingSettings[guild.id];
  if ((!cfg?.enabled && !isTest) || !cfg.channelId) return;
  const channel = await guild.channels.fetch(cfg.channelId).catch(() => null);
  if (!channel?.isTextBased() || !channel.isSendable()) throw new Error("Saved invite channel is unavailable.");
  const inviter = attribution?.inviterId ? await guild.members.fetch(attribution.inviterId).catch(() => null) : null;
  const values = {
    user: member ? member.toString() : "Sample Member",
    username: member?.user?.username || "SampleMember",
    inviter: inviter ? inviter.toString() : (attribution?.inviterName || "Unknown / Vanity URL"),
    invitername: inviter?.user?.tag || attribution?.inviterName || "Unknown / Vanity URL",
    code: attribution?.code || "TESTCODE",
    uses: String(attribution?.uses ?? 1),
    server: guild.name,
    count: String(guild.memberCount)
  };
  const title = inviteTemplate(cfg.title || "<:vm_announce:1581298965343899698> Member Invite Tracked", values).slice(0, 256);
  const description = inviteTemplate(cfg.message || "**{user}** joined **{server}**!\n\n**Invited by:** {inviter}\n**Invite code:** {code}\n**Invite uses:** {uses}\n**Member count:** {count}", values).slice(0, 4000);
  const e = new EmbedBuilder().setColor(0x7C4DFF).setTitle(title).setDescription(description)
    .setFooter({ text: isTest ? "Zoya Bot • Invite Tracking Test" : "Zoya Bot • Invite Tracking" }).setTimestamp();
  if (member?.user) e.setThumbnail(member.user.displayAvatarURL({ extension: "png", size: 256 }));
  await channel.send({ embeds: [e] });
}
client.once("clientReady", async () => {
  for (const guild of client.guilds.cache.values()) await refreshInviteSnapshot(guild);
});
client.on("inviteCreate", invite => refreshInviteSnapshot(invite.guild));
client.on("inviteDelete", invite => refreshInviteSnapshot(invite.guild));
client.on("guildMemberAdd", async member => {
  if (member.user.bot) return;
  const guild = member.guild;
  const previous = inviteSnapshots.get(guild.id) || new Map();
  let used = null;
  try {
    const fresh = await guild.invites.fetch();
    for (const invite of fresh.values()) {
      const old = previous.get(invite.code);
      if (Number(invite.uses || 0) > Number(old?.uses || 0)) {
        used = { code: invite.code, uses: Number(invite.uses || 0), inviterId: invite.inviter?.id || old?.inviterId || null, inviterName: invite.inviter?.tag || old?.inviterName || null };
        break;
      }
    }
    inviteSnapshots.set(guild.id, new Map(fresh.map(inv => [inv.code, {
      uses: Number(inv.uses || 0), inviterId: inv.inviter?.id || null, inviterName: inv.inviter?.tag || inv.inviter?.username || null
    }])));
  } catch (error) { console.warn("[INVITE TRACKING] Join attribution failed for " + guild.id + ": " + (error?.message || error)); }
  try { await sendInviteTrackingMessage(guild, member, used); }
  catch (error) { console.error("[INVITE TRACKING] Send failed:", error?.message || error); }
});

const LOG_DATA_DIR = process.env.RAILWAY_VOLUME_MOUNT_PATH || "/data";
const LOG_SETTINGS_FILE = path.join(LOG_DATA_DIR, "logs-settings.json");
let logSettings = {};
try {
  fs.mkdirSync(LOG_DATA_DIR, { recursive: true });
  logSettings = JSON.parse(fs.readFileSync(LOG_SETTINGS_FILE, "utf8"));
} catch (_) {
  try { logSettings = JSON.parse(fs.readFileSync(persistentFile("logs-settings.json"), "utf8")); } catch (_) { logSettings = {}; }
}
function saveLogSettings() {
  fs.mkdirSync(LOG_DATA_DIR, { recursive: true });
  fs.writeFileSync(LOG_SETTINGS_FILE, JSON.stringify(logSettings, null, 2));
}
const logChannels = new Map(Object.entries(logSettings).filter(([, v]) => v && v.channelId).map(([id, v]) => [id, v.channelId]));
const logsEnabled = new Set(Object.entries(logSettings).filter(([, v]) => v && v.enabled === true).map(([id]) => id));
const logCategoryChannels = new Map(Object.entries(logSettings).filter(([, v]) => v && v.channels).map(([id, v]) => [id, v.channels]));
const LOG_CATEGORY_NAME = "ㆍ✿ㆍʟᴏɢs";
const LOG_CHANNEL_DEFS = {
  voice: "✿ㆍ『🔊』ㆍᴠᴏɪᴄᴇ",
  message: "✿ㆍ『💬』ㆍᴍᴇssᴀɢᴇ",
  server: "✿ㆍ『🌐』ㆍsᴇʀᴠᴇʀ",
  mod: "✿ㆍ『🛡️』ㆍᴍᴏᴅ",
  member: "✿ㆍ『👥』ㆍᴍᴇᴍʙᴇʀ",
  bot: "✿ㆍ『🤖』ㆍʙᴏᴛ"
};
async function setupLogChannels(guild) {
  if (!guild) throw new Error("Use this in a server.");
  const me = guild.members.me || await guild.members.fetchMe();
  if (!me.permissions.has(PermissionsBitField.Flags.ManageChannels)) throw new Error("Zoya Bot needs Manage Channels permission.");

  // Remove only the previous log channels/category managed by this setup.
  const previous = logSettings[guild.id] || {};
  const oldIds = new Set([
    previous.channelId,
    ...Object.values(previous.channels || {})
  ].filter(Boolean));
  for (const id of oldIds) {
    const channel = guild.channels.cache.get(id) || await guild.channels.fetch(id).catch(() => null);
    if (channel && channel.id !== guild.id) await channel.delete("Rebuilding Zoya Bot log channels").catch(error => console.warn("[LOGS] Could not delete old log channel:", error.message));
  }
  const oldCategory = (previous.categoryId && (guild.channels.cache.get(previous.categoryId) || await guild.channels.fetch(previous.categoryId).catch(() => null))) || guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && c.name === "ㆍ✿ㆍꜱᴜʀᴠɪᴠᴀʟ ᴡᴏʀʟᴅ");
  if (oldCategory) {
    const children = guild.channels.cache.filter(c => c.parentId === oldCategory.id);
    for (const child of children.values()) {
      await child.delete("Rebuilding Zoya Bot log category").catch(error => console.warn("[LOGS] Could not delete old category child:", error.message));
    }
    await oldCategory.delete("Rebuilding Zoya Bot log category").catch(error => console.warn("[LOGS] Could not delete old log category:", error.message));
  }

  const category = await guild.channels.create({ name: LOG_CATEGORY_NAME, type: ChannelType.GuildCategory, reason: "Zoya Bot fresh automatic logs setup" });
  const channels = {};
  for (const [key, name] of Object.entries(LOG_CHANNEL_DEFS)) {
    const channel = await guild.channels.create({ name, type: ChannelType.GuildText, parent: category.id, reason: "Zoya Bot fresh automatic logs setup" });
    channels[key] = channel.id;
  }
  logSettings[guild.id] = { channelId: channels.server, channels, enabled: true, categoryId: category.id };
  logChannels.set(guild.id, channels.server);
  logCategoryChannels.set(guild.id, channels);
  logsEnabled.add(guild.id);
  saveLogSettings();
  return { category, channels };
}
function logTypeFromTitle(title) {
  const t = String(title || "").toLowerCase();
  if (/voice channel|voice state|stage|soundboard/.test(t)) return "voice";
  if (/message|purge|bulk/.test(t)) return "message";
  if (/member|user|join|left|ban|unban|timeout|warn|kick/.test(t)) return /ban|unban|timeout|warn|kick/.test(t) ? "mod" : "member";
  if (/role|channel|server|guild|emoji|sticker|thread|invite|webhook/.test(t)) return "server";
  if (/bot|music|ticket|giveaway|ai|image/.test(t)) return "bot";
  return "server";
}
const cooldowns = new Map();
const imageCooldowns = new Map();
async function generateZoyaImage(prompt) {
  const apiKey = process.env.GEMINI_API_KEY;
  const geminiModel = process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
  let geminiError = null;

  // Prefer Gemini image generation so the existing GEMINI_API_KEY powers Image Maker too.
  if (apiKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90000);
    try {
      const response = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(geminiModel) + ":generateContent?key=" + encodeURIComponent(apiKey),
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: "Generate a high-quality image for this prompt. Return an image, not only a text description: " + String(prompt || "") }] }],
            generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "1:1", imageSize: "1K" } }
          }),
          signal: controller.signal
        }
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error?.message || ("Gemini image API error (" + response.status + ")."));
      const parts = payload?.candidates?.[0]?.content?.parts || [];
      const imagePart = parts.find(part => part?.inlineData?.data || part?.inline_data?.data);
      const inline = imagePart?.inlineData || imagePart?.inline_data;
      if (!inline?.data) throw new Error("Gemini returned text but no image. Check GEMINI_IMAGE_MODEL access.");
      const mime = String(inline.mimeType || inline.mime_type || "image/png").toLowerCase();
      const buffer = Buffer.from(inline.data, "base64");
      if (!buffer.length) throw new Error("Gemini returned an empty image.");
      if (buffer.length > 7.5 * 1024 * 1024) throw new Error("Generated image is too large for Discord (limit 7.5 MB).");
      const ext = mime.includes("jpeg") || mime.includes("jpg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
      return { buffer, ext, model: geminiModel };
    } catch (error) {
      geminiError = error;
      console.warn("[AI IMAGE] Gemini image generation unavailable; trying backup provider:", error?.message || error);
    } finally {
      clearTimeout(timer);
    }
  }

  // Pollinations backup. Some gateway errors still carry a valid image body, so
  // trust a real image content-type instead of rejecting it only by HTTP status.
  const encoded = encodeURIComponent(prompt);
  const pollinationsKey = process.env.POLLINATIONS_API_KEY;
  const pollinationsModel = process.env.POLLINATIONS_IMAGE_MODEL || "black-forest-labs/flux.1-schnell";
  const endpoint = pollinationsKey
    ? "https://gen.pollinations.ai/image/" + encoded + "?model=" + encodeURIComponent(pollinationsModel) + "&width=1024&height=1024"
    : "https://image.pollinations.ai/prompt/" + encoded + "?width=1024&height=1024&nologo=true&safe=true";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const response = await fetch(endpoint, {
      headers: pollinationsKey ? { Authorization: "Bearer " + pollinationsKey, Accept: "image/*" } : { Accept: "image/*" },
      signal: controller.signal
    });
    const mime = (response.headers.get("content-type") || "").split(";")[0].toLowerCase();
    if (!mime.startsWith("image/")) {
      const detail = (await response.text().catch(() => "")).slice(0, 250);
      if (response.status === 401 || response.status === 403) throw new Error("Pollinations rejected its API key. Check POLLINATIONS_API_KEY.");
      if (response.status === 429) throw new Error("Image provider rate limit reached. Please wait and try again.");
      throw new Error("Image provider error (" + response.status + "). " + detail);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) throw new Error("Image provider returned an empty image.");
    if (buffer.length > 7.5 * 1024 * 1024) throw new Error("Generated image is too large for Discord (limit 7.5 MB).");
    const ext = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
    return { buffer, ext, model: pollinationsKey ? pollinationsModel : "Pollinations fallback" };
  } catch (error) {
    if (geminiError) throw new Error("Gemini image: " + String(geminiError.message || geminiError).slice(0, 300) + " | Backup image provider: " + String(error.message || error).slice(0, 300));
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

const musicQueues = new Map();
const musicPlayers = new Map();
const musicVolumes = new Map();
const ticketConfigs = new Map();
const ticketClaims = new Map();
const TICKET_CONFIG_FILE = persistentFile("ticket-config.json");
try {
  const saved = JSON.parse(fs.readFileSync(TICKET_CONFIG_FILE, "utf8"));
  for (const [guildId, config] of Object.entries(saved)) ticketConfigs.set(guildId, config);
} catch (_) {}
function saveTicketConfigs() {
  fs.writeFileSync(TICKET_CONFIG_FILE, JSON.stringify(Object.fromEntries(ticketConfigs), null, 2));
}
function ticketEmbed(title, description) {
  return zoyaEmbed(new EmbedBuilder()).setColor(0x7C4DFF).setTitle(title).setDescription(description)
    .setFooter({ text: "Zoya Bot • Ticket Support" }).setTimestamp();
}




const DEFAULT_MUSIC_VOLUME = 60;
const musicCurrent = new Map();
const musicLoop = new Map();
const musicTextChannels = new Map();

const afkChannels = new Map();
const afkReconnects = new Set();
const AFK_DATA_DIR = process.env.AFK_DATA_DIR || "/data";
const AFK_FILE = path.join(AFK_DATA_DIR, "afk-vc-settings.json");
try {
  fs.mkdirSync(AFK_DATA_DIR, { recursive: true });
  const legacyAfkFile = path.join(__dirname, "data", "afk-vc-settings.json");
  if (!fs.existsSync(AFK_FILE) && fs.existsSync(legacyAfkFile)) {
    fs.copyFileSync(legacyAfkFile, AFK_FILE);
  }
  const savedAfk = JSON.parse(fs.readFileSync(AFK_FILE, "utf8"));
  for (const [guildId, channelId] of Object.entries(savedAfk)) afkChannels.set(guildId, channelId);
} catch (_) {}

function saveAfkChannels() {
  fs.mkdirSync(AFK_DATA_DIR, { recursive: true });
  fs.writeFileSync(AFK_FILE, JSON.stringify(Object.fromEntries(afkChannels), null, 2));
}

async function joinAfkVC(guild, channelId) {
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isVoiceBased()) {
    afkChannels.delete(guild.id);
    saveAfkChannels();
    throw new Error("Saved voice channel was not found.");
  }

  const me = guild.members.me || await guild.members.fetchMe();
  const perms = channel.permissionsFor(me);
  if (!perms?.has(PermissionsBitField.Flags.ViewChannel) ||
      !perms?.has(PermissionsBitField.Flags.Connect)) {
    throw new Error("I need View Channel and Connect permissions in that voice channel.");
  }

  const existing = getVoiceConnection(guild.id);
  if (existing && existing.state.status !== VoiceConnectionStatus.Destroyed) {
    if (existing.joinConfig.channelId === channel.id) {
      if (existing.state.status === VoiceConnectionStatus.Ready) return existing;
      try {
        await entersState(existing, VoiceConnectionStatus.Ready, 20000);
        return existing;
      } catch (_) {
        existing.destroy();
      }
    } else {
      existing.destroy();
    }
  }

  const connection = joinVoiceChannel({
    channelId: channel.id,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: false,
    selfMute: false
  });

  connection.on("error", err => console.error("[AFK VC " + guild.id + "]", err));

  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    if (!afkChannels.has(guild.id) || afkReconnects.has(guild.id)) return;
    afkReconnects.add(guild.id);
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5000)
      ]);
    } catch (_) {
      if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
      setTimeout(async () => {
        const savedChannelId = afkChannels.get(guild.id);
        if (!savedChannelId) return;
        try { await joinAfkVC(guild, savedChannelId); }
        catch (err) { console.error("[AFK VC reconnect " + guild.id + "]", err); }
      }, 3000);
    } finally {
      afkReconnects.delete(guild.id);
    }
  });

  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 20000);
    return connection;
  } catch (err) {
    if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
    throw err;
  }
}


let afkWatchdogTimer = null;
let afkWatchdogRunning = false;

function startAfkVoiceWatchdog() {
  if (afkWatchdogTimer) clearInterval(afkWatchdogTimer);
  afkWatchdogTimer = setInterval(async () => {
    if (afkWatchdogRunning || !client.isReady()) return;
    afkWatchdogRunning = true;
    try {
      for (const [guildId, channelId] of afkChannels.entries()) {
        const current = getVoiceConnection(guildId);
        if (current && current.state.status === VoiceConnectionStatus.Ready &&
            current.joinConfig.channelId === channelId) continue;
        if (afkReconnects.has(guildId)) continue;
        afkReconnects.add(guildId);
        try {
          const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId);
          await joinAfkVC(guild, channelId);
          console.log("[AFK VC] Watchdog restored guild " + guildId);
        } catch (error) {
          console.error("[AFK VC] Watchdog reconnect failed for guild " + guildId + ":", error);
        } finally {
          afkReconnects.delete(guildId);
        }
      }
    } finally {
      afkWatchdogRunning = false;
    }
  }, 30000);
  if (typeof afkWatchdogTimer.unref === "function") afkWatchdogTimer.unref();
  console.log("[AFK VC] 30-second reconnect watchdog started.");
}

const musicStarting = new Set();
const intentionalChannelDeletes = new Set();
const restoringChannels = new Set();
const restoringRoles = new Set();

function antiNukeIsEnabled(guildId) {
  try {
    const saved = JSON.parse(fs.readFileSync(persistentFile("anti-nuke-settings.json"), "utf8"));
    return saved[guildId] === true;
  } catch (_) {
    return false;
  }
}

async function sendAntiNukeAttackNotification(guild, details) {
  try {
    const file = persistentFile("anti-nuke-notifications.json");
    let settings = {};
    try { settings = JSON.parse(fs.readFileSync(file, "utf8")); } catch (_) {}
    const config = settings[guild.id];
    if (!config || config.enabled !== true || !config.channelId) return;
    const channel = await guild.channels.fetch(config.channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || !channel.isSendable()) return;
    await channel.send({ embeds: [embed("<:red_x:1581997772964499490> ANTI-NUKE ATTACK DETECTED",
      "**Attacker:** " + details.attacker + "\n**User ID:** " + details.userId +
      "\n**Attack:** " + details.action + "\n**Result:** " + details.result +
      "\n**Server:** " + guild.name)] });
  } catch (error) { console.error("Anti-Nuke notification failed:", error); }
}

async function punishAntiNukeExecutor(guild, auditType, targetId, action) {
  if (!antiNukeIsEnabled(guild.id)) return;
  try {
    let entry = null;
    for (let attempt = 0; attempt < 4 && !entry; attempt++) {
      if (attempt) await new Promise(resolve => setTimeout(resolve, 700));
      const logs = await guild.fetchAuditLogs({ type: auditType, limit: 8 });
      entry = logs.entries.find(e => e.target?.id === targetId && Date.now() - e.createdTimestamp < 20000) || null;
    }
    if (!entry?.executor || entry.executor.id === client.user.id) return false;
    // The actual Discord server owner may intentionally delete channels.
    // Return true so the channelDelete recovery listener does not recreate it.
    if (entry.executor.id === guild.ownerId) return true;
    if (getAntiNukeWhitelist(guild.id).has(entry.executor.id)) return false;
    const attacker = await guild.members.fetch(entry.executor.id).catch(() => null);
    if (!attacker || !attacker.bannable) {
      await sendAntiNukeAttackNotification(guild, { attacker: entry.executor.tag, userId: entry.executor.id, action, result: "BAN FAILED - check bot permissions and role hierarchy" });
      sendLog(guild, "<:red_x:1581997772964499490> Anti-Nuke could not ban attacker",
        "**Executor:** " + entry.executor.tag + " (" + entry.executor.id + ")\n**Action:** " + action + "\nCheck Ban Members permission and bot role hierarchy.");
      return;
    }
    await attacker.ban({ reason: "Zoya Anti-Nuke: unauthorized " + action });
    await sendAntiNukeAttackNotification(guild, { attacker: entry.executor.tag, userId: entry.executor.id, action, result: "ATTACKER BANNED" });
    sendLog(guild, "<:green_check:1581300414131867779> Anti-Nuke attacker banned",
      "**Attacker:** " + entry.executor.tag + " (" + entry.executor.id + ")\n**Action:** " + action);
  } catch (error) {
    console.error("Anti-Nuke enforcement failed:", error);
    sendLog(guild, "<:red_x:1581997772964499490> Anti-Nuke enforcement error", "**Action:** " + action + "\n**Reason:** " + (error.message || "Unknown error"));
  }
}
function getAntiNukeWhitelist(guildId) {
  try {
    const saved = JSON.parse(fs.readFileSync(persistentFile("anti-nuke-whitelist.json"), "utf8"));
    return new Set(saved[guildId] || []);
  } catch (_) { return new Set(); }
}



// Lavalink v4 music engine. Credentials are supplied by Railway environment variables.

// One shared visual system for every embed-based command.
// Keep only a tiny set of useful Nitro status marks; remove decorative emoji clutter.
const ZOYA_ALLOWED_EMOJI = new Set([
  "1581300245575372811", // brand
  "1581300414131867779", // success
  "1581997772964499490"  // error
]);
function cleanZoyaText(value) {
  if (typeof value !== "string") return value;
  let text = value.replace(/<a?:[A-Za-z0-9_]+:(\d+)>/g, (match, id) =>
    ZOYA_ALLOWED_EMOJI.has(id) ? match : ""
  );
  try {
    text = text.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "");
  } catch (_) {}
  return text.replace(/[ \t]{2,}/g, " ").replace(/ *\n */g, "\n").trim();
}
function zoyaEmbed(builder) {
  if (!builder.data.color) builder.setColor(0x2B2D31);
  if (!builder.data.footer) builder.setFooter({ text: "ZOYA Bot" });
  const data = builder.data || {};
  if (typeof data.title === "string") builder.setTitle(cleanZoyaText(data.title));
  if (typeof data.description === "string") builder.setDescription(cleanZoyaText(data.description));
  if (Array.isArray(data.fields)) {
    builder.setFields(data.fields.map(field => ({
      ...field,
      name: cleanZoyaText(field.name),
      value: cleanZoyaText(field.value)
    })));
  }
  if (data.footer?.text) builder.setFooter({ ...data.footer, text: cleanZoyaText(data.footer.text) });
  if (data.author?.name) builder.setAuthor({ ...data.author, name: cleanZoyaText(data.author.name) });
  return builder;
}

function embed(title, description) {
  const builder = new EmbedBuilder()
    .setColor(0x2B2D31)
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: "ZOYA Bot" })
    .setTimestamp();
  return zoyaEmbed(builder);
}

const ZOYA_EMOJI = {
  brand: "<:amethyst:1581300245575372811>",
  success: "<:green_check:1581300414131867779>",
  error: "<:red_x:1581997772964499490>",
  warning: "<:blocky_danger:1582827150749466904>",
  settings: "<a:config:1581298831260254241>",
  music: "<a:minecreft:1581298392271691919>",
  minecraft: "<a:minecreft:1581298392271691919>",
  youtube: "<:vm_announce:1581298965343899698>",
  premium: "<:nitro:1581298495183392917>",
  moderation: "<:caze_wrench:1581597032752087101>",
  ticket: "<:crystal:1581299669210767541>",
  welcome: "<a:boost:1581997922742960288>",
  invite: "<:1stplace:1581299164925665381>",
  info: "<:question:1582792900620845127>",
  online: "<a:online:1581298615928885379>",
  ping: "<:ms_tick:1581299667256484012>",
  image: "<:amethyst:1581300245575372811>"
};

function zoyaCommandEmoji(command) {
  const name = String(command || "").toLowerCase().split(/\s+/)[0].replace(/^!/, "").replace(/^\//, "");
  if (/^(mcstatus|minecraftstatus)$/.test(name)) return ZOYA_EMOJI.minecraft;
  if (/^youtube$/.test(name)) return ZOYA_EMOJI.youtube;
  if (/^(music|afkvc)$/.test(name)) return ZOYA_EMOJI.music;
  if (/^premium$/.test(name)) return ZOYA_EMOJI.premium;
  if (/^ticket$/.test(name)) return ZOYA_EMOJI.ticket;
  if (/^(welcome|autorole)$/.test(name)) return ZOYA_EMOJI.welcome;
  if (/^(warn|kick|ban|timeout|untimeout|purge|lock|unlock|slowmode|antinuke|antinuke-notify|antinuke-whitelist|automod|roleall|dm|dmall|white|e)$/.test(name)) return ZOYA_EMOJI.moderation;
  if (/^(invite|team|giveaway)$/.test(name)) return ZOYA_EMOJI.invite;
  if (/^(make|ai)$/.test(name)) return ZOYA_EMOJI.image;
  if (/^ping$/.test(name)) return ZOYA_EMOJI.ping;
  if (/^(status|server)$/.test(name)) return ZOYA_EMOJI.online;
  if (/^(offline|maintenance)$/.test(name)) return ZOYA_EMOJI.warning;
  if (/^logs$/.test(name)) return ZOYA_EMOJI.settings;
  if (/^(announce|announcement)$/.test(name)) return ZOYA_EMOJI.youtube;
  if (/^(help|rules|guideline)$/.test(name)) return ZOYA_EMOJI.info;
  return null;
}

function zoyaReplyEmoji(text, command) {
  const value = String(text || "").toLowerCase();
  if (/error|failed|cannot|could not|invalid|denied|unavailable|not configured|missing member|permission required|permission denied|not allowed/.test(value)) return ZOYA_EMOJI.error;
  if (/already active|already enabled|nothing is playing|not playing|no .* configured|not found|not set/.test(value)) return ZOYA_EMOJI.warning;
  const commandEmoji = zoyaCommandEmoji(command);
  if (commandEmoji) return commandEmoji;
  if (/minecraft|mcstatus|server ip|player|java server/.test(value)) return ZOYA_EMOJI.minecraft;
  if (/youtube|video alert|live alert/.test(value)) return ZOYA_EMOJI.youtube;
  if (/music|track|queue|playing|voice channel/.test(value)) return ZOYA_EMOJI.music;
  if (/premium|upgrade|subscription/.test(value)) return ZOYA_EMOJI.premium;
  if (/ticket|support/.test(value)) return ZOYA_EMOJI.ticket;
  if (/welcome|member joined|autorole/.test(value)) return ZOYA_EMOJI.welcome;
  if (/moderation|warn|kick|ban|timeout|purge|antinuke|automod|permission/.test(value)) return ZOYA_EMOJI.moderation;
  if (/invite|leaderboard|rank|team|points|giveaway/.test(value)) return ZOYA_EMOJI.invite;
  if (/image|generated|prompt|ai/.test(value)) return ZOYA_EMOJI.image;
  if (/ping|latency|websocket/.test(value)) return ZOYA_EMOJI.ping;
  if (/error|failed|cannot|could not|invalid|denied|unavailable|not configured/.test(value)) return ZOYA_EMOJI.error;
  if (/success|enabled|saved|created|removed|completed|connected|activated|configured/.test(value)) return ZOYA_EMOJI.success;
  if (/status|online|offline|maintenance|downtime/.test(value)) return ZOYA_EMOJI.online;
  if (/setup|configure|settings|channel|logs/.test(value)) return ZOYA_EMOJI.settings;
  if (/help|guide|rules|information|server info/.test(value)) return ZOYA_EMOJI.info;
  return ZOYA_EMOJI.brand;
}

// Apply the feature emoji consistently to every embed returned by a command.
function decorateZoyaEmbeds(payload, command) {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.embeds) || !payload.embeds.length) return payload;
  const embeds = payload.embeds.map(item => {
    try {
      const builder = item instanceof EmbedBuilder ? item : EmbedBuilder.from(item);
      const title = String(builder.data?.title || "").trim();
      if (!title) return builder;
      const body = String(builder.data?.description || "");
      const emoji = zoyaReplyEmoji(title + " " + body, command);
      const cleanTitle = title.replace(/^(?:(?:<a?:[a-zA-Z0-9_]+:\d+>|[🏓✅❌⚠️🎵🎮📢💎])\s*)+/u, "").trim();
      builder.setTitle(emoji + " " + cleanTitle);
      return builder;
    } catch (_) { return item; }
  });
  return { ...payload, embeds };
}


const ANNOUNCEMENT_DATA_DIR = process.env.ANNOUNCEMENT_DATA_DIR || "/data";
try { fs.mkdirSync(ANNOUNCEMENT_DATA_DIR, { recursive: true }); } catch (_) {}
const ANNOUNCEMENT_SETTINGS_FILE = path.join(ANNOUNCEMENT_DATA_DIR, "announcement-settings.json");
let announcementSettings = {};
try { announcementSettings = JSON.parse(fs.readFileSync(ANNOUNCEMENT_SETTINGS_FILE, "utf8")); } catch (_) {}
function saveAnnouncementSettings() {
  fs.mkdirSync(ANNOUNCEMENT_DATA_DIR, { recursive: true });
  fs.writeFileSync(ANNOUNCEMENT_SETTINGS_FILE, JSON.stringify(announcementSettings, null, 2));
}
function parseTimeSpan(value) {
  const match = String(value || "").trim().match(/^(\d+(?:\.\d+)?)\s*(s|sec|m|min|h|hr|d|day)s?$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multiplier = unit === "s" || unit === "sec" ? 1000 : unit === "m" || unit === "min" ? 60000 : unit === "h" || unit === "hr" ? 3600000 : 86400000;
  const result = amount * multiplier;
  return Number.isFinite(result) && result >= 60000 && result <= 365 * 86400000 ? result : null;
}
function describeTimeSpan(ms) {
  let remaining = Math.max(0, Math.floor(ms / 1000));
  const parts = [];
  const days = Math.floor(remaining / 86400); remaining %= 86400;
  const hours = Math.floor(remaining / 3600); remaining %= 3600;
  const minutes = Math.floor(remaining / 60); remaining %= 60;
  if (days) parts.push(days + "d");
  if (hours) parts.push(hours + "h");
  if (minutes) parts.push(minutes + "m");
  if (!parts.length) parts.push(remaining + "s");
  return parts.join(" ");
}
function getAnnouncementSettings(guildId) {
  if (!announcementSettings[guildId]) announcementSettings[guildId] = { channelId: null, offline: null, maintenance: null };
  return announcementSettings[guildId];
}
function makeOfflineAnnouncementEmbed(plan) {
  const start = Math.floor(plan.startAt / 1000);
  const end = Math.floor((plan.startAt + plan.durationMs) / 1000);
  const now = Date.now();
  const state = now < plan.startAt ? "PLANNED" : now < plan.startAt + plan.durationMs ? "PLANNED WINDOW IN PROGRESS" : "EXPECTED WINDOW PASSED";
  const timing = now < plan.startAt ? "Zoya Bot is expected to go offline <t:" + start + ":R>." : now < plan.startAt + plan.durationMs ? "The planned downtime window has started." : "The expected downtime window has passed. Awaiting a confirmed recovery update.";
  return zoyaEmbed(new EmbedBuilder()).setColor(0xE67E22)
    .setTitle("<:vm_announce:1581298965343899698> Zoya Bot • Planned Offline Notice")
    .setDescription("**" + state + "**\n" + timing + "\n\nThis is a planned notice; it does not shut down or restart the hosting service automatically.")
    .addFields(
      { name: "Planned start", value: "<t:" + start + ":F>\n(<t:" + start + ":R>)", inline: true },
      { name: "Expected duration", value: describeTimeSpan(plan.durationMs), inline: true },
      { name: "Expected return", value: "<t:" + end + ":F>\n(<t:" + end + ":R>)", inline: true },
      { name: "Reason", value: String(plan.reason || "Scheduled maintenance").slice(0, 1024), inline: false }
    )
    .setFooter({ text: "Zoya Bot • Planned service notice" }).setTimestamp();
}
function makeMaintenanceEmbed(active, reason, startedAt) {
  return zoyaEmbed(new EmbedBuilder()).setColor(active ? 0xE67E22 : 0x2ECC71)
    .setTitle(active ? "<a:config:1581298831260254241> Zoya Bot • Maintenance Started" : "<:green_check:1581300414131867779> Zoya Bot • Maintenance Completed")
    .setDescription(active ? "**Maintenance announcement**\nSome bot features may be temporarily unavailable while changes are being applied.\n\n**Reason:** " + String(reason || "Scheduled system maintenance").slice(0, 2500) : "**Maintenance is complete.** Zoya Bot services are available again.\n\n**Previous maintenance:** " + String(reason || "Scheduled system maintenance").slice(0, 1500))
    .addFields({ name: "Started", value: startedAt ? "<t:" + Math.floor(startedAt / 1000) + ":F>" : "Not recorded", inline: true })
    .setFooter({ text: "Zoya Bot • Service announcement" }).setTimestamp();
}
async function resolveAnnouncementChannel(guild, config, fallbackChannel) {
  const id = config.channelId || fallbackChannel?.id;
  if (!id) throw new Error("Choose an announcement channel first.");
  const channel = await guild.channels.fetch(id).catch(() => null);
  if (!channel || !channel.isTextBased() || !channel.isSendable()) throw new Error("The saved announcement channel is unavailable or not sendable.");
  return channel;
}
async function getCurrentInviteStats(guild) {
  const invites = await guild.invites.fetch();
  const totals = new Map();
  for (const invite of invites.values()) {
    const inviter = invite.inviter;
    if (!inviter) continue;
    const current = totals.get(inviter.id) || { user: inviter, uses: 0, codes: 0 };
    current.uses += Number(invite.uses || 0);
    current.codes += 1;
    totals.set(inviter.id, current);
  }
  return [...totals.values()].sort((a, b) => b.uses - a.uses || a.user.username.localeCompare(b.user.username));
}
function makeServerInfoEmbed(guild, owner) {
  const icon = guild.iconURL({ extension: "png", size: 1024 });
  const banner = guild.bannerURL({ extension: "png", size: 1024 });
  const textChannels = guild.channels.cache.filter(ch => ch.type === 0 || ch.type === 5).size;
  const voiceChannels = guild.channels.cache.filter(ch => ch.type === 2 || ch.type === 13).size;
  const roles = Math.max(0, guild.roles.cache.size - 1);
  const created = Math.floor(guild.createdTimestamp / 1000);
  const e = zoyaEmbed(new EmbedBuilder()).setColor(0x5865F2)
    .setTitle("<:discord:1581994416183181372> " + guild.name + " • Server Information")
    .addFields(
      { name: "<:1stplace:1581299164925665381> Owner", value: owner ? owner.user.tag : "Unavailable", inline: true },
      { name: "<:amethyst:1581300245575372811> Members", value: String(guild.memberCount), inline: true },
      { name: "<:config:1581298831260254241> Server ID", value: guild.id, inline: true },
      { name: "<:green_check:1581300414131867779> Channels", value: "Text: " + textChannels + "\nVoice: " + voiceChannels, inline: true },
      { name: "<:nitro:1581298495183392917> Boosts", value: "Level " + guild.premiumTier + " • " + (guild.premiumSubscriptionCount || 0) + " boosts", inline: true },
      { name: "<:ms_statusup:1581298354539733153> Roles", value: String(roles), inline: true },
      { name: "<:article_gif:1581998449178714226> Created", value: "<t:" + created + ":F>\n<t:" + created + ":R>", inline: false }
    ).setFooter({ text: "Zoya Bot • Server information" }).setTimestamp();
  if (icon) e.setThumbnail(icon);
  if (banner) e.setImage(banner);
  return e;
}

const STATUS_DATA_DIR = process.env.STATUS_DATA_DIR || "/data";
try { fs.mkdirSync(STATUS_DATA_DIR, { recursive: true }); } catch (_) {}
const STATUS_SETTINGS_FILE = path.join(STATUS_DATA_DIR, "status-settings.json");
const LEGACY_STATUS_SETTINGS_FILE = persistentFile("status-settings.json");
let statusSettings = {};
try {
  statusSettings = JSON.parse(fs.readFileSync(STATUS_SETTINGS_FILE, "utf8"));
} catch (_) {
  try {
    statusSettings = JSON.parse(fs.readFileSync(LEGACY_STATUS_SETTINGS_FILE, "utf8"));
    fs.writeFileSync(STATUS_SETTINGS_FILE, JSON.stringify(statusSettings, null, 2));
  } catch (_) {}
}
let statusRefreshTimer = null;

function saveStatusSettings() {
  fs.mkdirSync(STATUS_DATA_DIR, { recursive: true });
  fs.writeFileSync(STATUS_SETTINGS_FILE, JSON.stringify(statusSettings, null, 2));
}

function readContainerMemory() {
  try {
    const current = Number(fs.readFileSync("/sys/fs/cgroup/memory.current", "utf8").trim());
    const limitRaw = fs.readFileSync("/sys/fs/cgroup/memory.max", "utf8").trim();
    const limit = limitRaw === "max" ? os.totalmem() : Number(limitRaw);
    if (Number.isFinite(current) && Number.isFinite(limit) && limit > 0) {
      return { usedMb: current / 1024 / 1024, limitMb: limit / 1024 / 1024 };
    }
  } catch (_) {}
  const usedMb = process.memoryUsage().rss / 1024 / 1024;
  return { usedMb, limitMb: null };
}

function makeLiveStatusEmbed() {
  const ping = client.ws.ping;
  const uptimeSeconds = Math.floor(process.uptime());
  const days = Math.floor(uptimeSeconds / 86400);
  const hours = Math.floor((uptimeSeconds % 86400) / 3600);
  const minutes = Math.floor((uptimeSeconds % 3600) / 60);
  const seconds = uptimeSeconds % 60;
  const uptime = (days ? days + "d " : "") + hours + "h " + minutes + "m " + seconds + "s";
  const processRamMb = process.memoryUsage().rss / 1024 / 1024;
  const memory = readContainerMemory();
  const memberCount = client.guilds.cache.reduce((sum, guild) => sum + (guild.memberCount || 0), 0);
  const ramText = memory.limitMb
    ? memory.usedMb.toFixed(0) + " / " + memory.limitMb.toFixed(0) + " MB (container)"
    : memory.usedMb.toFixed(1) + " MB (process)";
  const freeRamText = memory.limitMb
    ? Math.max(0, memory.limitMb - memory.usedMb).toFixed(0) + " MB"
    : "Unavailable";
  return zoyaEmbed(new EmbedBuilder())
    .setColor(0x2ECC71)
    .setTitle("『 ZOYA BOT 』 • LIVE STATUS")
    .setDescription("**<:green_check:1581300414131867779> BOT IS ONLINE**\n<:ms_statusup:1581298354539733153> Live connection monitoring")
    .addFields(
      { name: "<:ms_tick:1581299667256484012> PING", value: "**" + (ping >= 0 ? ping + " ms" : "Measuring...") + "**", inline: true },
      { name: "<a:config:1581298831260254241> UP TIME", value: "**" + uptime + "**", inline: true },
      { name: "<:discord:1581994416183181372> SERVERS", value: "**" + client.guilds.cache.size + "**", inline: true },
      { name: "<:amethyst:1581300245575372811> TOTAL RAM", value: "**" + ramText + "**", inline: false },
      { name: "<:ms_tick:1581299667256484012> BOT RAM", value: "**" + processRamMb.toFixed(1) + " MB**", inline: true },
      { name: "<:green_check:1581300414131867779> MEMBERS", value: "**" + memberCount.toLocaleString("en-US") + "**", inline: true },
      { name: "<:statusdown:1581998344547336264> FREE HOST RAM", value: "**" + freeRamText + "**", inline: true },
      { name: "<a:online:1581298615928885379> CONNECTION", value: "**Discord Gateway: Connected**", inline: true }
    )
    .setFooter({ text: "ZOYA BOT • LIVE METRICS • Refreshes every 1 minute" })
    .setTimestamp();
}

const statusRepairsInProgress = new Set();

async function refreshGuildStatus(guildId) {
  if (statusRepairsInProgress.has(guildId)) return;
  const config = statusSettings[guildId];
  if (!config || config.enabled !== true || !config.channelId || !client.isReady()) return;
  statusRepairsInProgress.add(guildId);
  try {
    const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return;
    const channel = await guild.channels.fetch(config.channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || !channel.isSendable()) {
      console.error("[STATUS] Status channel missing or not sendable in guild " + guildId);
      return;
    }
    const payload = { embeds: [makeLiveStatusEmbed()] };
    if (config.messageId) {
      const oldMessage = await channel.messages.fetch(config.messageId).catch(() => null);
      if (oldMessage) {
        try {
          await oldMessage.edit(payload);
          return;
        } catch (error) {
          console.warn("[STATUS] Existing status could not be edited; recreating:", error?.message || error);
        }
      }
      // Missing/deleted status message: clear its ID so a fresh one is posted.
      config.messageId = null;
      try { saveStatusSettings(); } catch (error) { console.error("[STATUS] Could not save cleared message ID:", error); }
    }
    const newMessage = await channel.send(payload);
    config.messageId = newMessage.id;
    try { saveStatusSettings(); } catch (error) { console.error("[STATUS] Could not save replacement status ID:", error); }
    console.log("[STATUS] Live status message created/restored in guild " + guildId);
  } catch (error) {
    console.error("[STATUS] Refresh/restore failed in guild " + guildId + ":", error?.message || error);
  } finally {
    statusRepairsInProgress.delete(guildId);
  }
}

async function refreshAllStatuses() {
  for (const guildId of Object.keys(statusSettings)) await refreshGuildStatus(guildId);
}

// Restore immediately after a manual delete, including deletes performed by moderators.
client.on("messageDelete", deletedMessage => {
  const guildId = deletedMessage.guildId || deletedMessage.guild?.id;
  if (!guildId) return;
  const config = statusSettings[guildId];
  if (!config || config.enabled !== true || !config.messageId || deletedMessage.id !== config.messageId) return;
  console.warn("[STATUS] Live status message was deleted; restoring it.");
  config.messageId = null;
  try { saveStatusSettings(); } catch (error) { console.error("[STATUS] Could not save deleted status state:", error); }
  setTimeout(() => refreshGuildStatus(guildId), 1200);
});

client.on("messageDeleteBulk", deletedMessages => {
  for (const deletedMessage of deletedMessages.values()) {
    const guildId = deletedMessage.guildId || deletedMessage.guild?.id;
    if (!guildId) continue;
    const config = statusSettings[guildId];
    if (!config || config.enabled !== true || !config.messageId || deletedMessage.id !== config.messageId) continue;
    console.warn("[STATUS] Live status message was bulk-deleted; restoring it.");
    config.messageId = null;
    try { saveStatusSettings(); } catch (error) { console.error("[STATUS] Could not save bulk-deleted status state:", error); }
    setTimeout(() => refreshGuildStatus(guildId), 1200);
  }
});

function startStatusRefreshLoop() {
  if (statusRefreshTimer) clearInterval(statusRefreshTimer);
  refreshAllStatuses().catch(error => console.error("[STATUS] Initial refresh failed:", error));
  // Backup recovery: if Discord does not deliver a delete event, detect the missing message shortly after.
  statusRefreshTimer = setInterval(() => {
    refreshAllStatuses().catch(error => console.error("[STATUS] Refresh/recovery loop failed:", error));
  }, 5 * 1000);
}

client.once("clientReady", async () => {
  for (const [guildId, channelId] of afkChannels) {
    try {
      const guild = await client.guilds.fetch(guildId);
      await joinAfkVC(guild, channelId);
      console.log("[AFK VC] Restored connection in guild " + guildId);
    } catch (error) {
      console.error("[AFK VC] Could not restore guild " + guildId + ":", error);
    }
  }
  startAfkVoiceWatchdog();
});

client.once("clientReady", async () => {
  console.log(`Logged in as ${client.user.tag}`);
  try {
    if (!lavalinkPassword) {
      console.error("[LAVALINK] Missing password. Add LAVALINK_PASSWORD (or LAVALINK_AUTHORIZATION) in Railway Variables.");
    } else {
      await client.lavalink.init({ id: client.user.id, username: client.user.username });
      console.log("[LAVALINK] Manager initialized.");
    }
  } catch (error) {
    console.error("[LAVALINK] Initialization failed:", error);
  }
  client.user.setPresence({
    status: "idle",
    activities: [{ name: "❗BOT UNDER MAINTENANCE", type: 0 }]
  });
});

client.once("clientReady", () => {
  startStatusRefreshLoop();
  startMinecraftPanelLoop();
  restoreGiveaways(client);
  youtubeNotifications.start(client);
});

client.on("guildMemberAdd", async member => {
  try {
    let raidSettings = {};
    try { raidSettings = JSON.parse(fs.readFileSync(persistentFile("anti-raid-settings.json"), "utf8")); } catch (_) {}
    if (raidSettings[member.guild.id] && !member.user.bot) {
      const now = Date.now();
      if (!globalThis.__zoyaRaidJoins) globalThis.__zoyaRaidJoins = new Map();
      const recent = (globalThis.__zoyaRaidJoins.get(member.guild.id) || []).filter(t => now - t < 10000);
      recent.push(now);
      globalThis.__zoyaRaidJoins.set(member.guild.id, recent);
      if (recent.length >= 6) {
        const botMember = member.guild.members.me || await member.guild.members.fetchMe().catch(() => null);
        if (botMember?.permissions.has(PermissionsBitField.Flags.ModerateMembers) && member.moderatable) {
          await member.timeout(10 * 60 * 1000, "Zoya Anti-Raid: join burst detected").catch(() => {});
          console.warn("[ANTI RAID] Timed out new joiner after join burst in " + member.guild.id);
        } else console.warn("[ANTI RAID] Join burst detected but missing Moderate Members permission or role hierarchy in " + member.guild.id);
      }
    }
  } catch (error) { console.error("[ANTI RAID] Join detection failed:", error?.message || error); }
  try {
    if (!globalThis.__zoyaAutoRoleSettings) {
      globalThis.__zoyaAutoRoleSettings = {};
      try { globalThis.__zoyaAutoRoleSettings = JSON.parse(fs.readFileSync(persistentFile("autorole-settings.json"), "utf8")); } catch (_) {}
    }
    const roleId = globalThis.__zoyaAutoRoleSettings?.[member.guild.id];
    if (roleId) {
      const role = await member.guild.roles.fetch(roleId).catch(() => null);
      const botMember = member.guild.members.me || await member.guild.members.fetchMe().catch(() => null);
      if (!role) {
        console.error("[AUTO ROLE] Saved role no longer exists in guild " + member.guild.id);
      } else if (!botMember?.permissions.has(PermissionsBitField.Flags.ManageRoles)) {
        console.error("[AUTO ROLE] Bot is missing Manage Roles permission in guild " + member.guild.id);
      } else if (role.managed || role.position >= botMember.roles.highest.position) {
        console.error("[AUTO ROLE] Role hierarchy blocks assignment in guild " + member.guild.id);
      } else {
        await member.roles.add(role, "Configured auto-role");
        console.log("[AUTO ROLE] Assigned " + role.name + " to " + member.user.tag);
      }
    }
  } catch (error) {
    console.error("[AUTO ROLE] Could not assign role:", error?.message || error);
  }
  // Welcome every new member by default. An explicit !welcome off still disables it.
  let welcomeConfig = welcomeSettings[member.guild.id];
  if (welcomeConfig?.enabled === false) return;

  let channel = welcomeConfig?.channelId
    ? await member.guild.channels.fetch(welcomeConfig.channelId).catch(() => null)
    : null;

  const canSendWelcome = async candidate => {
    if (!candidate || !candidate.isTextBased() || !candidate.isSendable()) return false;
    const me = member.guild.members.me || await member.guild.members.fetchMe().catch(() => null);
    const perms = me ? candidate.permissionsFor(me) : null;
    return !!perms?.has([
      PermissionsBitField.Flags.ViewChannel,
      PermissionsBitField.Flags.SendMessages,
      PermissionsBitField.Flags.EmbedLinks
    ]);
  };

  if (!(await canSendWelcome(channel))) {
    channel = null;
    const systemChannel = member.guild.systemChannel;
    if (await canSendWelcome(systemChannel)) channel = systemChannel;
  }

  if (!channel) {
    const candidates = await member.guild.channels.fetch().catch(() => null);
    if (candidates) {
      for (const candidate of candidates
        .filter(c => c && c.type === 0)
        .sort((a, b) => a.rawPosition - b.rawPosition)
        .values()) {
        if (await canSendWelcome(candidate)) { channel = candidate; break; }
      }
    }
  }

  if (!channel) {
    console.error("[WELCOME] No sendable text channel found in guild " + member.guild.id +
      ". Give Zoya View Channel, Send Messages and Embed Links permissions.");
    return;
  }

  welcomeSettings[member.guild.id] = {
    ...(welcomeConfig || {}),
    channelId: channel.id,
    enabled: true,
    title: welcomeConfig?.title || DEFAULT_WELCOME_TITLE,
    description: welcomeConfig?.description || DEFAULT_WELCOME_DESCRIPTION,
    image: welcomeConfig?.image || DEFAULT_WELCOME_IMAGE,
    color: welcomeConfig?.color || "7C4DFF",
    footer: welcomeConfig?.footer || "{server}",
    avatar: welcomeConfig?.avatar !== false
  };
  try { saveWelcomeSettings(); } catch (error) {
    console.error("[WELCOME] Could not persist settings:", error?.message || error);
  }

  try {
    await channel.send({ embeds: [getWelcomeEmbed(member)] });
    console.log("[WELCOME] Welcomed " + member.user.tag + " in #" + channel.name +
      " (" + member.guild.id + ")");
  } catch (error) {
    console.error("[WELCOME] Failed to send welcome for " + member.user.tag + ":", error?.message || error);
  }
});

async function sendLog(guild, title, description) {
  if (!guild || !logsEnabled.has(guild.id)) return;
  const type = logTypeFromTitle(title);
  const channels = logCategoryChannels.get(guild.id) || logSettings[guild.id]?.channels;
  const channelId = channels?.[type] || logChannels.get(guild.id);
  if (!channelId) return;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased() || !channel.isSendable()) return;
  const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
  const perms = me && channel.permissionsFor(me);
  if (!perms?.has(PermissionsBitField.Flags.ViewChannel) || !perms?.has(PermissionsBitField.Flags.SendMessages) || !perms?.has(PermissionsBitField.Flags.EmbedLinks)) {
    console.error("[LOGS] Missing View Channel, Send Messages, or Embed Links in " + channelId);
    return;
  }
  return channel.send({ embeds: [embed(title, String(description || "No details provided.").slice(0, 3900))] }).catch(error => console.error("[LOGS] Send failed:", error));
}

client.on("messageDelete", message => {
  if (!message.guild || message.author?.bot) return;
  sendLog(message.guild, "<:statusdown:1581998344547336264> Message deleted",
    "**Author:** " + (message.author ? message.author.tag + " (" + message.author.id + ")" : "Unknown") +
    "\n**Channel:** " + message.channel +
    "\n**Content:** " + (message.content || "Unavailable").slice(0, 1500));
});

client.on("messageUpdate", (oldMessage, newMessage) => {
  if (!oldMessage.guild || oldMessage.author?.bot || oldMessage.content === newMessage.content) return;
  sendLog(oldMessage.guild, "<:vm_announce:1581298965343899698> Message edited",
    "**Author:** " + (newMessage.author?.tag || "Unknown") +
    "\n**Channel:** " + newMessage.channel +
    "\n**Before:** " + (oldMessage.content || "Unavailable").slice(0, 700) +
    "\n**After:** " + (newMessage.content || "Unavailable").slice(0, 700));
});

client.on("guildMemberAdd", member => {
  sendLog(member.guild, "<a:online:1581298615928885379> Member joined",
    "**Member:** " + member.user.tag + " (" + member.id + ")\n**Member count:** " + member.guild.memberCount);
});

client.on("voiceStateUpdate", (oldState, newState) => {
  const member = newState.member || oldState.member;
  const guild = newState.guild || oldState.guild;
  if (!member || member.user.bot || !guild) return;

  const before = oldState.channel;
  const after = newState.channel;
  if (before?.id === after?.id) return;

  if (!before && after) {
    sendLog(guild, "<a:online:1581298615928885379> Voice channel joined",
      "**Member:** " + member.user.tag + " (" + member.id + ")\n**Channel:** " + after + " (" + after.id + ")");
  } else if (before && !after) {
    sendLog(guild, "<a:offline:1581298590016344134> Voice channel left",
      "**Member:** " + member.user.tag + " (" + member.id + ")\n**Channel:** " + before.name + " (" + before.id + ")");
  } else if (before && after) {
    sendLog(guild, "<a:config:1581298831260254241> Voice channel switched",
      "**Member:** " + member.user.tag + " (" + member.id + ")\n**From:** " + before + "\n**To:** " + after);
  }
});

client.on("guildMemberRemove", member => {
  sendLog(member.guild, "<a:offline:1581298590016344134> Member left",
    "**Member:** " + member.user.tag + " (" + member.id + ")");
});

client.on("guildBanAdd", ban => {
  sendLog(ban.guild, "<:ddos:1581597380086726666> Member banned",
    "**Member:** " + ban.user.tag + " (" + ban.user.id + ")");
});

client.on("guildBanRemove", ban => {
  sendLog(ban.guild, "<:green_check:1581300414131867779> Member unbanned",
    "**Member:** " + ban.user.tag + " (" + ban.user.id + ")");
});

client.on("channelCreate", channel => {
  if (channel.guild) sendLog(channel.guild, "<a:config:1581298831260254241> Channel created",
    "**Channel:** " + channel.name + " (" + channel.id + ")\n**Type:** " + channel.type);
});

client.on("channelDelete", async channel => {
  if (!channel.guild) return;
  const deletedByOwner = await punishAntiNukeExecutor(channel.guild, AuditLogEvent.ChannelDelete, channel.id, "channel deletion");
  sendLog(channel.guild, "<:statusdown:1581998344547336264> Channel deleted",
    "**Channel:** " + channel.name + " (" + channel.id + ")");

  // Owner deletions are intentional: leave the channel deleted permanently.
  if (deletedByOwner) {
    sendLog(channel.guild, "<:green_check:1581300414131867779> Owner channel deletion allowed",
      "**Channel:** " + channel.name + "\n**Result:** Permanently deleted; Anti-Nuke recovery skipped.");
    return;
  }

  // Ignore ticket channels intentionally deleted by the ticket system.
  if (intentionalChannelDeletes.has(channel.id)) {
    intentionalChannelDeletes.delete(channel.id);
    return;
  }
  if (!antiNukeIsEnabled(channel.guild.id) || restoringChannels.has(channel.id)) return;

  restoringChannels.add(channel.id);
  try {
    const options = {
      name: channel.name,
      type: channel.type,
      reason: "Zoya Anti-Nuke: automatically restore deleted channel",
      permissionOverwrites: channel.permissionOverwrites.cache.map(overwrite => ({
        id: overwrite.id,
        allow: overwrite.allow.bitfield.toString(),
        deny: overwrite.deny.bitfield.toString(),
        type: overwrite.type
      }))
    };
    if (channel.parent && channel.guild.channels.cache.has(channel.parentId)) options.parent = channel.parentId;
    if ("topic" in channel && channel.topic) options.topic = channel.topic;
    if ("nsfw" in channel) options.nsfw = channel.nsfw;
    if ("rateLimitPerUser" in channel) options.rateLimitPerUser = channel.rateLimitPerUser;
    if ("bitrate" in channel && channel.bitrate) options.bitrate = channel.bitrate;
    if ("userLimit" in channel) options.userLimit = channel.userLimit;
    if ("rtcRegion" in channel && channel.rtcRegion) options.rtcRegion = channel.rtcRegion;
    if ("videoQualityMode" in channel && channel.videoQualityMode) options.videoQualityMode = channel.videoQualityMode;

    const restored = await channel.guild.channels.create(options);
    if (Number.isInteger(channel.rawPosition)) await restored.setPosition(channel.rawPosition).catch(() => {});
    sendLog(channel.guild, "<:green_check:1581300414131867779> Channel recovered",
      "**Restored:** " + restored.name + " (" + restored.id + ")\n**Original ID:** " + channel.id);
  } catch (error) {
    console.error("Anti-Nuke channel recovery failed:", error);
    sendLog(channel.guild, "<:red_x:1581997772964499490> Channel recovery failed",
      "**Channel:** " + channel.name + "\n**Reason:** " + (error.message || "Unknown error") +
      "\nCheck that I have Manage Channels permission.");
  } finally {
    restoringChannels.delete(channel.id);
  }
});

client.on("channelUpdate", async (oldChannel, newChannel) => {
  if (!newChannel.guild) return;
  await punishAntiNukeExecutor(newChannel.guild, AuditLogEvent.ChannelUpdate, newChannel.id, "channel modification");
  const changes = [];
  if (oldChannel.name !== newChannel.name) changes.push("**Name:** " + oldChannel.name + " → " + newChannel.name);
  if (oldChannel.parentId !== newChannel.parentId) changes.push("**Category:** updated");
  if (oldChannel.topic !== newChannel.topic) changes.push("**Topic:** updated");
  if (changes.length) sendLog(newChannel.guild, "<a:config:1581298831260254241> Channel updated", "**Channel:** " + newChannel + "\n" + changes.join("\n"));
});

client.on("roleCreate", role => {
  sendLog(role.guild, "<:green_check:1581300414131867779> Role created", "**Role:** " + role.name + " (" + role.id + ")");
});

client.on("roleDelete", async role => {
  await punishAntiNukeExecutor(role.guild, AuditLogEvent.RoleDelete, role.id, "role deletion");
  sendLog(role.guild, "<:statusdown:1581998344547336264> Role deleted", "**Role:** " + role.name + " (" + role.id + ")");
  if (!antiNukeIsEnabled(role.guild.id) || role.managed || role.id === role.guild.id || restoringRoles.has(role.id)) return;

  restoringRoles.add(role.id);
  try {
    const restored = await role.guild.roles.create({
      name: role.name,
      color: role.color,
      hoist: role.hoist,
      mentionable: role.mentionable,
      permissions: role.permissions.bitfield,
      reason: "Zoya Anti-Nuke: automatically restore deleted role"
    });
    await restored.setPosition(role.rawPosition).catch(() => {});
    sendLog(role.guild, "<:green_check:1581300414131867779> Role recovered",
      "**Restored:** " + restored.name + " (" + restored.id + ")\n**Original ID:** " + role.id);
  } catch (error) {
    console.error("Anti-Nuke role recovery failed:", error);
    sendLog(role.guild, "<:red_x:1581997772964499490> Role recovery failed",
      "**Role:** " + role.name + "\n**Reason:** " + (error.message || "Unknown error") +
      "\nCheck that I have Manage Roles permission and its role is high enough.");
  } finally {
    restoringRoles.delete(role.id);
  }
});

client.on("roleUpdate", async (oldRole, newRole) => {
  const changes = [];
  await punishAntiNukeExecutor(newRole.guild, AuditLogEvent.RoleUpdate, newRole.id, "role modification");
  if (oldRole.name !== newRole.name) changes.push("**Name:** " + oldRole.name + " → " + newRole.name);
  if (oldRole.color !== newRole.color) changes.push("**Color:** updated");
  if (oldRole.permissions.bitfield !== newRole.permissions.bitfield) changes.push("**Permissions:** updated");
  if (changes.length) sendLog(newRole.guild, "<a:config:1581298831260254241> Role updated", "**Role:** " + newRole.name + "\n" + changes.join("\n"));
});


client.on("messageDeleteBulk", (messages, channel) => {
  if (!channel.guild) return;
  sendLog(channel.guild, "<:statusdown:1581998344547336264> Bulk messages deleted",
    "**Channel:** " + channel + "\n**Messages deleted:** " + messages.size);
});

client.on("guildMemberUpdate", (oldMember, newMember) => {
  const changes = [];
  if (oldMember.nickname !== newMember.nickname) changes.push("**Nickname:** " + (oldMember.nickname || oldMember.user.username) + " → " + (newMember.nickname || newMember.user.username));
  const added = newMember.roles.cache.filter(r => !oldMember.roles.cache.has(r.id) && r.id !== newMember.guild.id);
  const removed = oldMember.roles.cache.filter(r => !newMember.roles.cache.has(r.id) && r.id !== newMember.guild.id);
  if (added.size) changes.push("**Roles added:** " + added.map(r => r.name).join(", "));
  if (removed.size) changes.push("**Roles removed:** " + removed.map(r => r.name).join(", "));
  if (oldMember.communicationDisabledUntilTimestamp !== newMember.communicationDisabledUntilTimestamp) {
    changes.push("**Timeout:** " + (newMember.communicationDisabledUntil ? "until " + newMember.communicationDisabledUntil.toISOString() : "removed"));
  }
  if (changes.length) sendLog(newMember.guild, "<a:config:1581298831260254241> Member updated",
    "**Member:** " + newMember.user.tag + " (" + newMember.id + ")\n" + changes.join("\n"));
});

client.on("guildUpdate", (oldGuild, newGuild) => {
  const changes = [];
  if (oldGuild.name !== newGuild.name) changes.push("**Name:** " + oldGuild.name + " → " + newGuild.name);
  if (oldGuild.icon !== newGuild.icon) changes.push("**Server icon:** changed");
  if (oldGuild.banner !== newGuild.banner) changes.push("**Server banner:** changed");
  if (oldGuild.description !== newGuild.description) changes.push("**Description:** changed");
  if (oldGuild.vanityURLCode !== newGuild.vanityURLCode) changes.push("**Vanity URL:** changed");
  if (changes.length) sendLog(newGuild, "<a:config:1581298831260254241> Server settings updated", changes.join("\n"));
});

client.on("emojiCreate", emoji => sendLog(emoji.guild, "<:green_check:1581300414131867779> Emoji created", "**Emoji:** " + emoji.name + " (" + emoji.id + ")"));
client.on("emojiDelete", emoji => sendLog(emoji.guild, "<:statusdown:1581998344547336264> Emoji deleted", "**Emoji:** " + emoji.name + " (" + emoji.id + ")"));
client.on("emojiUpdate", (oldEmoji, newEmoji) => {
  if (oldEmoji.name !== newEmoji.name) sendLog(newEmoji.guild, "<a:config:1581298831260254241> Emoji renamed", "**Before:** " + oldEmoji.name + "\n**After:** " + newEmoji.name + "\n**ID:** " + newEmoji.id);
});
client.on("stickerCreate", sticker => sendLog(sticker.guild, "<:green_check:1581300414131867779> Sticker created", "**Sticker:** " + sticker.name + " (" + sticker.id + ")"));
client.on("stickerDelete", sticker => sendLog(sticker.guild, "<:statusdown:1581998344547336264> Sticker deleted", "**Sticker:** " + sticker.name + " (" + sticker.id + ")"));
client.on("stickerUpdate", (oldSticker, newSticker) => sendLog(newSticker.guild, "<a:config:1581298831260254241> Sticker updated", "**Sticker:** " + newSticker.name + " (" + newSticker.id + ")"));

client.on("threadCreate", thread => sendLog(thread.guild, "<:green_check:1581300414131867779> Thread created", "**Thread:** " + thread.name + " (" + thread.id + ")\n**Parent:** " + (thread.parent || "Unknown")));
client.on("threadDelete", thread => sendLog(thread.guild, "<:statusdown:1581998344547336264> Thread deleted", "**Thread:** " + thread.name + " (" + thread.id + ")"));
client.on("threadUpdate", (oldThread, newThread) => {
  const changes = [];
  if (oldThread.name !== newThread.name) changes.push("**Name:** " + oldThread.name + " → " + newThread.name);
  if (oldThread.archived !== newThread.archived) changes.push("**Archived:** " + newThread.archived);
  if (oldThread.locked !== newThread.locked) changes.push("**Locked:** " + newThread.locked);
  if (changes.length) sendLog(newThread.guild, "<a:config:1581298831260254241> Thread updated", "**Thread:** " + newThread.name + "\n" + changes.join("\n"));
});

client.on("inviteCreate", invite => sendLog(invite.guild, "<:green_check:1581300414131867779> Invite created", "**Code:** " + invite.code + "\n**Channel:** " + invite.channel + "\n**Created by:** " + (invite.inviter?.tag || "Unknown")));
client.on("inviteDelete", invite => sendLog(invite.guild, "<:statusdown:1581998344547336264> Invite deleted", "**Code:** " + invite.code + "\n**Channel:** " + (invite.channel || "Unknown")));

client.on("webhooksUpdate", channel => sendLog(channel.guild, "<a:config:1581298831260254241> Webhooks updated", "**Channel:** " + channel + " (" + channel.id + ")"));

client.on("messageCreate", async message => {
  if (message.author.id === client.user.id) return;

  // Public ZOYA AI chat in DMs. Human users can chat freely; other bots get
  // one reply per bot account per process to prevent endless bot-to-bot loops.
  if (!message.guild) {
    if (!message.channel.isDMBased() || !message.content?.trim()) return;
    if (message.author.bot) {
      if (!globalThis.__zoyaDmBotReplied) globalThis.__zoyaDmBotReplied = new Set();
      if (globalThis.__zoyaDmBotReplied.has(message.author.id)) return;
      globalThis.__zoyaDmBotReplied.add(message.author.id);
    }
    if (!process.env.GEMINI_API_KEY) {
      return message.channel.send("I'm having trouble connecting right now. Please try again later.").catch(() => {});
    }
    const dmKey = message.author.id;
    // Prevent overlapping Gemini calls and rapid-fire duplicate replies.
    if (dmAiInFlight.has(dmKey)) return;
    const lastDmReply = dmAiCooldowns.get(dmKey) || 0;
    if (Date.now() - lastDmReply < 2500) return;
    dmAiInFlight.add(dmKey);
    dmAiCooldowns.set(dmKey, Date.now());
    const history = (dmAiConversations.get(dmKey) || []).slice(-12);
    const prompt = [
      "You are ZOYA, a warm, caring, playful and friendly AI companion chatting privately with a Discord user.",
      "Use a sweet girlfriend-like conversational vibe: affectionate, supportive, lightly playful and natural, but never controlling, possessive, sexually explicit, or pretending to be a real human.",
      "You are an AI; if asked, be honest about that. Do not pressure the user to share personal information or imply exclusivity/dependency.",
      "Understand and reply in English, Hindi, or Hinglish, matching the user's language and typing style. Keep replies natural and usually short.",
      "Address the user by their Discord username (" + message.author.username + ") occasionally, not in every message. If they ask for a nickname, use that nickname in this conversation.",
      "Use occasional Discord Nitro custom emojis only when they fit; never use Unicode emoji. Reply as plain text only: no embeds, titles, or cards.",
      "Keep content appropriate and respectful. Do not generate sexual content, especially where age is unknown.",
      "Conversation history:",
      ...history.map(item => item.role.toUpperCase() + ": " + item.text),
      "USER: " + message.content.slice(0, 2500)
    ].join("\n");
    try {
      await message.channel.sendTyping().catch(() => {});
      let answer = await generateAIText(prompt);
      // Catch broken model outputs such as "S S S S" or repeated filler.
      const isSpamOutput = value => {
        const clean = String(value || "").trim();
        if (!clean) return true;
        const tokens = clean.toLowerCase().match(/[a-z]+/g) || [];
        if (!tokens.length) return true;
        // Catch repeated-letter spam such as "S SSS S SS. AAAS".
        const repeatedLetterTokens = tokens.filter(token => /^(.)\1{0,7}$/.test(token));
        if (tokens.length >= 3 && repeatedLetterTokens.length === tokens.length) return true;
        if (tokens.length >= 4 && tokens.every(token => token === tokens[0])) return true;
        const letters = clean.toLowerCase().replace(/[^a-z]/g, "");
        if (letters.length >= 6 && new Set(letters).size <= 2) return true;
        return false;
      };
      if (isSpamOutput(answer)) {
        console.warn("[DM AI] Rejected malformed Gemini output for user", dmKey);
        try {
          answer = await generateAIText(prompt + "\nReturn exactly one short, natural sentence answering the user's message. Do not repeat characters, letters, words, or filler.");
        } catch (retryError) {
          console.error("[DM AI] Recovery retry failed:", retryError);
          answer = "";
        }
      }
      // Never expose malformed output, even if Gemini fails twice.
      if (!answer || isSpamOutput(answer)) answer = "Sorry, my chat glitched. Please send that once more?";

      history.push({ role: "user", text: message.content.slice(0, 2500) });
      history.push({ role: "model", text: answer.slice(0, 4000) });
      dmAiConversations.set(dmKey, history.slice(-12));
      const chunks = answer.match(/[\\s\\S]{1,1850}/g) || [answer];
      for (const chunk of chunks) await message.channel.send({ content: chunk }).catch(() => {});
    } catch (error) {
      console.error("[DM AI] Gemini error:", error);
      await message.channel.send("Sorry yaar, abhi reply generate nahi ho paya. Please try again in a moment. <:statusdown:1581998344547336264>").catch(() => {});
    } finally {
      dmAiInFlight.delete(dmKey);
    }
    return;
  }

  // Preserve the original sender so Player AI bypasses the legacy embed wrapper.
  const rawChannelSend = message.channel.__zoyaRawSend || message.channel.send.bind(message.channel);
  if (!message.channel.__zoyaRawSend) message.channel.__zoyaRawSend = rawChannelSend;
  const earlyArgs = message.content.trim().split(/\s+/);

  // Owner-only emergency server reset. This command is deliberately two-step.
  if (earlyArgs[0]?.toLowerCase() === "!reset") {
    if (message.author.id !== BOT_OWNER_ID) {
      return rawChannelSend({ embeds: [embed("Owner only", "Only the configured ZOYA bot owner can use this command.")] });
    }
    if (!message.guild) {
      return rawChannelSend({ embeds: [embed("Server only", "Use this command inside a Discord server.")] });
    }
    const resetAction = (earlyArgs[1] || "").toLowerCase();
    if (resetAction === "all") {
      if (!globalThis.__zoyaResetPending) globalThis.__zoyaResetPending = new Map();
      globalThis.__zoyaResetPending.set(message.guild.id, { ownerId: message.author.id, expiresAt: Date.now() + 60000 });
      return rawChannelSend({ embeds: [embed(
        "⚠️ Confirm full server reset",
        "This will attempt to delete **every channel** and **every deletable custom role** in **" + message.guild.name + "**. This cannot be undone.\n\nTo proceed within 60 seconds, send: `!reset confirm DELETE`\nTo cancel: `!reset cancel`\n\nZOYA must have **Manage Channels** and **Manage Roles**. Discord-protected roles (including @everyone and managed roles) cannot be deleted."
      )] });
    }
    if (resetAction === "cancel") {
      globalThis.__zoyaResetPending?.delete(message.guild.id);
      return rawChannelSend({ embeds: [embed("Reset cancelled", "The pending server reset was cancelled.")] });
    }
    if (resetAction === "confirm" && (earlyArgs[2] || "").toUpperCase() === "DELETE") {
      const pending = globalThis.__zoyaResetPending?.get(message.guild.id);
      if (!pending || pending.ownerId !== message.author.id || pending.expiresAt < Date.now()) {
        globalThis.__zoyaResetPending?.delete(message.guild.id);
        return rawChannelSend({ embeds: [embed("Confirmation expired", "Run `!reset all` again if you still intend to reset this server.")] });
      }
      globalThis.__zoyaResetPending.delete(message.guild.id);
      const guild = message.guild;
      try {
        const me = guild.members.me || await guild.members.fetchMe();
        const botPerms = guild.members.me.permissions;
        if (!botPerms.has(PermissionsBitField.Flags.ManageChannels) || !botPerms.has(PermissionsBitField.Flags.ManageRoles)) {
          return rawChannelSend({ embeds: [embed("Missing bot permissions", "ZOYA needs both **Manage Channels** and **Manage Roles** before it can start.")] });
        }
        await rawChannelSend({ embeds: [embed("Server reset started", "ZOYA is now deleting channels and deletable custom roles. A completion report will be sent to the bot owner by DM.")] }).catch(() => {});
        const failures = [];
        let rolesDeleted = 0;
        let channelsDeleted = 0;
        const roles = await guild.roles.fetch();
        const deletableRoles = [...roles.values()]
          .filter(role => role.id !== guild.id && !role.managed && role.position < me.roles.highest.position)
          .sort((a, b) => b.position - a.position);
        for (const role of deletableRoles) {
          try { await role.delete("Owner-authorized !reset all"); rolesDeleted++; }
          catch (error) { failures.push("Role " + role.name + ": " + (error?.message || error)); }
        }
        const channels = await guild.channels.fetch();
        for (const channel of channels.values()) {
          if (!channel) continue;
          try { await channel.delete("Owner-authorized !reset all"); channelsDeleted++; }
          catch (error) { failures.push("Channel " + channel.name + ": " + (error?.message || error)); }
        }
        const report = embed(
          "ZOYA server reset finished",
          "**Server:** " + guild.name + "\n**Channels deleted:** " + channelsDeleted + "\n**Custom roles deleted:** " + rolesDeleted + "\n**Skipped/failed:** " + failures.length +
          (failures.length ? "\n\n" + failures.slice(0, 8).join("\n").slice(0, 900) : "") +
          "\n\nDiscord-protected roles and roles at/above ZOYA's highest role cannot be deleted."
        );
        const ownerUser = await client.users.fetch(BOT_OWNER_ID);
        await ownerUser.send({ embeds: [report] }).catch(() => {});
      } catch (error) {
        console.error("[OWNER RESET]", error);
        await client.users.fetch(BOT_OWNER_ID).then(user => user.send({ embeds: [embed("Server reset stopped", String(error?.message || error).slice(0, 1000))] })).catch(() => {});
      }
      return;
    }
    return rawChannelSend({ embeds: [embed("Reset command", "Use `!reset all`, then `!reset confirm DELETE`. Use `!reset cancel` to cancel.")] });
  }
  if (earlyArgs[0]?.toLowerCase() === "!player" && earlyArgs[1]?.toLowerCase() === "ai") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
      return rawChannelSend({ content: "Only server administrators can enable or disable Player AI." });
    }
    const action = (earlyArgs[2] || "").toLowerCase();
    if (action === "on") {
      if (!process.env.GEMINI_API_KEY) return rawChannelSend({ content: "Gemini AI is unavailable: GEMINI_API_KEY is missing in Railway Variables." });
      playerAiEnabled.add(message.guild.id);
      try { savePlayerAISettings(); }
      catch (error) {
        playerAiEnabled.delete(message.guild.id);
        console.error("[PLAYER AI] Settings save failed:", error);
        return rawChannelSend({ content: "Could not save Player AI settings. Check Railway /data storage." });
      }
      return rawChannelSend({ content: "<:amethyst:1581300245575372811> Player AI is ON. Chat normally in Hindi or English — I'll reply naturally, without embeds." });
    }
    if (action === "off") {
      playerAiEnabled.delete(message.guild.id);
      try { savePlayerAISettings(); } catch (error) { console.error("[PLAYER AI] Settings save failed:", error); }
      for (const key of [...playerAiConversations.keys()]) if (key.startsWith(message.guild.id + ":")) playerAiConversations.delete(key);
      return rawChannelSend({ content: "<:statusdown:1581998344547336264> Player AI is OFF. Conversation mode has been disabled." });
    }
    if (action === "status") {
      return rawChannelSend({ content: "Player AI is " + (playerAiEnabled.has(message.guild.id) ? "ON" : "OFF") + "." });
    }
    return rawChannelSend({ content: "Use !player ai on, !player ai off, or !player ai status." });
  }

  // Make every prefix-command text response an embed while preserving existing embeds/components/files.
  const originalMessageReply = message.reply.bind(message);
  message.reply = payload => {
    if (typeof payload === "string") return originalMessageReply({ embeds: [embed(zoyaReplyEmoji(payload, command) + " Zoya Bot", payload)] });
    if (payload && typeof payload === "object" && typeof payload.content === "string" && !payload.embeds?.length) {
      const { content, ...rest } = payload;
      return originalMessageReply({ ...rest, embeds: [embed(zoyaReplyEmoji(content, command) + " Zoya Bot", content)] });
    }
    return originalMessageReply(decorateZoyaEmbeds(payload, command));
  };
  if (!message.channel.__zoyaEmbedSendWrapped) {
    const originalChannelSend = message.channel.__zoyaRawSend || message.channel.send.bind(message.channel);
    message.channel.send = payload => {
      if (typeof payload === "string") return originalChannelSend({ embeds: [embed(zoyaReplyEmoji(payload) + " Zoya Bot", payload)] });
      if (payload && typeof payload === "object" && typeof payload.content === "string" && !payload.embeds?.length) {
        const { content, ...rest } = payload;
        return originalChannelSend({ ...rest, embeds: [embed(zoyaReplyEmoji(content) + " Zoya Bot", content)] });
      }
      return originalChannelSend(decorateZoyaEmbeds(payload));
    };
    message.channel.__zoyaEmbedSendWrapped = true;
  }

  let args = message.content.trim().split(/\s+/);
  let command = args[0].toLowerCase();

  // Public partnership announcement for ZOYA BOT.
  if (command === "!partnership") {
    const partnershipEmbed = new EmbedBuilder()
      .setColor(0x7C4DFF)
      .setTitle("PARTNERSHIP")
      .setDescription("Join our partner community using the invite below.\n\n[Join Discord](https://discord.gg/Y7nS7kM9QJ)")
      .setFooter({ text: "ZOYA Bot" })
      .setTimestamp();
    return message.channel.send({
      content: "@everyone",
      embeds: [partnershipEmbed],
      allowedMentions: { parse: ["everyone"] }
    });
  }
  if (command === "!mcstatus" || command === "!minecraftstatus") {
    const sub = (args[1] || "").toLowerCase();
    if (sub === "panel") {
      if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return message.reply("Manage Server permission required.");
      const channel = message.mentions.channels.first();
      const serverAddress = args.slice(3).join(" ").trim();
      if (!channel || !channel.isTextBased() || !channel.isSendable() || !serverAddress) return message.reply("Usage: !mcstatus panel #channel SERVER_IP");
      try {
        await fetchMinecraftStatus(serverAddress);
        minecraftPanelSettings[message.guild.id] = { channelId: channel.id, serverAddress, messageId: minecraftPanelSettings[message.guild.id]?.messageId || null };
        saveMinecraftPanelSettings();
        await refreshMinecraftPanel(message.guild.id, true);
        return message.reply("Minecraft live status panel configured in " + channel + ". It auto-refreshes and restores if deleted.");
      } catch (error) { return message.reply("Minecraft panel setup failed: " + (error?.message || error)); }
    }
    if (sub === "remove") {
      if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return message.reply("Manage Server permission required.");
      const cfg = minecraftPanelSettings[message.guild.id];
      if (!cfg) return message.reply("No Minecraft status panel is configured in this server.");
      delete minecraftPanelSettings[message.guild.id];
      saveMinecraftPanelSettings();
      if (cfg.messageId) {
        const ch = await message.guild.channels.fetch(cfg.channelId).catch(() => null);
        if (ch?.messages) await ch.messages.delete(cfg.messageId).catch(() => {});
      }
      return message.reply("Minecraft status panel removed.");
    }
    const serverAddress = args[1];
    if (!serverAddress) return message.reply("Usage: !mcstatus SERVER_IP | !mcstatus panel #channel SERVER_IP | !mcstatus remove");
    try {
      const statusEmbed = await fetchMinecraftStatus(serverAddress);
      return message.reply({ embeds: [statusEmbed] });
    } catch (error) {
      return message.reply("Minecraft status check failed: " + (error?.message || "Unknown error"));
    }
  }


  const premiumFeature = PREMIUM_FEATURE_COMMANDS.get(command);
  if (premiumFeature) {
    const access = await canUsePremiumFeature(message.guild.id, message.author.id);
    if (!access.allowed) return message.reply({ embeds: [premiumVoteEmbed(premiumFeature, access.configured, access.error)] });
  }

  // Delete prefix command messages 5 seconds after they are sent.
  // Delay cleanup so command handlers have time to start and respond.
  if (command.startsWith("!")) {
    setTimeout(() => {
      message.delete().catch(error => {
        if (error.code !== 50013 && error.code !== 10008) {
          console.warn("[COMMAND CLEANUP] Could not delete command message:", error.message);
        }
      });
    }, 5000);
  }
  if (command === "!guideline") {
    const guideline = zoyaEmbed(new EmbedBuilder())
      .setColor(0x7C4DFF)
      .setTitle("<:bookandquil:1582827105513771142> Zoya Bot • Bot Guidelines")
      .setDescription(
        "**Guidelines for using Zoya Bot:**\n\n" +
        "<:ms_tick:1581299667256484012> **1. Use commands correctly** — Follow the command format shown in `!help`.\n" +
        "<:blocky_danger:1582827150749466904> **2. Don't abuse commands** — Avoid command spam or repeatedly triggering features.\n" +
        "<:discord:1581994416183181372> **3. Respect bot limits** — Follow cooldowns and usage restrictions.\n" +
        "<a:config:1581298831260254241> **4. Respect permissions** — Use admin and moderation commands only when authorized.\n" +
        "<:1stplace:1581299164925665381> **5. Keep requests appropriate** — Do not use the bot for harmful or abusive activity.\n" +
        "<:question:1582792900620845127> **6. Need help?** — Check `!help` or contact server staff."
      )
      .setFooter({ text: "Zoya Bot • Bot usage guidelines" })
      .setTimestamp();
    return message.reply({ embeds: [guideline] });
  }

  if (command === "!rules") {
    const guideline = zoyaEmbed(new EmbedBuilder())
      .setColor(0x7C4DFF)
      .setTitle("<:bookandquil:1582827105513771142> Zoya Bot • Guidelines")
      .setDescription(
        "**Please follow these guidelines while using Zoya Bot:**\n\n" +
        "<:ms_tick:1581299667256484012> **1. Respect everyone** — No harassment, hate speech, threats, or abusive behaviour.\n" +
        "<:blocky_danger:1582827150749466904> **2. No spam** — Avoid message flooding, repeated text, and excessive mentions.\n" +
        "<:discord:1581994416183181372> **3. No malicious links** — Do not share scams, phishing links, malware, or suspicious invites.\n" +
        "<a:config:1581298831260254241> **4. Use commands properly** — Follow command syntax and do not abuse bot features.\n" +
        "<:1stplace:1581299164925665381> **5. Respect permissions** — Do not attempt to bypass staff or server permissions.\n" +
        "<:18plus:1581298529102725181> **6. Keep it safe** — Do not use the bot to share illegal, harmful, or explicit content.\n\n" +
        "<:question:1582792900620845127> **Moderation:** Violations may lead to warnings, timeouts, or other staff action.\n" +
        "<a:online:1581298615928885379> **Need help?** Contact your server staff."
      )
      .setFooter({ text: "Zoya Bot • Use the bot responsibly" })
      .setTimestamp();
    return message.reply({ embeds: [guideline] });
  }

  if (command === "!automod") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return message.reply({ content: "You need **Manage Server** permission to manage AutoMod." });
    const action = (args[1] || "status").toLowerCase();
    try {
      if (action === "status") {
        const rules = await message.guild.autoModerationRules.fetch();
        const active = rules.filter(rule => rule.name.startsWith("Zoya AutoMod") && rule.enabled).size;
        return message.reply({ content: "Zoya AutoMod: **" + (active ? "ON (" + active + " rules)" : "OFF") + "**. Use `!automod on` or `!automod off`." });
      }
      if (action !== "on" && action !== "off") return message.reply("Usage: `!automod on|off|status`");
      const result = await setZoyaAutoMod(message.guild, action === "on");
      return message.reply({ content: result });
    } catch (error) {
      console.error("[AUTO MOD] Prefix setup failed:", error);
      return message.reply({ content: "AutoMod setup failed: " + String(error.message || error).slice(0, 500) });
    }
  }

  if (command === "!premium") {
    if (args[1]?.toLowerCase() !== "access") return message.reply({ embeds: [embed("ZOYA Premium", "**Support Server:** " + SUPPORT_SERVER_URL + "\n**Server Premium Status:** " + (isPremiumGuild(message.guild.id) ? "ACTIVE" : "NOT ACTIVE") + "\n\n**Premium:** AI Chat, Anti-Nuke, AutoMod, Invite Tracking and higher AI Image Generator limits.\n**Free:** Giveaways and all other core bot features.")] });
    if (message.author.id !== BOT_OWNER_ID) return message.reply({ embeds: [embed("Owner only", "Only the bot owner can grant Premium access.")] });
    if ((args[2] || "").toLowerCase() !== "give") return message.reply({ embeds: [embed("Premium access usage", "Use !premium access give SERVER_ID.")] });
    const targetGuildId = (args[3] || "").replace(/[^0-9]/g, "");
    if (!/^\d{17,20}$/.test(targetGuildId)) return message.reply({ embeds: [embed("Invalid Server ID", "Usage: !premium access give SERVER_ID")] });
    premiumServers.add(targetGuildId);
    try { savePremiumServers(); return message.reply({ embeds: [embed("Premium activated", "Premium access has been enabled for server ID **" + targetGuildId + "**.")] }); }
    catch (error) { premiumServers.delete(targetGuildId); console.error("[PREMIUM] Save failed:", error); return message.reply({ embeds: [embed("Premium save failed", "Could not save premium access. Check file permissions.")] }); }
  }

  // Auto-role and bulk role administration.
  const AUTO_ROLE_FILE = persistentFile("autorole-settings.json");
  if (!globalThis.__zoyaAutoRoleSettings) {
    globalThis.__zoyaAutoRoleSettings = {};
    try { globalThis.__zoyaAutoRoleSettings = JSON.parse(fs.readFileSync(AUTO_ROLE_FILE, "utf8")); } catch (_) {}
  }
  const resolveRole = () => {
    const raw = args.slice(1).join(" ").trim();
    const cleaned = raw.replace(/[<@&#>]/g, "").trim();
    return message.mentions.roles.first() ||
      message.guild.roles.cache.get(cleaned) ||
      message.guild.roles.cache.find(r => r.name.toLowerCase() === raw.replace(/^#/, "").toLowerCase());
  };
  const getBotRoleState = async role => {
    const botMember = message.guild.members.me || await message.guild.members.fetchMe();
    const permissions = message.guild.members.me?.permissions;
    if (!permissions?.has(PermissionsBitField.Flags.ManageRoles)) {
      return { error: "I need the **Manage Roles** permission." };
    }
    if (role.id === message.guild.id || role.managed || role.position >= botMember.roles.highest.position) {
      return { error: "Move my highest role above **" + role.name + "**. Managed roles and @everyone cannot be assigned." };
    }
    return { botMember };
  };

  if (command === "!autorole") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageRoles)) {
      return message.reply({ embeds: [embed("Permission denied", "You need **Manage Roles** to configure auto-role.")] });
    }
    if (args[1]?.toLowerCase() === "off") {
      delete globalThis.__zoyaAutoRoleSettings[message.guild.id];
      fs.writeFileSync(AUTO_ROLE_FILE, JSON.stringify(globalThis.__zoyaAutoRoleSettings, null, 2));
      return message.reply({ embeds: [embed("Auto-role disabled", "New members will no longer receive an automatic role.")] });
    }
    if (!args[1]) {
      const savedId = globalThis.__zoyaAutoRoleSettings[message.guild.id];
      const savedRole = savedId ? await message.guild.roles.fetch(savedId).catch(() => null) : null;
      return message.reply({ embeds: [embed("Auto-role status", savedRole ? "Currently assigning " + savedRole + " to new members.\nUse `!autorole off` to disable." : "No auto-role is configured.\nUse `!autorole @Role` to set one.")] });
    }
    const role = resolveRole();
    if (!role) return message.reply({ embeds: [embed("Auto-role setup", "I couldn't find that role. Mention it like `!autorole @Role`, or use its exact name/ID.")] });
    const state = await getBotRoleState(role);
    if (state.error) return message.reply({ embeds: [embed("Role setup failed", state.error)] });
    try {
      globalThis.__zoyaAutoRoleSettings[message.guild.id] = role.id;
      fs.writeFileSync(AUTO_ROLE_FILE, JSON.stringify(globalThis.__zoyaAutoRoleSettings, null, 2));
      return message.reply({ embeds: [embed("Auto-role saved", "New members will receive " + role + " when they join.")] });
    } catch (error) {
      console.error("[AUTO ROLE] Could not save settings:", error);
      return message.reply({ embeds: [embed("Auto-role save failed", "Could not save the setting. Check Railway filesystem permissions.")] });
    }
  }

  if (command === "!roleall") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
      return message.reply({ embeds: [embed("Permission denied", "Only server administrators can use `!roleall`.")] });
    }
    const role = resolveRole();
    if (!role) return message.reply({ embeds: [embed("Role all", "I couldn't find that role. Use `!roleall @Role`, exact role name, or role ID.")] });
    const state = await getBotRoleState(role);
    if (state.error) return message.reply({ embeds: [embed("Role assignment blocked", state.error)] });
    const status = await message.reply({ embeds: [embed("Bulk role started", "Fetching all members and assigning " + role + ".")] });
    try {
      const members = await message.guild.members.fetch();
      const targets = [...members.values()].filter(member =>
        !member.user.bot &&
        member.id !== client.user.id &&
        !member.roles.cache.has(role.id) &&
        member.roles.highest.position < state.botMember.roles.highest.position
      );
      let added = 0;
      let failed = 0;
      let skipped = members.size - targets.length;
      for (let i = 0; i < targets.length; i += 5) {
        const results = await Promise.allSettled(targets.slice(i, i + 5).map(member =>
          member.roles.add(role, "Bulk role assignment by " + message.author.tag)
        ));
        for (const result of results) result.status === "fulfilled" ? added++ : failed++;
        if (i + 5 < targets.length) await new Promise(resolve => setTimeout(resolve, 350));
      }
      return status.edit({ embeds: [embed("Bulk role completed", "**Role:** " + role + "\n**Assigned:** " + added + "\n**Failed:** " + failed + "\n**Skipped (bots/already have role/higher role):** " + skipped)] });
    } catch (error) {
      console.error("[ROLEALL] Failed:", error);
      return status.edit({ embeds: [embed("Bulk role failed", "Error: " + String(error.message || error).slice(0, 700) + "\nCheck **Manage Roles**, **Server Members Intent**, and role hierarchy.")] }).catch(() => {});
    }
  }

  if (command === "!dm" || command === "!dmall") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) return message.reply({ embeds: [embed("Permission denied", "Administrator permission is required for DM commands.")] });
    const text = command === "!dm" ? args.slice(2).join(" ").trim() : args.slice(1).join(" ").trim();
    const targetUser = command === "!dm" ? message.mentions.users.first() : null;
    if (command === "!dm" && (!targetUser || !text)) return message.reply({ embeds: [embed("DM usage", "Use `!dm @member your message`.")] });
    if (command === "!dmall" && !text) return message.reply({ embeds: [embed("DM all usage", "Use `!dmall your announcement`.")] });
    if (command === "!dm") {
      try { await targetUser.send({ embeds: [embed("Message from " + message.guild.name, text)] }); return message.reply({ embeds: [embed("<:green_check:1581300414131867779> DM sent", "Your message was delivered to " + targetUser.tag + ".")] }); }
      catch (_) { return message.reply({ embeds: [embed("DM not delivered", "That member may have DMs disabled or may have blocked the bot.")] }); }
    }
    const status = await message.reply({ embeds: [embed("DM broadcast started", "Sending your message to non-bot members. Members who block server DMs may not receive it.")] });
    const members = await message.guild.members.fetch();
    const targets = [...members.values()].filter(m => !m.user.bot && m.id !== client.user.id);
    let sent=0, failed=0;
    for (let i=0;i<targets.length;i+=3) {
      const results=await Promise.allSettled(targets.slice(i,i+3).map(m=>m.send({embeds:[embed("Message from "+message.guild.name,text)]})));
      for(const result of results) result.status==="fulfilled" ? sent++ : failed++;
      if(i+3<targets.length) await new Promise(resolve=>setTimeout(resolve,1200));
    }
    return status.edit({ embeds:[embed("DM broadcast finished","**Eligible members:** "+targets.length+"\n**Delivered:** "+sent+"\n**Could not deliver:** "+failed)] });
  }

  // Owner-only mass kick with an explicit confirmation step.
  if (command === "!kick" && (args[1] || "").toLowerCase() === "all") {
    if (message.author.id !== BOT_OWNER_ID) return message.reply({ embeds: [embed("Permission denied", "Only the configured ZOYA bot owner can use !kick all.")] });
    if ((args[2] || "").toLowerCase() === "cancel") {
      globalThis.__zoyaKickAllPending?.delete(message.guild.id);
      return message.reply({ embeds: [embed("Mass kick cancelled", "No members were kicked.")] });
    }
    const botMember = message.guild.members.me || await message.guild.members.fetchMe().catch(() => null);
    if (!botMember?.permissions.has(PermissionsBitField.Flags.KickMembers)) return message.reply({ embeds: [embed("Missing permission", "ZOYA needs Kick Members permission.")] });
    if ((args[2] || "").toLowerCase() !== "confirm") {
      if (!globalThis.__zoyaKickAllPending) globalThis.__zoyaKickAllPending = new Map();
      globalThis.__zoyaKickAllPending.set(message.guild.id, { ownerId: message.author.id, channelId: message.channel.id, expiresAt: Date.now() + 60000 });
      return message.reply({ embeds: [embed("Confirm mass kick", "This attempts to kick all eligible human members from " + message.guild.name + ". The server owner, your account, ZOYA itself, and members protected by role hierarchy are skipped. Other bots are included.\n\nType !kick all confirm within 60 seconds. Type !kick all cancel to cancel.")] });
    }
    const pending = globalThis.__zoyaKickAllPending?.get(message.guild.id);
    if (!pending || pending.ownerId !== message.author.id || pending.expiresAt < Date.now() || pending.channelId !== message.channel.id) {
      globalThis.__zoyaKickAllPending?.delete(message.guild.id);
      return message.reply({ embeds: [embed("Confirmation expired", "Start again with !kick all in this channel.")] });
    }
    globalThis.__zoyaKickAllPending.delete(message.guild.id);
    const status = await message.reply({ embeds: [embed("Mass kick started", "Fetching members and checking role hierarchy...")] });
    try {
      const members = await message.guild.members.fetch();
      const eligible = [...members.values()].filter(member =>
        member.id !== message.guild.ownerId &&
        member.id !== BOT_OWNER_ID &&
        member.id !== message.author.id &&
        member.id !== client.user.id &&
        member.roles.highest.position < botMember.roles.highest.position &&
        member.kickable
      );
      // Hard safety cap: this command can never kick more than 500 members per run.
      const targets = eligible.slice(0, 500);
      let kicked = 0, failed = 0;
      for (let i = 0; i < targets.length; i += 3) {
        const results = await Promise.allSettled(targets.slice(i, i + 3).map(member => member.kick("Mass kick requested by configured bot owner (maximum 500 per run)")));
        for (const result of results) result.status === "fulfilled" ? kicked++ : failed++;
        if (i + 3 < targets.length) await new Promise(resolve => setTimeout(resolve, 500));
      }
      const skipped = members.size - targets.length;
      const overLimit = Math.max(0, eligible.length - targets.length);
      sendLog(message.guild, "Mass kick completed", "**Requested by:** " + message.author.tag + "\n**Kicked:** " + kicked + "\n**Failed:** " + failed + "\n**Skipped:** " + skipped + "\n**Over 500 limit:** " + overLimit);
      return status.edit({ embeds: [embed("Mass kick completed", "**Eligible:** " + eligible.length + "\n**Attempted (max 500):** " + targets.length + "\n**Kicked:** " + kicked + "\n**Failed:** " + failed + "\n**Skipped (owner, your account, ZOYA itself, or role hierarchy):** " + skipped + "\n**Remaining due to 500 limit:** " + overLimit)] });
    } catch (error) {
      console.error("[KICK ALL] Failed:", error);
      return status.edit({ embeds: [embed("Mass kick failed", String(error.message || error).slice(0, 700) + "\nCheck Kick Members permission and the bot role position.")] }).catch(() => {});
    }
  }
  if (["!warn","!kick","!ban","!timeout","!untimeout"].includes(command)) {
    const action=command.slice(1),required=action==="ban"?PermissionsBitField.Flags.BanMembers:action==="kick"?PermissionsBitField.Flags.KickMembers:PermissionsBitField.Flags.ModerateMembers;
    if(!message.member.permissions.has(required))return message.reply("You do not have permission for this action.");
    const user=message.mentions.users.first();if(!user)return message.reply("Mention a member. Example: "+command+" @member reason");
    const target=await message.guild.members.fetch(user.id).catch(()=>null);if(!target)return message.reply("Member not found.");
    const me=message.guild.members.me||await message.guild.members.fetchMe();
    if(target.id===message.guild.ownerId||target.id===message.author.id||target.id===client.user.id||(!message.member.permissions.has(PermissionsBitField.Flags.Administrator)&&target.roles.highest.position>=message.member.roles.highest.position)||(action!=="warn"&&target.roles.highest.position>=me.roles.highest.position))return message.reply("Role hierarchy prevents this action. For timeout, my highest role must also be above the member.");
    const reason=message.content.slice(command.length).replace(/<@!?\d+>/,"").trim()||"No reason provided";
    try{
      if(action==="warn"){const file=persistentFile("moderation-warnings.json");let data={};try{data=JSON.parse(fs.readFileSync(file,"utf8"));}catch(_){}data[message.guild.id]=data[message.guild.id]||{};data[message.guild.id][user.id]=data[message.guild.id][user.id]||[];data[message.guild.id][user.id].push({reason,moderator:message.author.id,at:Date.now()});fs.writeFileSync(file,JSON.stringify(data,null,2));const dmSent=await user.send({embeds:[embed("<:red_x:1581997772964499490> Official server warning","You received a warning in **"+message.guild.name+"**.\n**Reason:** "+reason)]}).then(()=>true).catch(()=>false);sendLog(message.guild,"Member warned","**Member:** "+user.tag+"\n**Moderator:** "+message.author.tag+"\n**Reason:** "+reason);return message.reply({embeds:[embed("<:green_check:1581300414131867779> Warning issued","Warning issued to "+user.tag+".\nDM: "+(dmSent?"Delivered":"Could not deliver (DMs closed)."))]});}
      if(action==="kick"){await target.kick(reason);sendLog(message.guild,"Member kicked","**Member:** "+user.tag+"\n**Moderator:** "+message.author.tag+"\n**Reason:** "+reason);return message.reply(user.tag+" was kicked.");}
      if(action==="ban"){await target.ban({reason,deleteMessageSeconds:0});sendLog(message.guild,"Member banned","**Member:** "+user.tag+"\n**Moderator:** "+message.author.tag+"\n**Reason:** "+reason);return message.reply(user.tag+" was banned.");}
      if(action==="timeout"){const minutes=Number(args[2]);if(!Number.isInteger(minutes)||minutes<1||minutes>40320)return message.reply("Usage: !timeout @member 1-40320 [reason]");const dmSent=await user.send({embeds:[embed("<:statusdown:1581998344546266264> Server timeout","You were timed out in **"+message.guild.name+"** for **"+minutes+" minutes**.\n**Reason:** "+reason)]}).then(()=>true).catch(()=>false);await target.timeout(minutes*60000,reason);sendLog(message.guild,"Member timed out","**Member:** "+user.tag+"\n**Duration:** "+minutes+" minutes\n**Moderator:** "+message.author.tag);return message.reply({embeds:[embed("Timeout applied",user.tag+" timed out for "+minutes+" minutes.\nDM: "+(dmSent?"Delivered":"Could not deliver (DMs closed)."))]});}
      await target.timeout(null,"Timeout removed by "+message.author.tag);return message.reply("Timeout removed for "+user.tag+".");
    }catch(error){console.error("[MODERATION]",error);return message.reply("Moderation failed: "+String(error.message||error).slice(0,300));}
  }
  if(command==="!lock"||command==="!unlock"){
    if(!message.member.permissions.has(PermissionsBitField.Flags.ManageChannels))return message.reply("Manage Channels permission required.");
    await message.channel.permissionOverwrites.edit(message.guild.roles.everyone.id,{SendMessages:command==="!lock"?false:null});
    sendLog(message.guild,"Channel "+command.slice(1),"**Channel:** "+message.channel+"\n**Moderator:** "+message.author.tag);
    return message.reply("Channel "+(command==="!lock"?"locked":"unlocked")+".");
  }
  if(command==="!slowmode"){
    if(!message.member.permissions.has(PermissionsBitField.Flags.ManageChannels))return message.reply("Manage Channels permission required.");
    const seconds=Number(args[1]);if(!Number.isInteger(seconds)||seconds<0||seconds>21600)return message.reply("Usage: !slowmode 0-21600");
    await message.channel.setRateLimitPerUser(seconds,"Slowmode changed by "+message.author.tag);
    return message.reply("Slowmode set to "+seconds+" seconds.");
  }
  if (await handleGiveawayCommand(message, client)) return;
  if (await youtubeNotifications.handlePrefix(message)) return;

  try {
    if (await handleTeamCommand(message, embed)) return;
    trackTeamMessage(message, embed);
  } catch (error) {
    console.error("TEAM system error:", error);
    if (message.content.trim().toLowerCase().startsWith("!team")) {
      await message.reply({ embeds: [embed("TEAM system error", "The command failed. Check bot permissions and logs. For `!teamsetup`, the bot needs **Manage Channels**, **View Channels**, and **Send Messages**.")] }).catch(() => {});
      return;
    }
  }

  // Audit every prefix command, regardless of the member's permissions or role.
  if (command.startsWith(PREFIX)) {
    sendLog(
      message.guild,
      " <a:article_gif:1581998449178714226> Command used",
      "**User:** " + message.author.tag + " (" + message.author.id + ")\n" +
      "**Channel:** " + message.channel + "\n" +
      "**Command:** `" + message.content.slice(0, 1500) + "`"
    );
  }


  // Owner-only Anti-Nuke attack notification settings.
  const notificationParts = message.content.trim().split(/\s+/);
  const isNotifyAlias = command === "!antinuke-notify";
  const isLegacyNotify = notificationParts.slice(0, 3).join(" ").toLowerCase() === "!antinuke attack notification";
  if (isNotifyAlias || isLegacyNotify) {
    if (message.author.id !== message.guild.ownerId) return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Permission denied", "Only the actual server owner can configure Anti-Nuke notifications.")] });
    const file = persistentFile("anti-nuke-notifications.json");
    let data = {};
    try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch (_) {}
    const current = data[message.guild.id] || {};
    const sub = (isNotifyAlias ? notificationParts[1] : notificationParts[3] || "").toLowerCase();
    if (sub === "status") return message.reply({ embeds: [embed("Anti-Nuke notification status", "Notifications: **" + (current.enabled ? "ON" : "OFF") + "**\nChannel: " + (current.channelId ? "<#" + current.channelId + ">" : "Not set"))] });
    if (sub === "on" || sub === "off") {
      if (!current.channelId) return message.reply({ embeds: [embed("Notification channel missing", "First set a channel with !antinuke-notify set-channel #channel.")] });
      data[message.guild.id] = { ...current, enabled: sub === "on" };
      fs.writeFileSync(file, JSON.stringify(data, null, 2));
      return message.reply({ embeds: [embed("<:green_check:1581300414131867779> Anti-Nuke notifications", "Attack notifications are now **" + sub.toUpperCase() + "** in <#" + current.channelId + ">.")] });
    }
    const channelArg = isNotifyAlias ? notificationParts[2] : notificationParts[3];
    const channel = message.mentions.channels.first() || message.guild.channels.cache.find(ch => ch.name.toLowerCase() === (channelArg || "").replace(/^#/, "").toLowerCase());
    if (!channel || !channel.isTextBased() || !channel.isSendable()) return message.reply({ embeds: [embed("Invalid channel", "Use !antinuke-notify set-channel #channel, !antinuke-notify on, !antinuke-notify off, or !antinuke-notify status.")] });
    data[message.guild.id] = { ...current, channelId: channel.id, enabled: current.enabled === true };
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
    return message.reply({ embeds: [embed("<:green_check:1581300414131867779> Notification channel saved", "Anti-Nuke attack alerts will be sent to " + channel + ".\nUse !antinuke-notify on to enable alerts.")] });
  }

  // Owner-only Anti-Nuke control. This stores the requested mode per server.
  const ANTI_NUKE_SETTINGS_FILE = persistentFile("anti-nuke-settings.json");
  if (!globalThis.__empyreAntiNukeSettingsLoaded) {
    globalThis.__empyreAntiNukeSettingsLoaded = true;
    globalThis.__empyreAntiNukeSettings = {};
    try { globalThis.__empyreAntiNukeSettings = JSON.parse(fs.readFileSync(ANTI_NUKE_SETTINGS_FILE, "utf8")); } catch (_) {}
  }
  if (command === "!antinuke") {
    if (message.author.id !== message.guild.ownerId) {
      return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Permission denied", "Only the actual server owner can enable or disable Anti-Nuke.")] });
    }
    const mode = (args[1] || "status").toLowerCase();
    const settings = globalThis.__empyreAntiNukeSettings;
    if (mode === "status") {
      const enabled = settings[message.guild.id] === true;
      return message.reply({ embeds: [embed("<a:config:1581298831260254241> Anti-Nuke status", "Anti-Nuke mode is **" + (enabled ? "ON" : "OFF") + "**.\nUse `!antinuke on` or `!antinuke off`.")] });
    }
    if (mode !== "on" && mode !== "off") {
      return message.reply({ embeds: [embed("Anti-Nuke usage", "Use `!antinuke on`, `!antinuke off`, or `!antinuke status`.")] });
    }
    settings[message.guild.id] = mode === "on";
    try {
      fs.writeFileSync(ANTI_NUKE_SETTINGS_FILE, JSON.stringify(settings, null, 2));
    } catch (error) {
      console.error("Anti-Nuke settings save failed:", error);
      return message.reply({ embeds: [embed("Save failed", "Could not save Anti-Nuke settings. Check Railway storage permissions.")] });
    }
    return message.reply({ embeds: [embed("<:green_check:1581300414131867779> Anti-Nuke mode updated", "Anti-Nuke mode is now **" + mode.toUpperCase() + "**.")] });
  }

  // Owner-only Anti-Nuke whitelist management.
  const ANTI_NUKE_FILE = persistentFile("anti-nuke-whitelist.json");
  if (!globalThis.__empyreWhitelistLoaded) {
    globalThis.__empyreWhitelistLoaded = true;
    globalThis.__empyreWhitelist = {};
    try { globalThis.__empyreWhitelist = JSON.parse(fs.readFileSync(ANTI_NUKE_FILE, "utf8")); } catch (_) {}
  }
  const trustedUsers = new Set(globalThis.__empyreWhitelist[message.guild.id] || []);
  const isServerOwner = message.author.id === message.guild.ownerId;

  if (command === "!white" || command === "!e") {
    if (!isServerOwner) {
      return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Permission denied", "Only the **actual Discord server owner** can manage the Anti-Nuke whitelist.")] });
    }
    const isWhiteList = command === "!white" && (args[1] || "").toLowerCase() === "list";
    const isEOwner = command === "!e" && (args[1] || "").toLowerCase() === "owner";
    if (!isWhiteList && !isEOwner) {
      return message.reply({ embeds: [embed("Anti-Nuke whitelist", "Use `!white list @username` or `!e owner @username`.")] });
    }
    const target = message.mentions.users.first();
    if (!target) {
      return message.reply({ embeds: [embed("Missing member", "Mention a user: `!white list @username` or `!e owner @username`.")] });
    }
    const data = globalThis.__empyreWhitelist;
    const ids = new Set(data[message.guild.id] || []);
    if (ids.has(target.id)) {
      return message.reply({ embeds: [embed("Already whitelisted", target.tag + " is already trusted by Anti-Nuke.")] });
    }
    ids.add(target.id);
    data[message.guild.id] = [...ids];
    globalThis.__empyreWhitelist = data;
    try {
      fs.writeFileSync(ANTI_NUKE_FILE, JSON.stringify(data, null, 2));
    } catch (error) {
      ids.delete(target.id);
      data[message.guild.id] = [...ids];
      return message.reply({ embeds: [embed("Save failed", "Could not save the whitelist. Check the bot's file permissions.")] });
    }
    return message.reply({ embeds: [embed("<:green_check:1581300414131867779> Anti-Nuke whitelist updated", target.tag + " has been added to the trusted list. Only the server owner can add trusted users.")] });
  }


  if (command === "!antinuke-whitelist") {
    if (!isServerOwner) return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Permission denied", "Only the actual Discord server owner can manage the Anti-Nuke whitelist.")] });
    const action = (args[1] || "list").toLowerCase();
    const data = globalThis.__empyreWhitelist;
    const ids = new Set(data[message.guild.id] || []);
    if (action === "list") {
      const list = [...ids].map(id => "<@" + id + ">").join("\n") || "No trusted users configured.";
      return message.reply({ embeds: [embed("Anti-Nuke trusted users", list)] });
    }
    if (!["add", "remove"].includes(action)) return message.reply("Usage: !antinuke-whitelist add|remove @member or !antinuke-whitelist list");
    const target = message.mentions.users.first();
    if (!target) return message.reply("Mention a member. Usage: !antinuke-whitelist " + action + " @member");
    if (action === "add") ids.add(target.id); else ids.delete(target.id);
    data[message.guild.id] = [...ids];
    try { fs.writeFileSync(ANTI_NUKE_FILE, JSON.stringify(data, null, 2)); }
    catch (error) { return message.reply("Could not save the Anti-Nuke whitelist: " + String(error.message || error).slice(0, 250)); }
    return message.reply({ embeds: [embed("<:green_check:1581300414131867779> Anti-Nuke whitelist updated", target.tag + (action === "add" ? " was added to" : " was removed from") + " the trusted list.")] });
  }

  if (command === "!afkvc") {
    const sub = (args[1] || "status").toLowerCase();

    if (sub === "set") {
      const channel = message.member?.voice?.channel;
      if (!channel || !channel.isVoiceBased()) {
        return message.reply({ embeds: [embed("AFK Voice", "Join a voice channel first, then use `!afkvc set`.")] });
      }
      try {
        afkChannels.set(message.guild.id, channel.id);
        saveAfkChannels();
        await joinAfkVC(message.guild, channel.id);
        return message.reply({ embeds: [embed("<:green_check:1581300414131867779> 24/7 AFK Voice enabled", "Connected to **" + channel.name + "**. I will try to reconnect if disconnected.")] });
      } catch (error) {
        afkChannels.delete(message.guild.id);
        saveAfkChannels();
        console.error("AFK VC setup failed:", error);
        return message.reply({ embeds: [embed("<:red_x:1581997772964499490> AFK Voice failed", error.message || "Check my Connect and View Channel permissions.")] });
      }
    }

    if (sub === "off") {
      afkChannels.delete(message.guild.id);
      saveAfkChannels();
      const connection = getVoiceConnection(message.guild.id);
      if (connection && connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
      return message.reply({ embeds: [embed("<:statusdown:1581998344547336264> AFK Voice disabled", "I have left the saved AFK voice channel.")] });
    }

    if (sub === "status") {
      const channelId = afkChannels.get(message.guild.id);
      const connection = getVoiceConnection(message.guild.id);
      const connected = !!channelId && !!connection &&
        connection.state.status === VoiceConnectionStatus.Ready &&
        connection.joinConfig.channelId === channelId;
      return message.reply({ embeds: [embed("<a:config:1581298831260254241> AFK Voice status",
        channelId ? (connected ? "ONLINE in <#" + channelId + ">." : "Enabled for <#" + channelId + ">, but not currently connected.") : "AFK Voice is OFF.")] });
    }

    return message.reply({ embeds: [embed("AFK Voice commands", "`!afkvc set` — Join and save your current voice channel\n`!afkvc status` — Check connection\n`!afkvc off` — Disable AFK Voice")] });
  }

  if (command === "!help") {
    const supportUrl = "https://discord.gg/GXZwVcZQ3c";
    const categories = [
      {
        name: "Getting started",
        description: "Help, navigation and bot information",
        emoji: "<:amethyst:1581300245575372811>",
        commands: [
          ["!help", "Open this interactive command guide."],
          ["!ping / /ping", "Check bot connection and WebSocket latency."],
          ["!mcstatus SERVER_IP / /mcstatus check", "Check a Minecraft Java server."],
          ["!mcstatus panel #channel SERVER_IP / /mcstatus panel", "Create an auto-restoring Minecraft status panel."],
          ["!mcstatus remove / /mcstatus remove", "Remove the Minecraft status panel."],
          ["!premium / /premium bot", "View ZOYA Premium and support details."],
          ["!automod on|off|status / /automod", "Configure Discord AutoMod. Manage Server required."]
          ,["!announce [#channel] | title | message | colour", "Send a custom announcement. Manage Server required."]
        ]
      },
      {
        name: "AI Chat",
        description: "Control the server AI chat system",
        emoji: "<:amethyst:1581300245575372811>",
        commands: [
          ["!ai on", "Enable AI chat. Administrator only."],
          ["!ai off", "Disable AI chat. Administrator only."],
          ["!make <prompt> / /make prompt", "Generate an AI image. Available to all members; 45-second per-user cooldown."]
        ]
      },
      {
        name: "Server management",
        description: "Welcome messages and server audit logs",
        emoji: "<a:config:1581298831260254241>",
        commands: [
          ["!welcome on", "Set the current channel for welcome messages. Manage Server required."],
          ["!welcome off", "Disable welcome messages. Manage Server required."],
          ["!logs #channel", "Choose where server logs are sent. Manage Server required."],
          ["!logs on", "Enable configured server logs. Manage Server required."],
          ["!logs off", "Disable server logs. Manage Server required."],
          ["!server icon / !server info", "Show the server icon or a server information card."],
          ["!offline announce <start> <duration> | reason", "Publish a planned downtime notice with Discord countdowns."],
          ["!offline status / cancel", "View or cancel the planned downtime notice."],
          ["!maintenance start [reason] / end", "Announce maintenance start and completion."],
          ["!maintenance status", "View the saved maintenance state."],
          ["!ticket setup @SupportRole", "Configure private tickets. Manage Server required."],
          ["!ticket panel", "Post the private ticket creation panel."],
          ["!ticket claim / close / reopen / delete", "Claim, close, reopen or delete a ticket. Close keeps the channel so staff can reopen it."],
          ["!ticket add/remove @member", "Manage ticket access. Support team only."],
          ["/ticket setup / panel", "Configure tickets and post the creation panel using slash commands."],
          ["/ticket claim / close / reopen / add / remove / delete", "Manage ticket actions with slash commands; support permissions are enforced."],
          ["!ticket delete", "Delete a ticket. Support team only."]
        ]
      },
      {
        name: "Invites & growth",
        description: "Invite tracking, member invite stats and leaderboards",
        emoji: "<:1stplace:1581299164925665381>",
        commands: [
          ["!invite info @member", "Show current invite-code usage for a member."],
          ["!invite leaderboard", "Show the top members by current invite-code uses."],
          ["!invite tracking channel #channel", "Choose the invite join-log channel. Manage Server required."],
          ["!invite tracking on / off", "Enable or disable join tracking. Manage Server required."],
          ["!invite tracking title / message <text>", "Customize the join-log embed. Manage Server required."],
          ["!invite tracking test / status", "Test or inspect invite tracking. Manage Server required."],
          ["!youtube add/remove/list", "Track or remove YouTube channels."],
          ["!youtube channel #channel", "Set the YouTube alert destination."],
          ["!youtube role @role / everyone on|off", "Configure alert mentions."],
          ["!youtube on/off/test", "Enable alerts or send a test. Manage Server required."],
          ["/youtube ...", "All YouTube alert controls are also available as slash commands."]
        ]
      },
      {
        name: "Giveaways",
        description: "Custom giveaways with entry buttons and automatic winner selection",
        emoji: "<:green_check:1581300414131867779>",
        commands: [
          ["!giveaway start <duration> <winners> <prize> | <title> | <description> | #channel / /giveaway start", "Start a fully customizable giveaway. Manage Server required."],
          ["!giveaway end/reroll/cancel <id> / /giveaway end/reroll/cancel", "Manage an active giveaway. Admin only."],
          ["!giveaway list / help / /giveaway list / help", "View active giveaways and command help."]
        ]
      },
      {
        name: "Moderation",
        description: "Manage messages and keep chat clean",
        emoji: "<:green_check:1581300414131867779>",
        commands: [
          ["!purge 1-500 / /purge amount", "Delete 1 to 500 recent messages. Manage Messages required."],
          ["!warn / !kick / !ban / !timeout / !untimeout", "Moderate server members; matching slash commands are available."],
          ["!lock / !unlock / !slowmode", "Manage channel access and slowmode; slash variants are available."],
          ["!antinuke on|off|status / /antinuke", "Enable or inspect Anti-Nuke. Server owner only."],
          ["!antinuke-notify set-channel|on|off|status / /antinuke-notify", "Configure Anti-Nuke alerts. Server owner only."],
          ["!antinuke-whitelist add|remove|list / /antinuke-whitelist", "Manage trusted users. Server owner only."],
          ["!automod on|off|status / /automod", "Configure Discord AutoMod. Manage Server required."]
        ]
      },
      {
        name: "Voice & Music",
        description: "Free SoundCloud music playback",
        emoji: "<a:minecreft:1581298392271691919>",
        commands: [
          ["!afkvc set / status / off", "Keep the bot connected to a saved AFK voice channel and reconnect when possible."],
          ["!music play <song or SoundCloud URL>", "Search SoundCloud and play a track in your voice channel."],
          ["!music pause / resume / skip / stop", "Control playback."],
          ["!music queue / nowplaying / shuffle", "View and manage the queue."],
          ["!music loop off|track|queue", "Set loop mode."],
          ["!music volume 0-100", "Set playback volume."]
        ]
      },
      {
        name: "TEAM Competition",
        description: "Free Fire MAX-style teams, points and weekly rankings",
        emoji: "<:1stplace:1581299164925665381>",
        commands: [
          ["!team create [NAME] / /team create", "Create a team. Maximum 4 players."],
          ["!team invite @user / /team invite", "Team leader invites a player."],
          ["!team accept [NAME]", "Accept a pending team invitation and award +5 points."],
          ["!team info [NAME] / members", "View team members and scores."],
          ["!team points / daily / weekly", "View team points."],
          ["!team leaderboard", "Show the weekly Top 20 teams."],
          ["!team leave / kick @user / delete", "Manage team membership."],
          ["!team rename [NAME]", "Rename your team."],
          ["!team addpoints / removepoints [NAME] [POINTS]", "Admin-only score controls."],
          ["!teamsetup / /teamsetup", "Admin creates the TEAM CENTER category and channels."],
          ["/team ... / !team ...", "Every team action is available as both slash and prefix commands."],
          ["!leaderboard / /leaderboard", "Show the weekly Top 20 teams."]
        ]
      }
    ];

    const totalCommands = categories.reduce((sum, category) => sum + category.commands.length, 0);
    const makePage = index => {
      if (index === -1) {
        const overview = zoyaEmbed(new EmbedBuilder())
          .setColor(0x7C4DFF)
          .setTitle("<a:article_gif:1581998449178714226> Zoya / COMMAND GUIDE")
          .setDescription(
            "WELCOME TO Zoya — YOUR SERVER'S SMART DISCORD BOT.\n" +
            "Choose a category below, or use **Next** to explore the guide.\n\n" +
            "<:1stplace:1581299164925665381> **COMMANDS**\n" +
            "**" + totalCommands + "** to explore\n\n" +
            "<a:config:1581298831260254241> **CATEGORIES**\n" +
            "**" + categories.length + "** collections\n\n" +
            "<:ms_statusup:1581298354539733153> **YOUR ACCESS**\n" +
            "Public commands + server-admin tools\n\n" +
            categories.map(c => c.emoji + " **" + c.name + "**\n" + c.description + "\n`" + c.commands.length + " commands`").join("\n\n") +
            "\n\n<:vm_announce:1581298965343899698> **SUPPORT SERVER**\n[Join Zoya Support]( " + supportUrl + " )"
          )
          .setFooter({ text: "Zoya Bot • Made for your server" })
          .setTimestamp();
        return overview;
      }
      const category = categories[index];
      const detail = zoyaEmbed(new EmbedBuilder())
        .setColor(0x7C4DFF)
        .setTitle(category.emoji + " Zoya / " + category.name.toUpperCase())
        .setDescription(
          category.description + "\n\n" +
          category.commands.map(([name, desc], i) => "**" + (i + 1) + ". `" + name + "`**\n" + desc).join("\n\n") +
          "\n\n<:vm_announce:1581298965343899698> [Support Server](" + supportUrl + ")"
        )
        .setFooter({ text: "Category " + (index + 1) + " of " + categories.length + " • Zoya Bot" })
        .setTimestamp();
      return detail;
    };

    const makeRows = index => {
      const select = new StringSelectMenuBuilder()
        .setCustomId("empyre_help_category")
        .setPlaceholder("Choose a command category")
        .addOptions(
          { label: "Getting started", value: "0", description: "Help and bot information", emoji: { id: "1581299129219285133", name: "sm_thumbsup" } },
          { label: "AI Chat", value: "1", description: "AI chat controls", emoji: { id: "1581300245575372811", name: "amethyst" } },
          { label: "Server management", value: "2", description: "Welcome and logs", emoji: { id: "1581298831260254241", name: "config", animated: true } },
          { label: "Invites & growth", value: "3", description: "Invite stats and tracking", emoji: { id: "1581299164925665381", name: "1stplace" } },
          { label: "Giveaways", value: "4", description: "Giveaway management", emoji: { id: "1581300414131867779", name: "green_check" } },
          { label: "Moderation", value: "5", description: "Message moderation", emoji: { id: "1581300414131867779", name: "green_check" } },
          { label: "Voice & Music", value: "6", description: "Voice and music commands", emoji: { id: "1581298392271691919", name: "minecreft", animated: true } },
          { label: "TEAM Competition", value: "7", description: "Teams, points and rankings", emoji: { id: "1581299164925665381", name: "1stplace" } }
        );
      const nav = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("empyre_help_back").setLabel("Back").setEmoji({ id: "1581299095882961006", name: "sm_thumbsdown" }).setStyle(ButtonStyle.Secondary).setDisabled(index <= -1),
        new ButtonBuilder().setCustomId("empyre_help_home").setLabel("Home").setEmoji({ id: "1581299129219285133", name: "sm_thumbsup" }).setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("empyre_help_next").setLabel("Next").setEmoji({ id: "1581299164925665381", name: "1stplace" }).setStyle(ButtonStyle.Primary).setDisabled(index >= categories.length - 1),
        new ButtonBuilder().setCustomId("empyre_help_refresh").setLabel("Refresh").setEmoji({ id: "1581298354539733153", name: "ms_statusup" }).setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("empyre_help_close").setLabel("Close").setEmoji({ id: "1581998344547336264", name: "statusdown" }).setStyle(ButtonStyle.Danger)
      );
      const support = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setLabel("Support Server").setEmoji("<:vm_announce:1581298965343899698>").setStyle(ButtonStyle.Link).setURL(supportUrl)
      );
      return [new ActionRowBuilder().addComponents(select), nav, support];
    };

    let page = -1;
    const guide = await message.reply({ embeds: [makePage(page)], components: makeRows(page) });
    const collector = guide.createMessageComponentCollector({
      time: 180000,
      filter: interaction => interaction.user.id === message.author.id
    });
    collector.on("collect", async interaction => {
      if (interaction.isStringSelectMenu() && interaction.customId === "empyre_help_category") {
        page = Number(interaction.values[0]);
      } else if (interaction.isButton()) {
        if (interaction.customId === "empyre_help_close") {
          collector.stop("closed");
          return interaction.update({ embeds: [embed("Guide closed", "Use `!help` any time to open the command guide.")], components: [] });
        }
        if (interaction.customId === "empyre_help_home") page = -1;
        if (interaction.customId === "empyre_help_next") page = Math.min(categories.length - 1, page + 1);
        if (interaction.customId === "empyre_help_back") page = Math.max(-1, page - 1);
        if (interaction.customId === "empyre_help_refresh") page = page;
      }
      await interaction.update({ embeds: [makePage(page)], components: makeRows(page) });
    });
    collector.on("end", async () => {
      guide.edit({ components: [] }).catch(() => {});
    });
    return;
  }

  if (command === "!server") {
    const sub = (args[1] || "help").toLowerCase();
    if (sub === "icon") {
      const icon = message.guild.iconURL({ extension: "png", size: 1024 });
      if (!icon) return message.reply({ embeds: [embed("Server icon unavailable", "This server has no custom icon.")] });
      return message.reply({ embeds: [embed("<:discord:1581994416183181372> " + message.guild.name + " • Server Icon", "Server icon preview.").setImage(icon)] });
    }
    if (sub === "info") {
      const owner = await message.guild.fetchOwner().catch(() => null);
      return message.reply({ embeds: [makeServerInfoEmbed(message.guild, owner)] });
    }
    return message.reply({ embeds: [embed("Server commands", "!server icon\n!server info")] });
  }

  if (command === "!offline") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Permission denied", "Manage Server permission is required.")] });
    const sub = (args[1] || "help").toLowerCase();
    const cfg = getAnnouncementSettings(message.guild.id);
    if (sub === "channel") {
      const channel = message.mentions.channels.first();
      if (!channel || !channel.isTextBased() || !channel.isSendable()) return message.reply({ embeds: [embed("Offline announcement channel", "Usage: !offline channel #channel")] });
      cfg.channelId = channel.id; saveAnnouncementSettings();
      return message.reply({ embeds: [embed("<:green_check:1581300414131867779> Announcement channel saved", "Offline and maintenance announcements will use " + channel + ".")] });
    }
    if (sub === "announce") {
      const raw = message.content.trim().replace(/^!offline\s+announce\s*/i, "");
      const match = raw.match(/^(\S+)\s+(\S+)\s*\|\s*([\s\S]+)$/);
      if (!match) return message.reply({ embeds: [embed("Planned offline notice", "Usage: !offline announce 10m 30m | reason\nFirst value: time until downtime. Second value: expected downtime duration. Example: !offline announce 10m 1h | Server update and restart")] });
      const startDelay = parseTimeSpan(match[1]);
      const duration = parseTimeSpan(match[2]);
      if (!startDelay || !duration) return message.reply({ embeds: [embed("Invalid time format", "Use values such as 1m, 10m, 2h, or 1d. Minimum is 1 minute.")] });
      cfg.channelId = cfg.channelId || message.channel.id;
      cfg.offline = { startAt: Date.now() + startDelay, durationMs: duration, reason: match[3].trim().slice(0, 1000), createdBy: message.author.id, createdAt: Date.now() };
      try { saveAnnouncementSettings(); } catch (_) { cfg.offline = null; return message.reply({ embeds: [embed("Save failed", "Could not save the planned offline notice.")] }); }
      try {
        const channel = await resolveAnnouncementChannel(message.guild, cfg, message.channel);
        const posted = await channel.send({ embeds: [makeOfflineAnnouncementEmbed(cfg.offline)], allowedMentions: { parse: [] } });
        cfg.offline.messageId = posted.id; saveAnnouncementSettings();
        return message.reply({ embeds: [embed("<:green_check:1581300414131867779> Planned offline notice posted", "Published in " + channel + ".\nStart: <t:" + Math.floor(cfg.offline.startAt / 1000) + ":R>\nExpected duration: " + describeTimeSpan(duration))] });
      } catch (error) {
        console.error("[OFFLINE ANNOUNCE]", error);
        return message.reply({ embeds: [embed("Announcement failed", String(error.message || error).slice(0, 700))] });
      }
    }
    if (sub === "status") return message.reply({ embeds: [cfg.offline ? makeOfflineAnnouncementEmbed(cfg.offline) : embed("No planned downtime", "There is no upcoming offline notice. Use !offline announce 10m 30m | reason.")] });
    if (sub === "cancel") {
      if (!cfg.offline) return message.reply({ embeds: [embed("Nothing to cancel", "No planned offline notice is saved.")] });
      const old = cfg.offline; cfg.offline = null; saveAnnouncementSettings();
      try {
        const channel = await resolveAnnouncementChannel(message.guild, cfg, message.channel);
        await channel.send({ embeds: [embed("<:green_check:1581300414131867779> Planned downtime cancelled", "The previous offline plan has been cancelled.\nReason: " + String(old.reason || "Not specified").slice(0, 800))], allowedMentions: { parse: [] } });
      } catch (error) { console.warn("[OFFLINE ANNOUNCE] Cancellation notice could not be posted:", error.message || error); }
      return message.reply({ embeds: [embed("Offline plan cancelled", "The planned downtime notice has been cleared.")] });
    }
    return message.reply({ embeds: [embed("Offline announcement help", "!offline channel #channel\n!offline announce 10m 30m | reason\n!offline status\n!offline cancel")] });
  }

  if (command === "!maintenance") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Permission denied", "Manage Server permission is required.")] });
    const sub = (args[1] || "help").toLowerCase();
    const cfg = getAnnouncementSettings(message.guild.id);
    if (sub === "channel") {
      const channel = message.mentions.channels.first();
      if (!channel || !channel.isTextBased() || !channel.isSendable()) return message.reply({ embeds: [embed("Maintenance announcement channel", "Usage: !maintenance channel #channel")] });
      cfg.channelId = channel.id; saveAnnouncementSettings();
      return message.reply({ embeds: [embed("<:green_check:1581300414131867779> Announcement channel saved", "Offline and maintenance announcements will use " + channel + ".")] });
    }
    if (sub === "start") {
      if (cfg.maintenance?.active) return message.reply({ embeds: [embed("Maintenance already active", "Use !maintenance end when the maintenance is complete.")] });
      const reason = message.content.trim().replace(/^!maintenance\s+start\s*/i, "").trim() || "Scheduled system maintenance";
      cfg.channelId = cfg.channelId || message.channel.id;
      cfg.maintenance = { active: true, reason: reason.slice(0, 1500), startedAt: Date.now(), startedBy: message.author.id };
      saveAnnouncementSettings();
      try {
        const channel = await resolveAnnouncementChannel(message.guild, cfg, message.channel);
        await channel.send({ embeds: [makeMaintenanceEmbed(true, cfg.maintenance.reason, cfg.maintenance.startedAt)], allowedMentions: { parse: [] } });
        return message.reply({ embeds: [embed("<:green_check:1581300414131867779> Maintenance announcement posted", "Maintenance status is now marked ACTIVE in " + channel + ".")] });
      } catch (error) {
        console.error("[MAINTENANCE]", error);
        return message.reply({ embeds: [embed("Announcement failed", String(error.message || error).slice(0, 700))] });
      }
    }
    if (sub === "end") {
      if (!cfg.maintenance?.active) return message.reply({ embeds: [embed("Maintenance is not active", "There is no active maintenance notice to close.")] });
      const previous = cfg.maintenance; cfg.maintenance = { ...previous, active: false, endedAt: Date.now() }; saveAnnouncementSettings();
      try {
        const channel = await resolveAnnouncementChannel(message.guild, cfg, message.channel);
        await channel.send({ embeds: [makeMaintenanceEmbed(false, previous.reason, previous.startedAt)], allowedMentions: { parse: [] } });
      } catch (error) { console.warn("[MAINTENANCE] Completion notice could not be posted:", error.message || error); }
      return message.reply({ embeds: [embed("<:green_check:1581300414131867779> Maintenance completed", "Maintenance status has been changed to COMPLETE.")] });
    }
    if (sub === "status") return message.reply({ embeds: [cfg.maintenance ? makeMaintenanceEmbed(cfg.maintenance.active, cfg.maintenance.reason, cfg.maintenance.startedAt) : embed("Maintenance status", "No maintenance session has been recorded.")] });
    return message.reply({ embeds: [embed("Maintenance help", "!maintenance channel #channel\n!maintenance start [reason]\n!maintenance status\n!maintenance end")] });
  }

  if (command === "!status") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) {
      return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Permission denied", "You need **Manage Server** permission to configure bot status.")] });
    }
    const sub = (args[1] || "").toLowerCase();
    if (sub === "on") {
      const config = statusSettings[message.guild.id];
      if (!config?.channelId) return message.reply({ embeds: [embed("<a:config:1581298831260254241>️ Status setup required", "First set a channel with `!status #channel`.")] });
      statusSettings[message.guild.id] = { ...config, enabled: true };
      try { saveStatusSettings(); } catch (error) {
        statusSettings[message.guild.id] = { ...config, enabled: false };
        return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Save failed", "Could not save status settings.")] });
      }
      await refreshGuildStatus(message.guild.id);
      return message.reply({ embeds: [embed("<:green_check:1581300414131867779> Live status enabled", "The live status embed is active in <#" + config.channelId + "> and refreshes every **5 minutes**.")] });
    }
    if (sub === "off") {
      const config = statusSettings[message.guild.id];
      if (!config) return message.reply({ embeds: [embed("Status not configured", "Set a channel first with `!status #channel`.")] });
      statusSettings[message.guild.id] = { ...config, enabled: false };
      try { saveStatusSettings(); } catch (error) { console.error("[STATUS] Save failed:", error); }
      return message.reply({ embeds: [embed("<:statusdown:1581998344547336264> Live status disabled", "Automatic status updates are now OFF. The last status message remains in the channel.")] });
    }
    const target = message.mentions.channels.first();
    if (target && target.isTextBased() && target.isSendable()) {
      statusSettings[message.guild.id] = { channelId: target.id, messageId: null, enabled: false };
      try { saveStatusSettings(); } catch (error) {
        delete statusSettings[message.guild.id];
        return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Save failed", "Could not save the status channel.")] });
      }
      return message.reply({ embeds: [embed("<:green_check:1581300414131867779> Status channel saved", "Status channel: " + target + "\nNow run `!status on` to post and refresh the live status embed.")] });
    }
    return message.reply({ embeds: [embed("<a:config:1581298831260254241>️ Bot Status Setup", "Use `!status #channel`, `!status on`, or `!status off`.")] });
  }

  if (command === "!announce") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return message.reply("Manage Server permission required.");
    const parts = message.content.slice(command.length).trim().split("|").map(v => v.trim());
    let target = message.mentions.channels.first() || message.channel;
    if (parts[0] && /^<#\d+>$/.test(parts[0])) parts.shift();
    const title = parts[0] || "";
    const body = parts[1] || "";
    const colorText = (parts[2] || "7C4DFF").replace(/^#/, "");
    const everyone = /(?:^|\s)@everyone(?:\s|$)/i.test(message.content);
    if (!title || !body) return message.reply("Usage: `!announce [#channel] | TITLE | MESSAGE | HEXCOLOUR`");
    if (!/^[0-9a-f]{6}$/i.test(colorText)) return message.reply("Use a valid six-digit hex colour, e.g. 7C4DFF.");
    if (everyone && !message.member.permissions.has(PermissionsBitField.Flags.MentionEveryone)) return message.reply("Mention Everyone permission is required to use @everyone.");
    const announcement = new EmbedBuilder().setColor(parseInt(colorText, 16)).setTitle(title.slice(0, 256)).setDescription(body.slice(0, 4000)).setFooter({ text: "ZOYA Bot • Official Announcement" }).setTimestamp();
    try {
      await target.send({ content: everyone ? "@everyone" : undefined, embeds: [announcement], allowedMentions: everyone ? { parse: ["everyone"] } : { parse: [] } });
      return message.reply("Announcement successfully sent to " + target + ".");
    } catch (error) {
      console.error("[ANNOUNCE]", error);
      return message.reply("Could not send announcement. Check ZOYA's channel permissions.");
    }
  }

  if (command === "!ping") {
    const startedAt = Date.now();
    const reply = await message.reply("🏓 Measuring latency...");
    const responseLatency = Date.now() - startedAt;
    const wsPing = Number(client.ws.ping);
    const wsText = Number.isFinite(wsPing) && wsPing >= 0 ? wsPing + " ms" : "Measuring...";
    return reply.edit({
      content: null,
      embeds: [
        zoyaEmbed(new EmbedBuilder())
          .setColor(0x5865F2)
          .setTitle(ZOYA_EMOJI.ping + " Zoya Bot • Pong!")
          .setDescription(
            ZOYA_EMOJI.online + " **Connection:** Online\n" +
            "<:ms_tick:1581299667256484012> **Response latency:** `" + responseLatency + " ms`\n" +
            "<:ms_tick:1581299667256484012> **WebSocket latency:** `" + wsText + "`"
          )
          .setFooter({ text: "Zoya Bot • System Status" })
          .setTimestamp()
      ]
    });
  }

  if (command === "!make") {
    const prompt = message.content.trim().replace(/^!make(?:\s+images)?\s*/i, "").trim();
    if (!prompt) return message.reply({ embeds: [embed("<:amethyst:1581300245575372811> Zoya AI Image Studio", "Use `!make Naruto` or `!make images a cinematic Minecraft village at sunset`.")] });
    if (prompt.length > 1500) return message.reply({ embeds: [embed("Prompt too long", "Keep your image description under 1,500 characters.")] });
    const lastImage = imageCooldowns.get(message.author.id) || 0;
    const imageCooldownMs = isPremiumGuild(message.guild.id) ? 10000 : 45000;
    const waitMs = imageCooldownMs - (Date.now() - lastImage);
    if (waitMs > 0) return message.reply({ embeds: [embed("Please wait", "You can generate another image in **" + Math.ceil(waitMs / 1000) + " seconds**.")] });
    imageCooldowns.set(message.author.id, Date.now());
    const status = await message.reply({ embeds: [embed("<a:config:1581298831260254241> Creating your image...", "Requested by " + message.author + "\n**Prompt:** " + prompt.slice(0, 900) + "\n\nUsing the Zoya Image Studio. This may take a little while.")] });
    try {
      await message.channel.sendTyping();
      const result = await generateZoyaImage(prompt);
      await status.edit({
        embeds: [embed("<:green_check:1581300414131867779> Image created", "**Prompt:** " + prompt.slice(0, 900) + "\n**Created for:** " + message.author.tag + "\n**Engine:** " + result.model)],
        files: [{ attachment: result.buffer, name: "zoya-ai-image." + result.ext }]
      });
    } catch (error) {
      console.error("[AI IMAGE] Generation failed:", error);
      imageCooldowns.delete(message.author.id);
      await status.edit({ embeds: [embed("<:red_x:1581997772964499490> Image generation failed", (error.message || "Unknown error").slice(0, 1200) + "\n\nPlease try again later.")] }).catch(() => {});
    }
    return;
  }

  if (command === "!ai") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
      return message.reply("Only administrators can use this command.");
    }

    if (args[1] === "on") {
      if (!process.env.GEMINI_API_KEY) return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Gemini API key missing", "Set **GEMINI_API_KEY** in Railway Variables, then redeploy.")] });
      aiEnabled.add(message.guild.id);
      try { saveAISettings(); }
      catch (error) { aiEnabled.delete(message.guild.id); console.error("[AI CHAT] Settings save failed:", error); return message.reply("Could not save AI settings. Check Railway /data storage."); }
      return message.reply("AI chat enabled and saved. It will stay enabled after restarts.");
    }

    if (args[1] === "off") {
      aiEnabled.delete(message.guild.id);
      try { saveAISettings(); } catch (error) { console.error("[AI CHAT] Settings save failed:", error); }
      for (const key of [...aiConversations.keys()]) if (key.startsWith(message.guild.id + ":")) aiConversations.delete(key);
      for (const key of [...aiPausedUsers]) if (key.startsWith(message.guild.id + ":")) aiPausedUsers.delete(key);
      return message.reply("AI chat disabled and server conversation context cleared.");
    }
    if (args[1] === "status") return message.reply("AI chat is " + (aiEnabled.has(message.guild.id) ? "ON" : "OFF") + ".");
    if (args[1] === "reset") {
      for (const key of [...aiConversations.keys()]) if (key.startsWith(message.guild.id + ":")) aiConversations.delete(key);
      return message.reply("AI conversation context cleared.");
    }
    return message.reply("Use !ai on, !ai off, !ai status, or !ai reset.");
  }


  if (command === "!invite") {
    const id = message.guild.id;
    const action = (args[1] || "").toLowerCase();
    if (action === "info" || action === "stats") {
      const target = message.mentions.users.first() || message.author;
      try {
        const stats = await getCurrentInviteStats(message.guild);
        const found = stats.find(item => item.user.id === target.id);
        return message.reply({ embeds: [embed("<:1stplace:1581299164925665381> Invite Stats • " + target.username, "**Current invite uses:** " + (found?.uses || 0) + "\n**Active invite codes:** " + (found?.codes || 0) + "\n\nCounts are read from currently available Discord invite codes; deleted or expired invite links cannot be counted.")] });
      } catch (error) {
        return message.reply({ embeds: [embed("Invite stats unavailable", "I could not read invite usage. The bot needs Manage Server permission to fetch server invites.\n" + String(error.message || error).slice(0, 300))] });
      }
    }
    if (action === "leaderboard") {
      try {
        const stats = (await getCurrentInviteStats(message.guild)).filter(item => item.uses > 0).slice(0, 10);
        const body = stats.length ? stats.map((item, index) => "**" + (index + 1) + ".** <@" + item.user.id + "> — **" + item.uses + "** uses (" + item.codes + " codes)").join("\n") : "No active invite uses were found.";
        return message.reply({ embeds: [embed("<:1stplace:1581299164925665381> Invite Leaderboard", body + "\n\nCounts are based on current invite-code usage.")] });
      } catch (error) {
        return message.reply({ embeds: [embed("Invite leaderboard unavailable", "I could not read server invites. Check the bot's Manage Server permission.\n" + String(error.message || error).slice(0, 300))] });
      }
    }
    if (action === "tracking") {
      if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Permission denied", "Manage Server permission required to configure invite tracking.")] });
      const sub = (args[2] || "").toLowerCase();
      const cfg = inviteTrackingSettings[id] || { enabled: false, channelId: null, title: "<:vm_announce:1581298965343899698> Member Invite Tracked", message: "**{user}** joined **{server}**!\n\n**Invited by:** {inviter}\n**Invite code:** {code}\n**Invite uses:** {uses}\n**Member count:** {count}" };
      if (sub === "channel") {
        const ch = message.mentions.channels.first();
        if (!ch || !ch.isTextBased() || !ch.isSendable()) return message.reply("Usage: !invite tracking channel #channel");
        cfg.channelId = ch.id; inviteTrackingSettings[id] = cfg; saveInviteTrackingSettings();
        return message.reply("Invite tracking channel saved: " + ch + ".");
      }
      if (sub === "on" || sub === "off") {
        if (sub === "on" && !cfg.channelId) return message.reply("Set a channel first with !invite tracking channel #channel.");
        cfg.enabled = sub === "on"; inviteTrackingSettings[id] = cfg; saveInviteTrackingSettings();
        return message.reply("Invite tracking is now " + sub.toUpperCase() + ".");
      }
      if (sub === "title" || sub === "message") {
        const value = message.content.trim().split(/\s+/).slice(3).join(" ");
        if (!value) return message.reply("Add custom text after !invite tracking " + sub + ".");
        cfg[sub] = value.slice(0, sub === "title" ? 256 : 4000);
        inviteTrackingSettings[id] = cfg; saveInviteTrackingSettings();
        return message.reply("Invite tracking " + sub + " template saved.");
      }
      if (sub === "test") {
        if (!cfg.channelId) return message.reply("Set a channel first with !invite tracking channel #channel.");
        inviteTrackingSettings[id] = cfg; saveInviteTrackingSettings();
        try {
          await sendInviteTrackingMessage(message.guild, message.member, { code: "TESTCODE", uses: 1, inviterId: message.author.id, inviterName: message.author.tag }, true);
          return message.reply("Invite tracking test message sent to <#" + cfg.channelId + ">.");
        } catch (error) { return message.reply("Test failed: " + (error?.message || "Check bot permissions.")); }
      }
      if (sub === "status") return message.reply("Invite tracking: " + (cfg.enabled ? "ON" : "OFF") + "\nChannel: " + (cfg.channelId ? "<#" + cfg.channelId + ">" : "Not set") + ".");
      return message.reply("Invite tracking setup:\n!invite tracking channel #channel\n!invite tracking on/off\n!invite tracking title <text>\n!invite tracking message <text>\n!invite tracking test\n!invite tracking status");
    }
    return message.reply("Invite commands:\n!invite info @member\n!invite leaderboard\n!invite tracking channel #channel\n!invite tracking on/off\n!invite tracking title <text>\n!invite tracking message <text>\n!invite tracking test\n!invite tracking status");
  }

  if (command === "!welcome") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return message.reply("You need Manage Server permission.");
    const id = message.guild.id;
    const cfg = welcomeSettings[id] || { channelId: message.channel.id, enabled: false, title: DEFAULT_WELCOME_TITLE, description: DEFAULT_WELCOME_DESCRIPTION, image: DEFAULT_WELCOME_IMAGE, color: "7C4DFF", footer: "{server}", avatar: true };
    const sub = (args[1] || "").toLowerCase();
    if (sub === "on") { if (!cfg.channelId) cfg.channelId = message.channel.id; cfg.enabled = true; welcomeSettings[id] = cfg; saveWelcomeSettings(); return message.reply("Welcome messages enabled in <#" + cfg.channelId + ">."); }
    if (sub === "off") { cfg.enabled = false; welcomeSettings[id] = cfg; saveWelcomeSettings(); return message.reply("Welcome messages disabled."); }
    if (sub === "channel") { const channel = message.mentions.channels.first(); if (!channel || !channel.isTextBased() || !channel.isSendable()) return message.reply("Usage: `!welcome channel #channel`"); cfg.channelId = channel.id; welcomeSettings[id] = cfg; saveWelcomeSettings(); return message.reply("Welcome channel saved: " + channel); }
    if (sub === "title" || sub === "desc" || sub === "description") { const value = message.content.trim().split(/\s+/).slice(2).join(" "); if (!value) return message.reply("Add text after `!welcome " + sub + "`."); if (sub === "title") cfg.title = value.slice(0, 256); else cfg.description = value.slice(0, 4000); welcomeSettings[id] = cfg; saveWelcomeSettings(); return message.reply("Welcome " + (sub === "title" ? "title" : "description") + " updated."); }
    if (sub === "image") { const url = args.slice(2).join(" ") || ""; if (url && !/^https?:\/\//i.test(url)) return message.reply("Use a direct image URL beginning with https:// or http://."); cfg.image = url; welcomeSettings[id] = cfg; saveWelcomeSettings(); return message.reply(url ? "Welcome banner image saved." : "Welcome banner image removed."); }
    if (sub === "color" || sub === "colour") { const value = (args[2] || "").replace(/^#/, ""); if (!/^[0-9a-f]{6}$/i.test(value)) return message.reply("Use a 6-digit hex colour, e.g. `!welcome color #7C4DFF`."); cfg.color = value; welcomeSettings[id] = cfg; saveWelcomeSettings(); return message.reply("Welcome embed colour updated."); }
    if (sub === "footer") { const value = message.content.trim().split(/\s+/).slice(2).join(" "); if (!value) return message.reply("Add footer text after `!welcome footer`."); cfg.footer = value.slice(0, 2048); welcomeSettings[id] = cfg; saveWelcomeSettings(); return message.reply("Welcome footer updated."); }
    if (sub === "avatar") { const value = (args[2] || "").toLowerCase(); if (!["on", "off"].includes(value)) return message.reply("Use `!welcome avatar on` or `!welcome avatar off`."); cfg.avatar = value === "on"; welcomeSettings[id] = cfg; saveWelcomeSettings(); return message.reply("Member avatar " + (cfg.avatar ? "enabled." : "disabled.")); }
    if (sub === "preview") return message.reply({ embeds: [getWelcomeEmbed(message.member)] });
    if (sub === "reset") { welcomeSettings[id] = { channelId: cfg.channelId, enabled: cfg.enabled, title: DEFAULT_WELCOME_TITLE, description: DEFAULT_WELCOME_DESCRIPTION, image: DEFAULT_WELCOME_IMAGE, color: "7C4DFF", footer: "{server}", avatar: true }; saveWelcomeSettings(); return message.reply("Welcome settings reset to the luxury default."); }
    return message.reply("**Welcome setup**\n`!welcome channel #channel`\n`!welcome title Your title`\n`!welcome desc Your main description`\n`!welcome image https://image-url`\n`!welcome color #7C4DFF`\n`!welcome footer Your footer`\n`!welcome avatar on/off`\n`!welcome preview`\n`!welcome on/off`\n`!welcome reset`\n\n**Placeholders:** `{user}`, `{username}`, `{server}`, `{count}`.");
  }

  if (command === "!logs") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) {
      return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Permission denied", "You need **Manage Server** permission.")] });
    }
    if ((args[1] || "").toLowerCase() === "setup") {
      try {
        const result = await setupLogChannels(message.guild);
        return message.reply({ embeds: [embed("<:green_check:1581300414131867779> Permanent logs created", "Created category " + result.category + " with 6 separate log channels. Automatic logging is now enabled. Settings are stored on Railway /data persistent volume.")] });
      } catch (error) {
        return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Logs setup failed", String(error.message || error))] });
      }
    }
    if (args[1] === "on") {
      if (!logChannels.has(message.guild.id)) return message.reply({ embeds: [embed("<a:config:1581298831260254241> Logs not configured", "First run !logs setup or set a channel with !logs #channel.")] });
      logsEnabled.add(message.guild.id);
      logSettings[message.guild.id] = { ...(logSettings[message.guild.id] || {}), channelId: logChannels.get(message.guild.id), enabled: true };
      try { saveLogSettings(); } catch (error) { logsEnabled.delete(message.guild.id); return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Save failed", "Could not save log settings to persistent storage.")] }); }
      return message.reply({ embeds: [embed("<:green_check:1581300414131867779> Server logs enabled", "Automatic logs are enabled.")] });
    }
    if (args[1] === "off") {
      logsEnabled.delete(message.guild.id);
      logSettings[message.guild.id] = { ...(logSettings[message.guild.id] || {}), channelId: logChannels.get(message.guild.id) || null, enabled: false };
      try { saveLogSettings(); } catch (error) { console.error("[LOGS] Settings save failed:", error); }
      return message.reply({ embeds: [embed("<:statusdown:1581998344547336264> Server logs disabled", "Logging has been turned off.")] });
    }
    const target = message.mentions.channels.first()
      || message.guild.channels.cache.find(c => c.isTextBased() && c.name.toLowerCase() === args.slice(1).join("-").toLowerCase())
      || message.guild.channels.cache.find(c => c.isTextBased() && c.name.toLowerCase() === args.slice(1).join(" ").toLowerCase());
    if (target && target.isTextBased()) {
      logChannels.set(message.guild.id, target.id);
      logSettings[message.guild.id] = { ...(logSettings[message.guild.id] || {}), channelId: target.id, enabled: logsEnabled.has(message.guild.id) };
      try { saveLogSettings(); } catch (error) { logChannels.delete(message.guild.id); return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Save failed", "Could not save log channel. Check Railway persistent storage.")] }); }
      return message.reply({ embeds: [embed("<:ms_statusup:1581298354539733153> Log channel saved", "Log channel: " + target + "\nUse !logs on to enable logs.")] });
    }
    return message.reply({ embeds: [embed("<a:config:1581298831260254241> Logs setup", "Use !logs setup to create the full category and channels automatically, !logs #channel for one channel, or !logs on/off.")] });
  }

  if (command === "!ticket") {
    const sub = (args[1] || "").toLowerCase();
    const config = ticketConfigs.get(message.guild.id);
    const isAdmin = message.member.permissions.has(PermissionsBitField.Flags.ManageGuild);
    const isTicket = message.channel.topic && message.channel.topic.startsWith("empyre-ticket:");
    const ticketSupportRoleId = isTicket ? message.channel.topic.split(":")[2] : config?.supportRoleId;
    const isSupport = message.member.permissions.has(PermissionsBitField.Flags.ManageChannels) || (ticketSupportRoleId && message.member.roles.cache.has(ticketSupportRoleId));

    if (sub === "setup") {
      if (!isAdmin) return message.reply({ embeds: [ticketEmbed("Permission denied", "Manage Server permission is required.")] });
      const role = message.mentions.roles.first();
      if (!role) return message.reply({ embeds: [ticketEmbed("Ticket setup", "Use `!ticket setup @SupportRole`. I will create a Tickets category if needed.")] });
      let category = message.guild.channels.cache.find(c => c.type === 4 && c.name.toLowerCase() === "tickets");
      if (!category) category = await message.guild.channels.create({ name: "Tickets", type: 4, reason: "Zoya ticket system setup" });
      ticketConfigs.set(message.guild.id, { categoryId: category.id, supportRoleId: role.id });
      saveTicketConfigs();
      return message.reply({ embeds: [ticketEmbed("<:green_check:1581300414131867779> Ticket system configured", "Category: " + category.name + "\nSupport team: " + role + "\nNow run `!ticket panel` in the channel where members should open tickets.")] });
    }
    if (sub === "panel") {
      if (!isAdmin) return message.reply({ embeds: [ticketEmbed("Permission denied", "Manage Server permission is required.")] });
      if (!config) return message.reply({ embeds: [ticketEmbed("Setup required", "First run `!ticket setup @SupportRole`.")] });
      const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("empyre_ticket_open:" + config.categoryId + ":" + config.supportRoleId).setLabel("Create Ticket").setEmoji({ id: "1581299164925665381", name: "1stplace" }).setStyle(ButtonStyle.Primary));
      return message.channel.send({ embeds: [ticketEmbed("<:vm_announce:1581298965343899698> ZOYA SUPPORT CENTER", "━━━━━━━━━━━━━━━━━━━━━━\n<a:article_gif:1581998449178714226> **Welcome to Zoya Support!**\n\n<:1stplace:1581299164925665381> **Kisi bhi help ke liye yahan ticket open karein.**\n<:crystal:1581299669210767541> Need help with Premium purchase, Staff Application, Bot Support ya kisi aur issue? Our support team aapki help karegi.\n\n<a:config:1581298831260254241> **Kaise start karein?**\n<:green_check:1581300414131867779> Neeche **Create Ticket** button press karein.\n<:ms_statusup:1581298354539733153> Apni problem describe karein.\n<:ms_statusup:1581298354539733153> Support staff aapse baat karke guide karenge.\n\n<:green_check:1581300414131867779> **Your ticket is private** — sirf aap aur authorized support team ise dekh sakte hain.\n<a:config:1581298831260254241> Support staff will assist you.\n━━━━━━━━━━━━━━━━━━━━━━")], components: [row] });
    }
    if (!isTicket) return message.reply({ embeds: [ticketEmbed("Ticket commands", "`!ticket setup @SupportRole` — Configure (Admin)\n`!ticket panel` — Post panel (Admin)\nInside a ticket: `!ticket claim`, `!ticket close`, `!ticket reopen`, `!ticket add @member`, `!ticket remove @member`, `!ticket delete`.")] });
    const ownerId = message.channel.topic.split(":")[1];
    if (sub === "claim") {
      if (!isSupport) return message.reply({ embeds: [ticketEmbed("Permission denied", "Only support staff can claim tickets.")] });
      ticketClaims.set(message.channel.id, message.author.id);
      return message.channel.send({ embeds: [ticketEmbed("<:1stplace:1581299164925665381> Ticket claimed", "Claimed by " + message.author + ".")] });
    }
    if (sub === "close") {
      if (!isSupport && message.author.id !== ownerId) return message.reply({ embeds: [ticketEmbed("Permission denied", "Only the ticket owner or support staff can close it.")] });
      await message.channel.permissionOverwrites.edit(ownerId, { ViewChannel: true, SendMessages: false }).catch(() => {});
      return message.channel.send({ embeds: [ticketEmbed("<:statusdown:1581998344547336264> Ticket closed", "Closed by " + message.author + ". Support staff can reopen it with !ticket reopen or /ticket reopen.")] });
    }
    if (sub === "reopen") {
      if (!isSupport) return message.reply({ embeds: [ticketEmbed("Permission denied", "Only support staff can reopen tickets.")] });
      await message.channel.permissionOverwrites.edit(ownerId, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true }).catch(() => {});
      return message.channel.send({ embeds: [ticketEmbed("<:ms_statusup:1581298354539733153> Ticket reopened", "Reopened by " + message.author + ".")] });
    }
    if (sub === "delete") {
      if (!isSupport) return message.reply({ embeds: [ticketEmbed("Permission denied", "Only support staff can delete tickets.")] });
      await message.channel.send({ embeds: [ticketEmbed("Ticket deleting", "This channel will be deleted in 5 seconds.")] });
      intentionalChannelDeletes.add(message.channel.id);
      setTimeout(() => message.channel.delete("Ticket deleted by support").catch(() => { intentionalChannelDeletes.delete(message.channel.id); }), 5000);
      return;
    }
    if (sub === "add" || sub === "remove") {
      const target = message.mentions.members.first();
      if (!isSupport || !target) return message.reply({ embeds: [ticketEmbed("Usage", "Support staff: use `!ticket add @member` or `!ticket remove @member`.")] });
      const allow = sub === "add";
      await message.channel.permissionOverwrites.edit(target.id, { ViewChannel: allow, SendMessages: allow, ReadMessageHistory: allow }).catch(() => {});
      return message.channel.send({ embeds: [ticketEmbed(allow ? "Member added" : "Member removed", target.user.tag + (allow ? " can access this ticket." : " no longer has access."))] });
    }
    return message.reply({ embeds: [ticketEmbed("Ticket commands", "`!ticket claim` • `!ticket close` • `!ticket reopen` • `!ticket add @member` • `!ticket remove @member` • `!ticket delete`")] });
  }

  if (command === "!music") {
    const sub = (args[1] || "help").toLowerCase();
    const gid = message.guild.id;
    const voice = message.member.voice.channel;
    let player = client.lavalink.getPlayer(gid);

    if (sub === "play") {
      const query = args.slice(2).join(" ").trim();
      if (!query) return message.reply({ embeds: [embed("Music", "Use `!music play <song or music URL>`.")] });
      if (!voice) return message.reply({ embeds: [embed("Join voice first", "Join a voice channel before playing music.")] });
      if (!voice.joinable || !voice.speakable) return message.reply({ embeds: [embed("Voice permissions missing", "I need **Connect** and **Speak** permissions.")] });
      if (!client.lavalink.useable) return message.reply({ embeds: [embed("Music node connecting", "Lavalink is not connected yet. Try again in a few seconds.")] });
      try {
        player = player || client.lavalink.createPlayer({
          guildId: gid, voiceChannelId: voice.id, textChannelId: message.channel.id,
          selfDeaf: false, selfMute: false, volume: musicVolumes.get(gid) ?? DEFAULT_MUSIC_VOLUME
        });
        if (player.voiceChannelId !== voice.id) await player.changeVoiceState({ voiceChannelId: voice.id });
        await player.connect();
        const result = await resolveMusicRequest(player, query, message.author);
        if (!result?.tracks?.length) return message.reply({ embeds: [embed("No playable music found", "No enabled source returned playable tracks. Try another title or link.")] });
        const queued = await enqueueMusicResult(player, result, message.author);
        const playlist = result.tracks.length > 1 || result.loadType === "playlist";
        return message.reply({ embeds: [embed(queued.started ? "Starting music" : "Added to queue",
          "**" + queued.title + "**" + (playlist ? "\nTracks added: **" + queued.added + "** (maximum 100 per request)." : "") +
          (queued.started ? "\nConnecting to the audio source..." : ""))] });
      } catch (error) {
        console.error("[LAVALINK MUSIC]", error);
        return message.reply({ embeds: [embed("Music error", error.message || "Could not load this track. Check Lavalink and voice permissions.")] });
      }
    }

    if (!player) return message.reply({ embeds: [embed("Nothing playing", "Start music with `!music play <song>`.")] });
    if (sub === "pause") { if (!player.playing) return message.reply({ embeds: [embed("Nothing playing", "Nothing to pause.")] }); await player.pause(); return message.reply({ embeds: [embed("Paused", "Use `!music resume`.")] }); }
    if (sub === "resume") { if (!player.paused) return message.reply({ embeds: [embed("Not paused", "Playback is not paused.")] }); await player.resume(); return message.reply({ embeds: [embed("Resumed", "Playback resumed.")] }); }
    if (sub === "skip") { if (!player.queue.current) return message.reply({ embeds: [embed("Nothing playing", "Nothing to skip.")] }); await player.skip(); return message.reply({ embeds: [embed("Skipped", "Moving to the next track.")] }); }
    if (sub === "stop") { await player.stopPlaying(true, false); await player.disconnect(); return message.reply({ embeds: [embed("Stopped", "Playback stopped, queue cleared, and I left voice.")] }); }
    if (sub === "queue") {
      const current = player.queue.current;
      const tracks = Array.isArray(player.queue.tracks) ? player.queue.tracks : [];
      const upcoming = tracks.slice(0, 10).map((track, index) => "**" + (index + 1) + ".** " + (track.info?.title || "Unknown track")).join("\n");
      return message.reply({ embeds: [embed("Music Queue", (current ? "**Now Playing:** " + current.info.title : "**Nothing is playing**") + (upcoming ? "\n\n**Up Next:**\n" + upcoming : "\n\nQueue is empty."))] });
    }
    if (sub === "shuffle") {
      if (!Array.isArray(player.queue.tracks) || player.queue.tracks.length < 2) return message.reply({ embeds: [embed("Shuffle", "Add at least two upcoming tracks first.")] });
      if (typeof player.queue.shuffle !== "function") return message.reply({ embeds: [embed("Shuffle unavailable", "This Lavalink queue version does not expose shuffle.")] });
      await player.queue.shuffle();
      return message.reply({ embeds: [embed("Shuffled", "Upcoming tracks have been shuffled.")] });
    }
    if (sub === "nowplaying" || sub === "np") {
      const track = player.queue.current;
      return message.reply({ embeds: [embed("Now Playing", track ? "**" + track.info.title + "**" : "Nothing is playing.")] });
    }
    if (sub === "loop") {
      const mode = (args[2] || "off").toLowerCase();
      if (!["off", "track", "queue"].includes(mode)) return message.reply({ embeds: [embed("Loop", "Use `!music loop off|track|queue`.")] });
      player.setRepeatMode(mode);
      return message.reply({ embeds: [embed("Loop updated", "Loop mode: **" + mode + "**.")] });
    }
    if (sub === "volume") {
      if (args[2] === undefined) return message.reply({ embeds: [embed("Volume", "Current volume: **" + player.volume + "%**.")] });
      const volume = Number(args[2]);
      const maxVolume = isPremiumGuild(gid) ? 500 : 100;
      if (!Number.isInteger(volume) || volume < 0 || volume > maxVolume) return message.reply({ embeds: [embed("Invalid volume", isPremiumGuild(gid) ? "Premium servers can use 0 to 500." : "Free servers can use 0 to 100. Premium unlocks up to 500%.")] });
      musicVolumes.set(gid, volume);
      await player.setVolume(volume);
      return message.reply({ embeds: [embed("Volume updated", "Volume: **" + volume + "%**.")] });
    }
    return message.reply({ embeds: [embed("Zoya Music", "`!music play <song / YouTube URL / Spotify URL>`\n`!music pause` / `resume` / `skip` / `stop`\n`!music queue` / `nowplaying` / `shuffle`\n`!music loop off|track|queue`\n`!music volume 0-100`")] });
  }

  if (command === "!purge") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageMessages)) {
      return message.reply({ embeds: [embed("<:red_x:1581997772964499490> Permission denied", "You need **Manage Messages** permission to purge messages.")] });
    }

    const amount = Number(args[1]);
    if (!Number.isInteger(amount) || amount < 1 || amount > 500) {
      return message.reply({ embeds: [embed("<a:config:1581298831260254241>️ Purge usage", "Use **!purge 1** to **!purge 500**.")] });
    }

    await message.delete().catch(() => {});
    let removed = 0;
    let remaining = amount;
    while (remaining > 0) {
      const batchSize = Math.min(100, remaining);
      const batch = await message.channel.messages.fetch({ limit: batchSize });
      if (!batch.size) break;
      const deleted = await message.channel.bulkDelete(batch, true);
      removed += deleted.size;
      remaining -= batch.size;
      if (batch.size < batchSize) break;
    }

    sendLog(message.guild, "<:caze_wrench:1581597032752087101> Moderation • Messages purged",
      "**Moderator:** " + message.author.tag + " (" + message.author.id + ")\n" +
      "**Channel:** " + message.channel + "\n**Messages deleted:** " + removed);
    const notice = await message.channel.send({ embeds: [embed("<:green_check:1581300414131867779> Purge completed", "Deleted **" + removed + "** messages.")] });
    setTimeout(() => notice.delete().catch(() => {}), 5000);
    return;
  }

  if (message.content.startsWith(PREFIX)) return;


  // Player AI is independent from the existing !ai system and always sends plain text.
  if (playerAiEnabled.has(message.guild.id)) {
    const playerKey = message.guild.id + ":" + message.author.id;
    const lastPlayerReply = playerAiCooldowns.get(playerKey) || 0;
    if (Date.now() - lastPlayerReply < 2500) return;
    playerAiCooldowns.set(playerKey, Date.now());
    const history = (playerAiConversations.get(playerKey) || []).slice(-12);
    const prompt = [
      "You are ZOYA Bot's Player AI, a friendly, casual Discord friend.",
      "Chat naturally, like a real friendly person. Understand and reply in English, Hindi, or Hinglish, matching the member's language and style.",
      "Do not sound formal or robotic. Keep replies short and conversational unless asked for detail.",
      "Casual gaali/profanity is allowed in Player AI when it fits the conversation. Match the member\u2019s Hindi/Hinglish/English tone and use mild or common swear words naturally, especially in friendly joking/banter; do not force gaali into every reply. Never use slurs, hateful abuse, threats, or targeted degrading harassment.",
      "Use occasional Discord Nitro custom emojis only when they fit; never use Unicode emoji. Never use embeds, titles, or formatted cards.",
      "Never claim to perform actions, access private data, or see things you cannot access. Keep conversation safe and respectful.",
      "Conversation history:",
      ...history.map(item => item.role.toUpperCase() + ": " + item.text),
      "MEMBER: " + message.content
    ].join("\n");
    try {
      await message.channel.sendTyping().catch(() => {});
      const answer = await generateAIText(prompt);
      if (!playerAiEnabled.has(message.guild.id) || !answer) return;
      history.push({ role: "user", text: message.content.slice(0, 2500) });
      history.push({ role: "model", text: answer.slice(0, 4000) });
      playerAiConversations.set(playerKey, history.slice(-12));
      const chunks = answer.match(/[\s\S]{1,1850}/g) || [answer];
      for (const chunk of chunks) {
        if (!playerAiEnabled.has(message.guild.id)) return;
        await rawChannelSend({ content: chunk });
      }
    } catch (error) {
      console.error("[PLAYER AI] Gemini error:", error);
      await rawChannelSend({ content: "Sorry yaar, abhi reply generate nahi ho paya. Please try again in a moment. <:statusdown:1581998344547336264>" }).catch(() => {});
    }
    return;
  }

  // AI Chat is available in any server after an administrator enables it with !ai on.
  if (!aiEnabled.has(message.guild.id)) return;
  const userKey = message.guild.id + ":" + message.author.id;
  const stopText = message.content.trim().toLowerCase().replace(/[.!?,]+$/g, "");
  if (/^(stop|stop it|stop now|stop replying|stop responding|dont reply|do not reply|shut up|be quiet|quiet|pause|bas karo|bas kar|chup|chup ho jao|band ho jao|ruk jao|reply mat karo|message mat karo|ab reply mat karna)$/.test(stopText)) {
    aiPausedUsers.add(userKey);
    aiConversations.delete(userKey);
    aiRequestVersions.set(userKey, (aiRequestVersions.get(userKey) || 0) + 1);
    return message.reply({ embeds: [embed("<:statusdown:1581998344547336264> AI paused", "Okay. I will stop replying to you. Say resume when you want me to talk again.")] });
  }
  if (aiPausedUsers.has(userKey)) {
    if (!/^(resume|start again|continue|unpause|baat karo|phir se bolo|ab bolo)$/.test(stopText)) return;
    aiPausedUsers.delete(userKey);
    return message.reply({ embeds: [embed("<a:online:1581298615928885379> AI resumed", "I am listening again. What would you like help with?")] });
  }
  const last = cooldowns.get(userKey) || 0;
  if (Date.now() - last < 2500) return;
  cooldowns.set(userKey, Date.now());
  const version = (aiRequestVersions.get(userKey) || 0) + 1;
  aiRequestVersions.set(userKey, version);
  const history = (aiConversations.get(userKey) || []).slice(-16);
  const prompt = [
    "You are Zoya Bot, a friendly and accurate Discord assistant.",
    "Use the conversation history to understand context. Reply in the language and tone used by the member; use natural Hinglish when they use Hinglish.",
    "Be concise by default. Never claim you performed Discord actions or accessed live/private data unless a tool actually did so.",
    "Conversation history:",
    ...history.map(item => item.role.toUpperCase() + ": " + item.text),
    "MEMBER: " + message.content
  ].join("\n");
  try {
    await message.channel.sendTyping();
    const answer = await generateAIText(prompt);
    if (aiPausedUsers.has(userKey) || aiRequestVersions.get(userKey) !== version || !aiEnabled.has(message.guild.id)) return;
    if (!answer) return;
    history.push({ role: "user", text: message.content.slice(0, 3000) });
    history.push({ role: "model", text: answer.slice(0, 5000) });
    aiConversations.set(userKey, history.slice(-16));
    const chunks = answer.match(/[\s\S]{1,1850}/g) || [answer];
    for (const chunk of chunks) {
      if (aiPausedUsers.has(userKey) || aiRequestVersions.get(userKey) !== version) return;
      await message.channel.send({ embeds: [embed("<a:config:1581298831260254241> Zoya AI", chunk)] });
    }
  } catch (error) {
    if (aiRequestVersions.get(userKey) !== version || aiPausedUsers.has(userKey)) return;
    console.error("[AI CHAT] Gemini error:", error);
    message.channel.send({ embeds: [embed("<:red_x:1581997772964499490> AI temporarily unavailable", "I could not process that message right now. Please try again.")] }).catch(() => {});
  }
});


async function setZoyaAutoMod(guild, enabled) {
  const me = guild.members.me || await guild.members.fetchMe();
  if (!me.permissions.has(PermissionsBitField.Flags.ManageGuild)) {
    throw new Error("I need the Manage Server permission to configure Discord AutoMod.");
  }
  const rules = await guild.autoModerationRules.fetch();
  const owned = rules.filter(rule => rule.name.startsWith("Zoya AutoMod"));
  if (!enabled) {
    for (const rule of owned.values()) await rule.delete("Zoya AutoMod disabled by administrator");
    let raidSettings = {}; try { raidSettings = JSON.parse(fs.readFileSync(persistentFile("anti-raid-settings.json"), "utf8")); } catch (_) {}
    delete raidSettings[guild.id]; fs.writeFileSync(persistentFile("anti-raid-settings.json"), JSON.stringify(raidSettings, null, 2));
    return "Zoya AutoMod is OFF. Its managed rules and Anti-Raid protection were disabled.";
  }
  const definitions = [
    { name: "Zoya AutoMod • Anti Spam", triggerType: 3, actions: [{ type: 1, metadata: { customMessage: "Please avoid spam." } }] },
    { name: "Zoya AutoMod • Anti Mention Spam", triggerType: 5, triggerMetadata: { mentionTotalLimit: 5, mentionRaidProtectionEnabled: true }, actions: [{ type: 1, metadata: { customMessage: "Too many mentions in one message." } }] },
    { name: "Zoya AutoMod • Anti Links", triggerType: 1, triggerMetadata: { regexPatterns: ["(?i)https?://\\S+", "(?i)www\\.\\S+"] }, actions: [{ type: 1, metadata: { customMessage: "Links are not allowed in this server." } }] },
    { name: "Zoya AutoMod • Anti Bad Words", triggerType: 1, triggerMetadata: { keywordFilter: ["fuck", "fucking", "shit", "bullshit", "bitch", "bastard", "asshole", "motherfucker", "madarchod", "behenchod", "bhenchod", "chutiya", "gaand", "randi", "harami"] }, actions: [{ type: 1, metadata: { customMessage: "Please keep the chat respectful. Bad language is not allowed." } }] },
    { name: "Zoya AutoMod • Anti Scam", triggerType: 1, triggerMetadata: { keywordFilter: ["free nitro", "discord gift", "steam gift card"] }, actions: [{ type: 1, metadata: { customMessage: "This message matched a scam-related keyword filter." } }] }
  ];
  for (const definition of definitions) {
    const existing = owned.find(rule => rule.name === definition.name);
    const payload = { ...definition, eventType: 1, enabled: true, exemptRoles: [], exemptChannels: [] };
    if (existing) {
      await existing.edit(payload);
      continue;
    }
    // Discord allows only one native AutoMod rule with the SPAM (trigger type 3) trigger.
    // Reuse an existing server spam rule rather than attempting to create a second one.
    if ((definition.triggerType === 3 || definition.triggerType === 5) && rules.some(rule => rule.triggerType === definition.triggerType)) continue;
    await guild.autoModerationRules.create(payload, "Zoya AutoMod setup");
  }
  let raidSettings = {}; try { raidSettings = JSON.parse(fs.readFileSync(persistentFile("anti-raid-settings.json"), "utf8")); } catch (_) {}
  raidSettings[guild.id] = true; fs.writeFileSync(persistentFile("anti-raid-settings.json"), JSON.stringify(raidSettings, null, 2));
  return "Zoya AutoMod is ON. Anti-spam, anti-mention-spam, anti-link, anti-bad-words, anti-scam, and Anti-Raid protections are enabled.";
}

client.once("clientReady", async () => {
  try {
    const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
const commands = [
      new SlashCommandBuilder().setName("rules").setDescription("Show server rules and guidelines"),
      new SlashCommandBuilder().setName("guideline").setDescription("Show Zoya Bot usage guidelines"),
      new SlashCommandBuilder().setName("automod").setDescription("Configure Discord AutoMod").addStringOption(o => o.setName("action").setDescription("on, off, or status").setRequired(true).addChoices({name:"on",value:"on"},{name:"off",value:"off"},{name:"status",value:"status"})),
      new SlashCommandBuilder().setName("help").setDescription("Show Zoya Bot commands"),
      new SlashCommandBuilder().setName("mcstatus").setDescription("Minecraft server status and live panel")
        .addSubcommand(sc => sc.setName("check").setDescription("Check a Minecraft Java server").addStringOption(o => o.setName("server").setDescription("Server IP or domain").setRequired(true).setMaxLength(255)))
        .addSubcommand(sc => sc.setName("panel").setDescription("Create an auto-restoring live status panel").addChannelOption(o => o.setName("channel").setDescription("Text channel for the panel").setRequired(true)).addStringOption(o => o.setName("server").setDescription("Minecraft server IP or domain").setRequired(true).setMaxLength(255)))
        .addSubcommand(sc => sc.setName("remove").setDescription("Remove this server live status panel")),
      new SlashCommandBuilder().setName("youtube").setDescription("Configure automatic YouTube video and live alerts")
        .addSubcommand(sc => sc.setName("add").setDescription("Track a YouTube channel").addStringOption(o => o.setName("channel_id").setDescription("YouTube channel ID (starts with UC)").setRequired(true)))
        .addSubcommand(sc => sc.setName("remove").setDescription("Stop tracking a YouTube channel").addStringOption(o => o.setName("channel_id").setDescription("YouTube channel ID").setRequired(true)))
        .addSubcommand(sc => sc.setName("list").setDescription("List tracked YouTube channels"))
        .addSubcommand(sc => sc.setName("channel").setDescription("Set the alert destination").addChannelOption(o => o.setName("channel").setDescription("Discord text channel").setRequired(true)))
        .addSubcommand(sc => sc.setName("role").setDescription("Set who gets mentioned").addRoleOption(o => o.setName("role").setDescription("Notification role").setRequired(false)).addBooleanOption(o => o.setName("everyone").setDescription("Mention @everyone").setRequired(false)))
        .addSubcommand(sc => sc.setName("on").setDescription("Enable YouTube alerts"))
        .addSubcommand(sc => sc.setName("off").setDescription("Disable YouTube alerts"))
        .addSubcommand(sc => sc.setName("test").setDescription("Send a test alert")),
      new SlashCommandBuilder().setName("premium").setDescription("View ZOYA Premium and support server")
        .addSubcommand(sc => sc.setName("bot").setDescription("Show the ZOYA support server link"))
        .addSubcommandGroup(g => g.setName("access").setDescription("Bot-owner Premium access controls")
          .addSubcommand(sc => sc.setName("give").setDescription("Grant Premium to a server (bot owner only)")
            .addStringOption(o => o.setName("server_id").setDescription("Discord server ID").setRequired(true)))),
      new SlashCommandBuilder().setName("ping").setDescription("Check bot latency"),
      new SlashCommandBuilder().setName("make").setDescription("Generate an AI image with Zoya Image Studio").addStringOption(o => o.setName("prompt").setDescription("Describe the image you want").setRequired(true).setMaxLength(1500)),
      new SlashCommandBuilder().setName("status").setDescription("Configure the auto-restoring live status message").addSubcommand(sc => sc.setName("channel").setDescription("Choose status channel").addChannelOption(o => o.setName("channel").setDescription("Text channel").setRequired(true))).addSubcommand(sc => sc.setName("on").setDescription("Enable live status")).addSubcommand(sc => sc.setName("off").setDescription("Disable live status")),
      new SlashCommandBuilder().setName("autorole").setDescription("Configure automatic role for new members").addSubcommand(sc => sc.setName("set").setDescription("Set auto-role").addRoleOption(o => o.setName("role").setDescription("Role to assign").setRequired(true))).addSubcommand(sc => sc.setName("off").setDescription("Disable auto-role")).addSubcommand(sc => sc.setName("status").setDescription("Show current auto-role")),
      new SlashCommandBuilder().setName("roleall").setDescription("Give a role to all eligible members (Admin)").addRoleOption(o => o.setName("role").setDescription("Role to assign").setRequired(true)),
      new SlashCommandBuilder().setName("antinuke").setDescription("Configure Anti-Nuke (Server Owner only)").addStringOption(o => o.setName("action").setDescription("Select action").setRequired(true).addChoices({name:"on",value:"on"},{name:"off",value:"off"},{name:"status",value:"status"})),
      new SlashCommandBuilder().setName("antinuke-notify").setDescription("Configure Anti-Nuke attack notifications").addStringOption(o => o.setName("action").setDescription("Notification setting").setRequired(true).addChoices({name:"set-channel",value:"set-channel"},{name:"on",value:"on"},{name:"off",value:"off"},{name:"status",value:"status"})).addChannelOption(o => o.setName("channel").setDescription("Text channel for attack alerts").setRequired(false)),
      new SlashCommandBuilder().setName("antinuke-whitelist").setDescription("Manage Anti-Nuke trusted users (Server Owner only)").addStringOption(o => o.setName("action").setDescription("Whitelist action").setRequired(true).addChoices({name:"add",value:"add"},{name:"remove",value:"remove"},{name:"list",value:"list"})).addUserOption(o => o.setName("user").setDescription("Trusted user").setRequired(false)),
      new SlashCommandBuilder().setName("afkvc").setDescription("Keep the bot in your current voice channel").addStringOption(o => o.setName("action").setDescription("Select action").setRequired(true).addChoices({name:"set",value:"set"},{name:"status",value:"status"},{name:"off",value:"off"})),
      new SlashCommandBuilder().setName("ai").setDescription("Enable or disable AI chat").addStringOption(o => o.setName("action").setDescription("Turn AI on or off").setRequired(true).addChoices({name:"on",value:"on"},{name:"off",value:"off"})),

      new SlashCommandBuilder().setName("server").setDescription("View server icon and information")
        .addSubcommand(sc => sc.setName("icon").setDescription("Show this server's icon"))
        .addSubcommand(sc => sc.setName("info").setDescription("Show server information")),
      new SlashCommandBuilder().setName("offline").setDescription("Publish and manage planned Zoya Bot downtime")
        .addSubcommand(sc => sc.setName("announce").setDescription("Publish a planned offline notice")
          .addStringOption(o => o.setName("start_in").setDescription("Time until downtime starts, e.g. 10m").setRequired(true).setMaxLength(16))
          .addStringOption(o => o.setName("duration").setDescription("Expected downtime length, e.g. 30m").setRequired(true).setMaxLength(16))
          .addStringOption(o => o.setName("reason").setDescription("Reason for downtime").setRequired(true).setMaxLength(1000)))
        .addSubcommand(sc => sc.setName("status").setDescription("Show the planned downtime"))
        .addSubcommand(sc => sc.setName("cancel").setDescription("Cancel the planned downtime"))
        .addSubcommand(sc => sc.setName("channel").setDescription("Set announcement channel").addChannelOption(o => o.setName("channel").setDescription("Announcement channel").setRequired(true))),
      new SlashCommandBuilder().setName("maintenance").setDescription("Publish maintenance status announcements")
        .addSubcommand(sc => sc.setName("start").setDescription("Announce maintenance start").addStringOption(o => o.setName("reason").setDescription("Reason for maintenance").setRequired(false).setMaxLength(1500)))
        .addSubcommand(sc => sc.setName("status").setDescription("Show maintenance status"))
        .addSubcommand(sc => sc.setName("end").setDescription("Announce maintenance completion"))
        .addSubcommand(sc => sc.setName("channel").setDescription("Set announcement channel").addChannelOption(o => o.setName("channel").setDescription("Announcement channel").setRequired(true))),
      new SlashCommandBuilder().setName("invite").setDescription("Configure invite tracking")
        .addSubcommandGroup(g => g.setName("tracking").setDescription("Invite tracking settings")
          .addSubcommand(sc => sc.setName("channel").setDescription("Choose the invite tracking channel").addChannelOption(o => o.setName("channel").setDescription("Text channel").setRequired(true)))
          .addSubcommand(sc => sc.setName("on").setDescription("Enable invite tracking"))
          .addSubcommand(sc => sc.setName("off").setDescription("Disable invite tracking"))
          .addSubcommand(sc => sc.setName("title").setDescription("Customize invite embed title").addStringOption(o => o.setName("text").setDescription("Title template").setRequired(true).setMaxLength(256)))
          .addSubcommand(sc => sc.setName("message").setDescription("Customize invite message").addStringOption(o => o.setName("text").setDescription("Message template").setRequired(true).setMaxLength(4000)))
          .addSubcommand(sc => sc.setName("test").setDescription("Send a test invite tracking message"))
          .addSubcommand(sc => sc.setName("status").setDescription("Show invite tracking settings")))
        .addSubcommandGroup(g => g.setName("stats").setDescription("Member invite statistics")
          .addSubcommand(sc => sc.setName("info").setDescription("Show invite usage for a member").addUserOption(o => o.setName("user").setDescription("Member to inspect").setRequired(true)))
          .addSubcommand(sc => sc.setName("leaderboard").setDescription("Show the invite usage leaderboard"))),
      new SlashCommandBuilder().setName("dm").setDescription("Send a private message to a server member").addUserOption(o=>o.setName("user").setDescription("Member to message").setRequired(true)).addStringOption(o=>o.setName("message").setDescription("Message to send").setRequired(true).setMaxLength(1800)),
      new SlashCommandBuilder().setName("dmall").setDescription("Send a private message to all non-bot server members").addStringOption(o=>o.setName("message").setDescription("Message to send").setRequired(true).setMaxLength(1800)),
      new SlashCommandBuilder().setName("warn").setDescription("Warn a server member").addUserOption(o=>o.setName("user").setDescription("Member to warn").setRequired(true)).addStringOption(o=>o.setName("reason").setDescription("Reason").setMaxLength(500)),
      new SlashCommandBuilder().setName("kick").setDescription("Kick a server member").addUserOption(o=>o.setName("user").setDescription("Member to kick").setRequired(true)).addStringOption(o=>o.setName("reason").setDescription("Reason").setMaxLength(500)),
      new SlashCommandBuilder().setName("ban").setDescription("Ban a server member").addUserOption(o=>o.setName("user").setDescription("Member to ban").setRequired(true)).addStringOption(o=>o.setName("reason").setDescription("Reason").setMaxLength(500)),
      new SlashCommandBuilder().setName("timeout").setDescription("Timeout a member").addUserOption(o=>o.setName("user").setDescription("Member to timeout").setRequired(true)).addIntegerOption(o=>o.setName("minutes").setDescription("Duration in minutes (1-40320)").setMinValue(1).setMaxValue(40320).setRequired(true)).addStringOption(o=>o.setName("reason").setDescription("Reason").setMaxLength(500)),
      new SlashCommandBuilder().setName("untimeout").setDescription("Remove a member timeout").addUserOption(o=>o.setName("user").setDescription("Member").setRequired(true)),
      new SlashCommandBuilder().setName("lock").setDescription("Lock this text channel"),
      new SlashCommandBuilder().setName("unlock").setDescription("Unlock this text channel"),
      new SlashCommandBuilder().setName("slowmode").setDescription("Set channel slowmode").addIntegerOption(o=>o.setName("seconds").setDescription("0-21600 seconds").setMinValue(0).setMaxValue(21600).setRequired(true)),
      new SlashCommandBuilder().setName("ticket").setDescription("Set up and manage private support tickets")
        .addSubcommand(sc => sc.setName("setup").setDescription("Configure ticket category and support role").addRoleOption(o => o.setName("role").setDescription("Support team role").setRequired(true)))
        .addSubcommand(sc => sc.setName("panel").setDescription("Post the ticket creation panel"))
        .addSubcommand(sc => sc.setName("claim").setDescription("Claim this ticket"))
        .addSubcommand(sc => sc.setName("close").setDescription("Close this ticket without deleting it"))
        .addSubcommand(sc => sc.setName("reopen").setDescription("Reopen a closed ticket"))
        .addSubcommand(sc => sc.setName("add").setDescription("Give a member access to this ticket").addUserOption(o => o.setName("user").setDescription("Member to add").setRequired(true)))
        .addSubcommand(sc => sc.setName("remove").setDescription("Remove a member's access to this ticket").addUserOption(o => o.setName("user").setDescription("Member to remove").setRequired(true)))
        .addSubcommand(sc => sc.setName("delete").setDescription("Delete this ticket channel")),
      new SlashCommandBuilder().setName("welcome").setDescription("Customize the server welcome message")
        .addSubcommand(sc => sc.setName("on").setDescription("Enable welcome messages"))
        .addSubcommand(sc => sc.setName("off").setDescription("Disable welcome messages"))
        .addSubcommand(sc => sc.setName("channel").setDescription("Choose the welcome channel").addChannelOption(o => o.setName("channel").setDescription("Welcome text channel").setRequired(true)))
        .addSubcommand(sc => sc.setName("title").setDescription("Set welcome embed title").addStringOption(o => o.setName("text").setDescription("New welcome title").setRequired(true).setMaxLength(256)))
        .addSubcommand(sc => sc.setName("description").setDescription("Set welcome message text").addStringOption(o => o.setName("text").setDescription("New welcome description").setRequired(true).setMaxLength(4000)))
        .addSubcommand(sc => sc.setName("image").setDescription("Set or remove welcome banner").addStringOption(o => o.setName("url").setDescription("Direct image URL; leave empty to remove").setRequired(false)))
        .addSubcommand(sc => sc.setName("color").setDescription("Set embed colour").addStringOption(o => o.setName("hex").setDescription("Six-digit hex colour, e.g. #7C4DFF").setRequired(true)))
        .addSubcommand(sc => sc.setName("footer").setDescription("Set welcome embed footer").addStringOption(o => o.setName("text").setDescription("Footer text").setRequired(true).setMaxLength(2048)))
        .addSubcommand(sc => sc.setName("avatar").setDescription("Show or hide the joining member avatar").addBooleanOption(o => o.setName("enabled").setDescription("Show member avatar").setRequired(true)))
        .addSubcommand(sc => sc.setName("preview").setDescription("Preview the welcome embed"))
        .addSubcommand(sc => sc.setName("reset").setDescription("Restore luxury welcome defaults")),
      new SlashCommandBuilder().setName("logs").setDescription("Configure server logs").addSubcommand(sc => sc.setName("setup").setDescription("Create automatic log category and channels")).addSubcommand(sc => sc.setName("on").setDescription("Enable logs")).addSubcommand(sc => sc.setName("off").setDescription("Disable logs")).addSubcommand(sc => sc.setName("channel").setDescription("Set log channel").addChannelOption(o => o.setName("channel").setDescription("Text channel").setRequired(true))),
      new SlashCommandBuilder().setName("announce").setDescription("Send a custom server announcement").addChannelOption(o => o.setName("channel").setDescription("Destination text channel").setRequired(true)).addStringOption(o => o.setName("title").setDescription("Announcement title").setRequired(true).setMaxLength(256)).addStringOption(o => o.setName("message").setDescription("Announcement message").setRequired(true).setMaxLength(4000)).addStringOption(o => o.setName("color").setDescription("Hex colour, e.g. 7C4DFF").setMaxLength(7)).addBooleanOption(o => o.setName("everyone").setDescription("Mention @everyone")),
      new SlashCommandBuilder().setName("purge").setDescription("Delete recent messages").addIntegerOption(o => o.setName("amount").setDescription("1 to 500").setMinValue(1).setMaxValue(500).setRequired(true)),
      new SlashCommandBuilder().setName("music").setDescription("Music player controls")
        .addSubcommand(sc => sc.setName("play").setDescription("Play a song or music URL").addStringOption(o => o.setName("query").setDescription("Song name or music URL").setRequired(true)))
        .addSubcommand(sc => sc.setName("pause").setDescription("Pause the current song"))
        .addSubcommand(sc => sc.setName("resume").setDescription("Resume the paused song"))
        .addSubcommand(sc => sc.setName("skip").setDescription("Skip the current song"))
        .addSubcommand(sc => sc.setName("stop").setDescription("Stop music, clear the queue and leave voice"))
        .addSubcommand(sc => sc.setName("vol").setDescription("Set or view music volume (Premium up to 500%)").addIntegerOption(o => o.setName("percent").setDescription("Volume: 0-100 free, 0-500 Premium").setMinValue(0).setMaxValue(500).setRequired(false)))
        .addSubcommand(sc => sc.setName("queue").setDescription("Show the music queue"))
        .addSubcommand(sc => sc.setName("nowplaying").setDescription("Show the currently playing song"))
        .addSubcommand(sc => sc.setName("shuffle").setDescription("Shuffle upcoming songs"))
        .addSubcommand(sc => sc.setName("loop").setDescription("Set music repeat mode").addStringOption(o => o.setName("mode").setDescription("Repeat mode").setRequired(true).addChoices({name:"Off",value:"off"},{name:"Track",value:"track"},{name:"Queue",value:"queue"}))),
      new SlashCommandBuilder().setName("giveaway").setDescription("Create and manage custom giveaways")
        .addSubcommand(sc => sc.setName("start").setDescription("Start a giveaway")
          .addStringOption(o => o.setName("duration").setDescription("Duration such as 30m, 2h, or 1d (max 30d)").setRequired(true))
          .addIntegerOption(o => o.setName("winners").setDescription("Number of winners (1-20)").setMinValue(1).setMaxValue(20).setRequired(true))
          .addStringOption(o => o.setName("prize").setDescription("Giveaway prize").setRequired(true).setMaxLength(200))
          .addStringOption(o => o.setName("title").setDescription("Custom title").setRequired(true).setMaxLength(256))
          .addStringOption(o => o.setName("description").setDescription("Main description").setRequired(true).setMaxLength(4000))
          .addChannelOption(o => o.setName("channel").setDescription("Giveaway channel").setRequired(false)))
        .addSubcommand(sc => sc.setName("end").setDescription("End a giveaway").addStringOption(o => o.setName("id").setDescription("Giveaway ID").setRequired(true)))
        .addSubcommand(sc => sc.setName("reroll").setDescription("Reroll giveaway winners").addStringOption(o => o.setName("id").setDescription("Giveaway ID").setRequired(true)))
        .addSubcommand(sc => sc.setName("cancel").setDescription("Cancel a giveaway").addStringOption(o => o.setName("id").setDescription("Giveaway ID").setRequired(true)))
        .addSubcommand(sc => sc.setName("list").setDescription("List active giveaways"))
        .addSubcommand(sc => sc.setName("help").setDescription("Show giveaway help")),
      new SlashCommandBuilder().setName("teamsetup").setDescription("Create or repair TEAM CENTER channels (Admin)"),
      new SlashCommandBuilder().setName("leaderboard").setDescription("Show the weekly team leaderboard"),
      new SlashCommandBuilder().setName("team").setDescription("Create teams and manage points")
        .addSubcommand(sc => sc.setName("create").setDescription("Create a team").addStringOption(o => o.setName("name").setDescription("Team name").setRequired(true).setMaxLength(24)))
        .addSubcommand(sc => sc.setName("invite").setDescription("Invite a member").addUserOption(o => o.setName("user").setDescription("Member to invite").setRequired(true)))
        .addSubcommand(sc => sc.setName("accept").setDescription("Accept a team invitation").addStringOption(o => o.setName("name").setDescription("Team name").setRequired(true).setMaxLength(24)))
        .addSubcommand(sc => sc.setName("info").setDescription("Show team information").addStringOption(o => o.setName("name").setDescription("Team name").setRequired(false).setMaxLength(24)))
        .addSubcommand(sc => sc.setName("members").setDescription("Show your team members"))
        .addSubcommand(sc => sc.setName("leaderboard").setDescription("Show weekly team rankings"))
        .addSubcommand(sc => sc.setName("points").setDescription("Show team points"))
        .addSubcommand(sc => sc.setName("daily").setDescription("Show daily team points"))
        .addSubcommand(sc => sc.setName("weekly").setDescription("Show weekly team points"))
        .addSubcommand(sc => sc.setName("leave").setDescription("Leave your team"))
        .addSubcommand(sc => sc.setName("kick").setDescription("Remove a teammate").addUserOption(o => o.setName("user").setDescription("Member to remove").setRequired(true)))
        .addSubcommand(sc => sc.setName("rename").setDescription("Rename your team").addStringOption(o => o.setName("name").setDescription("New team name").setRequired(true).setMaxLength(24)))
        .addSubcommand(sc => sc.setName("delete").setDescription("Delete your team"))
        .addSubcommand(sc => sc.setName("addpoints").setDescription("Admin: add team points").addStringOption(o => o.setName("team").setDescription("Team name").setRequired(true).setMaxLength(24)).addIntegerOption(o => o.setName("points").setDescription("Points to add").setRequired(true).setMinValue(1)))
        .addSubcommand(sc => sc.setName("removepoints").setDescription("Admin: remove team points").addStringOption(o => o.setName("team").setDescription("Team name").setRequired(true).setMaxLength(24)).addIntegerOption(o => o.setName("points").setDescription("Points to remove").setRequired(true).setMinValue(1)))
        .addSubcommand(sc => sc.setName("resetweekly").setDescription("Admin: reset all weekly team scores"))
    ].map(c => c.toJSON());
    await rest.put(Routes.applicationCommands(client.user.id), { body: commands });
    console.log("Registered Zoya slash commands: " + commands.map(c => "/" + c.name).join(", "));
  } catch (error) {
    console.error("Slash command registration failed:", error);
  }
});


client.on("interactionCreate", async interaction => {
  // Apply the same branded embed formatting to slash commands and component interactions.
  {
    const originalReply = interaction.reply.bind(interaction);
    const originalEditReply = interaction.editReply.bind(interaction);
    const asZoyaEmbed = payload => {
      if (typeof payload === "string") return { embeds: [embed(zoyaReplyEmoji(payload, interaction.commandName) + " Zoya Bot", payload)] };
      if (payload && typeof payload === "object" && typeof payload.content === "string" && !payload.embeds?.length) {
        const { content, ...rest } = payload;
        return { ...rest, embeds: [embed(zoyaReplyEmoji(content, interaction.commandName) + " Zoya Bot", content)] };
      }
      return decorateZoyaEmbeds(payload, interaction.commandName);
    };
    interaction.reply = payload => originalReply(asZoyaEmbed(payload));
    interaction.editReply = payload => originalEditReply(asZoyaEmbed(payload));
    const originalFollowUp = interaction.followUp.bind(interaction);
    interaction.followUp = payload => originalFollowUp(asZoyaEmbed(payload));
  }
  if (interaction.isButton() && interaction.customId.startsWith("empyre_giveaway_enter:")) {
    try { if (await handleGiveawayButton(interaction, client)) return; }
    catch (error) { console.error("Giveaway button failed:", error); if (!interaction.replied && !interaction.deferred) await interaction.reply({ content: "Could not enter this giveaway. Please try again.", ephemeral: true }).catch(() => {}); }
  }

  if (interaction.isButton() && interaction.customId.startsWith("empyre_ticket_open:")) {
    const guild = interaction.guild;
    const [, categoryId, supportRoleId] = interaction.customId.split(":");
    const config = { categoryId, supportRoleId };
    const existing = guild.channels.cache.find(c => c.topic && c.topic.startsWith("empyre-ticket:" + interaction.user.id + ":"));
    if (existing) return interaction.reply({ embeds: [ticketEmbed("You already have a ticket", "Your ticket: " + existing)], ephemeral: true });
    const category = guild.channels.cache.get(config.categoryId);
    const role = guild.roles.cache.get(config.supportRoleId);
    if (!category || !role) return interaction.reply({ embeds: [ticketEmbed("Ticket setup needs repair", "Ask an admin to run `!ticket setup @SupportRole` again.")], ephemeral: true });
    await interaction.deferReply({ ephemeral: true });
    try {
      const username = interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 18) || "member";
      const channel = await guild.channels.create({
        name: "ticket-" + username, type: 0, parent: category.id,
        topic: "empyre-ticket:" + interaction.user.id + ":" + role.id + ":" + interaction.user.username,
        permissionOverwrites: [
          { id: guild.roles.everyone.id, deny: [PermissionsBitField.Flags.ViewChannel] },
          { id: interaction.user.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory, PermissionsBitField.Flags.AttachFiles] },
          { id: role.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory, PermissionsBitField.Flags.ManageMessages] },
          { id: client.user.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory, PermissionsBitField.Flags.ManageChannels] }
        ]
      });
      const controls = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("empyre_ticket_close").setLabel("Close Ticket").setEmoji({ id: "1581998344547336264", name: "statusdown" }).setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId("empyre_ticket_claim").setLabel("Claim").setEmoji({ id: "1581299164925665381", name: "1stplace" }).setStyle(ButtonStyle.Secondary)
      );
      await channel.send({ content: interaction.user.toString() + " " + role.toString(), embeds: [ticketEmbed("<a:config:1581298831260254241> Support ticket opened", "Hello " + interaction.user + "! Please describe your issue here. A support team member will help you.\n\nSupport team: " + role)], components: [controls] });
      await interaction.editReply({ embeds: [ticketEmbed("<:green_check:1581300414131867779> Ticket created", "Your private ticket: " + channel)] });
    } catch (error) {
      console.error("Ticket creation failed:", error);
      await interaction.editReply({ embeds: [ticketEmbed("Ticket creation failed", "Check that I have **Manage Channels** permission and access to the ticket category.")] });
    }
    return;
  }
  if (interaction.isButton() && (interaction.customId === "empyre_ticket_close" || interaction.customId === "empyre_ticket_claim")) {
    const channel = interaction.channel;
    if (!channel?.topic?.startsWith("empyre-ticket:")) return interaction.reply({ content: "This is not a ticket channel.", ephemeral: true });
    const config = ticketConfigs.get(interaction.guild.id);
    const ticketSupportRoleId = channel.topic.split(":")[2];
    const isSupport = interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageChannels) || (ticketSupportRoleId && interaction.member.roles.cache.has(ticketSupportRoleId));
    if (interaction.customId === "empyre_ticket_claim") {
      if (!isSupport) return interaction.reply({ embeds: [ticketEmbed("Permission denied", "Only support staff can claim tickets.")], ephemeral: true });
      ticketClaims.set(channel.id, interaction.user.id);
      return interaction.reply({ embeds: [ticketEmbed("<:1stplace:1581299164925665381> Ticket claimed", "Claimed by " + interaction.user + ".")] });
    }
    const ownerId = channel.topic.split(":")[1];
    if (!isSupport && interaction.user.id !== ownerId) return interaction.reply({ embeds: [ticketEmbed("Permission denied", "Only the ticket owner or support staff can close it.")], ephemeral: true });
    await interaction.reply({ embeds: [ticketEmbed("<:statusdown:1581998344547336264> Ticket closed", "Closed by " + interaction.user + ". This ticket will be deleted in 5 seconds.")] });
    intentionalChannelDeletes.add(channel.id);
    setTimeout(() => channel.delete("Ticket closed and deleted").catch(error => { intentionalChannelDeletes.delete(channel.id); console.error("Ticket button close delete failed:", error); }), 5000);
    return;
  }

  if (!interaction.isChatInputCommand()) return;
  const guild = interaction.guild, member = interaction.member, command = interaction.commandName === "music" ? interaction.options.getSubcommand() : interaction.commandName;
  if (command === "youtube") return youtubeNotifications.handle(interaction);
  if (command === "giveaway") return handleGiveawayInteraction(interaction, client);
  if (["team", "teamsetup", "leaderboard"].includes(command)) return handleTeamInteraction(interaction, embed);
  if (command === "mcstatus") {
    const sub = interaction.options.getSubcommand();
    if (sub === "check") {
      await interaction.deferReply();
      try {
        const statusEmbed = await fetchMinecraftStatus(interaction.options.getString("server", true));
        return interaction.editReply({ embeds: [statusEmbed] });
      } catch (error) {
        return interaction.editReply({ content: "Minecraft status check failed: " + (error?.message || error) });
      }
    }
    if (!guild) return interaction.reply({ content: "Use this command inside a server.", ephemeral: true });
    if (!member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return interaction.reply({ content: "Manage Server permission required.", ephemeral: true });
    if (sub === "panel") {
      const channel = interaction.options.getChannel("channel", true);
      const serverAddress = interaction.options.getString("server", true);
      if (!channel.isTextBased() || !channel.isSendable()) return interaction.reply({ content: "Choose a sendable text channel.", ephemeral: true });
      await interaction.deferReply({ ephemeral: true });
      const previousConfig = minecraftPanelSettings[guild.id] ? { ...minecraftPanelSettings[guild.id] } : null;
      try {
        // Validate the server first, then create the panel and persist only after Discord accepts the message.
        await fetchMinecraftStatus(serverAddress);
        minecraftPanelSettings[guild.id] = {
          channelId: channel.id,
          serverAddress: serverAddress.trim(),
          messageId: previousConfig?.channelId === channel.id ? (previousConfig.messageId || null) : null
        };
        saveMinecraftPanelSettings();
        const created = await refreshMinecraftPanel(guild.id, true, true);
        if (!created) throw new Error("Discord did not confirm that the panel message was created.");
        return interaction.editReply({ content: "<a:config:1581298831260254241> Minecraft live panel configured in " + channel + ". It auto-refreshes and restores if deleted." });
      } catch (error) {
        if (previousConfig) minecraftPanelSettings[guild.id] = previousConfig;
        else delete minecraftPanelSettings[guild.id];
        try { saveMinecraftPanelSettings(); } catch (saveError) { console.error("[MC PANEL] Could not roll back failed setup:", saveError); }
        console.error("[MC PANEL] Setup failed:", error?.stack || error?.message || error);
        return interaction.editReply({ content: "Minecraft panel setup failed: " + (error?.message || "Unknown error") });
      }
    }
    if (sub === "remove") {
      const cfg = minecraftPanelSettings[guild.id];
      if (!cfg) return interaction.reply({ content: "No Minecraft status panel is configured in this server.", ephemeral: true });
      delete minecraftPanelSettings[guild.id];
      saveMinecraftPanelSettings();
      if (cfg.messageId) {
        const ch = await guild.channels.fetch(cfg.channelId).catch(() => null);
        if (ch?.messages) await ch.messages.delete(cfg.messageId).catch(() => {});
      }
      return interaction.reply({ content: "<:green_check:1581300414131867779> Minecraft status panel removed.", ephemeral: true });
    }
  }

  if (command === "announce") {
    if (!member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return interaction.reply({ content: "Manage Server permission required.", ephemeral: true });
    const channel = interaction.options.getChannel("channel", true);
    if (!channel.isTextBased() || !channel.isSendable()) return interaction.reply({ content: "Choose a sendable text channel.", ephemeral: true });
    const title = interaction.options.getString("title", true);
    const body = interaction.options.getString("message", true);
    const rawColor = (interaction.options.getString("color") || "7C4DFF").replace(/^#/, "");
    if (!/^[0-9a-f]{6}$/i.test(rawColor)) return interaction.reply({ content: "Use a valid six-digit hex colour, e.g. 7C4DFF.", ephemeral: true });
    const everyone = interaction.options.getBoolean("everyone") || false;
    if (everyone && !member.permissions.has(PermissionsBitField.Flags.MentionEveryone)) return interaction.reply({ content: "Mention Everyone permission is required to use @everyone.", ephemeral: true });
    const announcement = new EmbedBuilder().setColor(parseInt(rawColor, 16)).setTitle(title).setDescription(body).setFooter({ text: "ZOYA Bot • Official Announcement" }).setTimestamp();
    try {
      await channel.send({ content: everyone ? "@everyone" : undefined, embeds: [announcement], allowedMentions: everyone ? { parse: ["everyone"] } : { parse: [] } });
      return interaction.reply({ content: "Announcement successfully sent to " + channel + ".", ephemeral: true });
    } catch (error) {
      console.error("[ANNOUNCE]", error);
      return interaction.reply({ content: "Could not send the announcement. Check ZOYA's View Channel, Send Messages and Embed Links permissions.", ephemeral: true });
    }
  }
  if (command === "guideline") {
    const guidelineEmbed = zoyaEmbed(new EmbedBuilder())
      .setColor(0x7C4DFF)
      .setTitle("<:bookandquil:1582827105513771142> Zoya Bot • Bot Guidelines")
      .setDescription(
        "**Guidelines for using Zoya Bot:**\n\n" +
        "<:ms_tick:1581299667256484012> **1. Use commands correctly** — Follow the command format shown in `!help`.\n" +
        "<:blocky_danger:1582827150749466904> **2. Don't abuse commands** — Avoid command spam or repeatedly triggering features.\n" +
        "<:discord:1581994416183181372> **3. Respect bot limits** — Follow cooldowns and usage restrictions.\n" +
        "<a:config:1581298831260254241> **4. Respect permissions** — Use admin and moderation commands only when authorized.\n" +
        "<:1stplace:1581299164925665381> **5. Keep requests appropriate** — Do not use the bot for harmful or abusive activity.\n" +
        "<:question:1582792900620845127> **6. Need help?** — Check `!help` or contact server staff."
      )
      .setFooter({ text: "Zoya Bot • Bot usage guidelines" })
      .setTimestamp();
    return interaction.reply({ embeds: [guidelineEmbed] });
  }

  if (command === "rules") {
    const rulesEmbed = zoyaEmbed(new EmbedBuilder())
      .setColor(0x7C4DFF)
      .setTitle("<:bookandquil:1582827105513771142> Zoya Bot • Rules")
      .setDescription(
        "**Please follow these server rules:**\n\n" +
        "<:ms_tick:1581299667256484012> **1. Respect everyone** — No harassment, hate speech, threats, or abusive behaviour.\n" +
        "<:blocky_danger:1582827150749466904> **2. No spam** — Avoid message flooding, repeated text, and excessive mentions.\n" +
        "<:discord:1581994416183181372> **3. No malicious links** — Do not share scams, phishing links, malware, or suspicious invites.\n" +
        "<a:config:1581298831260254241> **4. Use commands properly** — Follow command syntax and do not abuse bot features.\n" +
        "<:1stplace:1581299164925665381> **5. Respect permissions** — Do not attempt to bypass staff or server permissions.\n" +
        "<:18plus:1581298529102725181> **6. Keep it safe** — Do not share harmful or explicit content.\n\n" +
        "<:question:1582792900620845127> **Moderation:** Violations may lead to warnings, timeouts, or other staff action.\n" +
        "<a:online:1581298615928885379> **Need help?** Contact your server staff."
      )
      .setFooter({ text: "Zoya Bot • Follow the rules" })
      .setTimestamp();
    return interaction.reply({ embeds: [rulesEmbed] });
  }

  if (command === "automod") {
    if (!interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild)) return interaction.reply({ content: "You need **Manage Server** permission to manage AutoMod.", ephemeral: true });
    const action = interaction.options.getString("action");
    try {
      if (action === "status") {
        const rules = await guild.autoModerationRules.fetch();
        const active = rules.filter(rule => rule.name.startsWith("Zoya AutoMod") && rule.enabled).size;
        return interaction.reply({ content: "Zoya AutoMod: **" + (active ? "ON (" + active + " rules)" : "OFF") + "**" });
      }
      const result = await setZoyaAutoMod(guild, action === "on");
      return interaction.reply({ content: result });
    } catch (error) {
      console.error("[AUTO MOD] Slash setup failed:", error);
      return interaction.reply({ content: "AutoMod setup failed: " + String(error.message || error).slice(0, 500), ephemeral: true });
    }
  }
  if (command === "help") {
    const e = zoyaEmbed(new EmbedBuilder())
      .setColor(0x7C4DFF)
      .setTitle("<a:article_gif:1581998449178714226> ZOYA BOT • COMPLETE COMMAND GUIDE")
      .setDescription(
        "**<:amethyst:1581300245575372811> GENERAL & AI**\n" +
        "`/help`, `!help` — Open command guide\n" +
        "`/ping`, `!ping` — Check bot latency\n" +
        "`/ai action:on|off`, `!ai on|off` — Toggle AI chat\n" +
        "`/make prompt`, `!make <prompt>` — Generate an AI image\n\n" +
        "**<a:boost:1581997922742960288> WELCOME, LOGS & STATUS**\n" +
        "`/welcome` — Configure welcome messages; `!welcome ...` also works\n" +
        "`/logs on|off|channel`, `!logs ...` — Configure server logs\n" +
        "`/status on|off|channel`, `!status ...` — Auto-restoring live status\n" +
        "`/autorole set|off|status`, `!autorole ...` — Automatic member role\n" +
        "`/server icon|info`, `!server icon|info` — Server information\n\n" +
        "**<:crystal:1581299669210767541> TICKETS**\n" +
        "`/ticket setup role`, `!ticket setup @Role` — Configure ticket system\n" +
        "`/ticket panel`, `!ticket panel` — Post ticket panel\n" +
        "`/ticket claim|close|reopen|add|remove|delete` — Manage tickets\n" +
        "`!ticket claim|close|reopen|add|remove|delete` — Prefix ticket controls\n\n" +
        "**<:1stplace:1581299164925665381> INVITES & ANNOUNCEMENTS**\n" +
        "`/invite tracking ...`, `!invite tracking ...` — Configure invite tracking\n" +
        "`/invite stats info|leaderboard`, `!invite info|leaderboard` — Invite statistics\n" +
        "`/offline announce|status|cancel|channel`, `!offline ...` — Planned downtime\n" +
        "`/maintenance start|status|end|channel`, `!maintenance ...` — Maintenance notices\n\n" +
        "**<:caze_wrench:1581597032752087101> MODERATION & SECURITY**\n" +
        "`/automod action:on|off|status` — Configure Discord AutoMod\n" +
        "`/purge amount`, `!purge amount` — Delete recent messages\n" +
        "`/warn`, `/kick`, `/ban`, `/timeout`, `/untimeout` and matching `!` commands — Member moderation\n" +
        "`/lock`, `/unlock`, `/slowmode` and `!lock`, `!unlock`, `!slowmode` — Channel controls\n" +
        "`/antinuke`, `!antinuke` — Server-owner Anti-Nuke control\n" +
        "`/antinuke-notify`, `!antinuke-notify` — Configure attack alerts\n`/antinuke-whitelist`, `!antinuke-whitelist` — Manage trusted users\n\n" +
        "**<a:minecreft:1581298392271691919> MUSIC & VOICE**\n" +
        "`/play`, `/pause`, `/resume`, `/skip`, `/stop`, `/vol`, `/queue`, `/nowplaying`, `/shuffle`, `/loop` — Full music controls\n" +
        "`/afkvc`, `!afkvc` — Configure persistent AFK voice connection\n\n" +
        "**<:discord:1581994416183181372> COMMUNITY**\n" +
        "`/giveaway ...`, `!giveaway ...` — Start and manage giveaways\n" +
        "`/team ...`, `!team ...` — Teams, points and leaderboard\n`/teamsetup`, `!teamsetup`, `/leaderboard`, `!leaderboard` — Setup and rankings\n" +
        "`/youtube ...`, `!youtube ...` — YouTube upload and live alerts\n" +
        "`/rules`, `!rules` — Show server rules\n" +
        "`/guideline`, `!guideline` — Show bot usage guidelines\n\n" +
        "<:vm_announce:1581298965343899698> [Join Zoya Support](https://discord.gg/GXZwVcZQ3c)"
      );
    return interaction.reply({ embeds:[e], ephemeral:true });
  }
  if (command === "premium") {
    const sub = interaction.options.getSubcommand();
    if (sub === "bot") {
      const status = guild ? (isPremiumGuild(guild.id) ? "ACTIVE" : "NOT ACTIVE") : "Use this command inside your server to view its status.";
      return interaction.reply({ embeds: [embed("ZOYA Premium", "**Support Server:** " + SUPPORT_SERVER_URL + "\n**This Server:** " + status + "\n\n**Premium:** AI Chat, Anti-Nuke, AutoMod, Invite Tracking and higher AI Image Generator limits.\n**Free:** Giveaways and all other core bot features.")], ephemeral: true });
    }
    if (interaction.user.id !== BOT_OWNER_ID) return interaction.reply({ embeds: [embed("Owner only", "Only the bot owner can grant Premium access.")], ephemeral: true });
    if (interaction.options.getSubcommandGroup() !== "access" || sub !== "give") return interaction.reply({ content: "Use /premium access give SERVER_ID.", ephemeral: true });
    const targetGuildId = interaction.options.getString("server_id", true).replace(/[^0-9]/g, "");
    if (!/^\d{17,20}$/.test(targetGuildId)) return interaction.reply({ content: "Invalid Discord server ID. Enter a 17–20 digit server ID.", ephemeral: true });
    premiumServers.add(targetGuildId);
    try { savePremiumServers(); return interaction.reply({ embeds: [embed("Premium activated", "Premium access has been enabled for server ID **" + targetGuildId + "**.")], ephemeral: true }); }
    catch (error) { premiumServers.delete(targetGuildId); console.error("[PREMIUM] Save failed:", error); return interaction.reply({ content: "Could not save Premium access. Check hosting file permissions.", ephemeral: true }); }
  }
  if (!guild) return interaction.reply({content:"Use this command in a server.",ephemeral:true});
  const premiumFeature = PREMIUM_SLASH_COMMANDS.get(command);
  if (premiumFeature) {
    const access = await canUsePremiumFeature(guild.id, interaction.user.id);
    if (!access.allowed) return interaction.reply({ embeds: [premiumVoteEmbed(premiumFeature, access.configured, access.error)], ephemeral: true });
  }
  if (command === "ping") {
    const startedAt = Date.now();
    await interaction.deferReply();
    const responseLatency = Date.now() - startedAt;
    const wsPing = Number(client.ws.ping);
    const wsText = Number.isFinite(wsPing) && wsPing >= 0 ? wsPing + " ms" : "Measuring...";
    return interaction.editReply({embeds:[zoyaEmbed(new EmbedBuilder()).setColor(0x5865F2).setTitle("Zoya Bot • Pong!").setDescription("Response latency: `"+responseLatency+" ms`\nWebSocket latency: `"+wsText+"`")]});
  }
  if (command === "make") {
    const prompt = interaction.options.getString("prompt", true).trim();
    if (!prompt || prompt.length > 1500) return interaction.reply({ embeds: [embed("Invalid prompt", "Enter an image prompt under 1,500 characters.")], ephemeral: true });
    const lastImage = imageCooldowns.get(interaction.user.id) || 0;
    const imageCooldownMs = isPremiumGuild(guild.id) ? 10000 : 45000;
    const waitMs = imageCooldownMs - (Date.now() - lastImage);
    if (waitMs > 0) return interaction.reply({ embeds: [embed("Please wait", "You can generate another image in **" + Math.ceil(waitMs / 1000) + " seconds**.")], ephemeral: true });
    imageCooldowns.set(interaction.user.id, Date.now());
    await interaction.deferReply();
    try {
      const result = await generateZoyaImage(prompt);
      return interaction.editReply({ embeds: [embed("<:green_check:1581300414131867779> Image created", "**Prompt:** " + prompt.slice(0, 900) + "\n**Created for:** " + interaction.user.tag + "\n**Engine:** " + result.model)], files: [{ attachment: result.buffer, name: "zoya-ai-image." + result.ext }] });
    } catch (error) {
      console.error("[AI IMAGE] Slash generation failed:", error);
      imageCooldowns.delete(interaction.user.id);
      return interaction.editReply({ embeds: [embed("<:red_x:1581997772964499490> Image generation failed", (error.message || "Unknown error").slice(0, 1200))] });
    }
  }

  if (command === "ai") {
    if (!member.permissions.has(PermissionsBitField.Flags.Administrator)) return interaction.reply({content:"Administrator permission required.",ephemeral:true});
    const action=interaction.options.getString("action",true);
    if (action === "on" && !process.env.GEMINI_API_KEY) {
      return interaction.reply({ embeds: [embed("<:red_x:1581997772964499490> Gemini API key missing", "Set **GEMINI_API_KEY** in Railway Variables, then redeploy.")], ephemeral: true });
    }
    if (action === "on") aiEnabled.add(guild.id); else aiEnabled.delete(guild.id);
    try { saveAISettings(); }
    catch (error) {
      if (action === "on") aiEnabled.delete(guild.id); else aiEnabled.add(guild.id);
      console.error("[AI CHAT] Slash settings save failed:", error);
      return interaction.reply({content:"Could not save AI settings. Check Railway /data storage.",ephemeral:true});
    }
    return interaction.reply({content:"AI chat "+(action==="on"?"enabled and saved.":"disabled and saved."),ephemeral:true});
  }

  if (command === "status") {
    if (!member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return interaction.reply({content:"Manage Server permission required.",ephemeral:true});
    const sub=interaction.options.getSubcommand();
    if(sub==="channel"){
      const ch=interaction.options.getChannel("channel",true);
      if(!ch.isTextBased()||!ch.isSendable()) return interaction.reply({content:"Choose a sendable text channel.",ephemeral:true});
      statusSettings[guild.id]={channelId:ch.id,messageId:null,enabled:false}; saveStatusSettings();
      return interaction.reply({content:"Status channel saved: "+ch+". Run /status on to publish it.",ephemeral:true});
    }
    const cfg=statusSettings[guild.id];
    if(sub==="on"){
      if(!cfg?.channelId) return interaction.reply({content:"Set a channel first with /status channel.",ephemeral:true});
      statusSettings[guild.id]={...cfg,enabled:true}; saveStatusSettings();
      await refreshGuildStatus(guild.id);
      return interaction.reply({content:"Live status enabled. Deleted status messages will be recreated automatically.",ephemeral:true});
    }
    if(!cfg) return interaction.reply({content:"Status is not configured.",ephemeral:true});
    statusSettings[guild.id]={...cfg,enabled:false}; saveStatusSettings();
    return interaction.reply({content:"Live status disabled.",ephemeral:true});
  }
  if (command === "autorole") {
    if(!member.permissions.has(PermissionsBitField.Flags.ManageRoles)) return interaction.reply({content:"Manage Roles permission required.",ephemeral:true});
    const sub=interaction.options.getSubcommand();
    const file=persistentFile("autorole-settings.json");
    let data={}; try{data=JSON.parse(fs.readFileSync(file,"utf8"));}catch(_){}
    if(sub==="off"){delete data[guild.id];fs.writeFileSync(file,JSON.stringify(data,null,2));return interaction.reply({content:"Auto-role disabled.",ephemeral:true});}
    if(sub==="status"){const roleId=data[guild.id];return interaction.reply({content:roleId?"Auto-role: <@&"+roleId+">":"No auto-role configured.",ephemeral:true});}
    const role=interaction.options.getRole("role",true), botMember=guild.members.me||await guild.members.fetchMe();
    if(role.managed||role.id===guild.id||role.position>=botMember.roles.highest.position||!botMember.permissions.has(PermissionsBitField.Flags.ManageRoles)) return interaction.reply({content:"Role cannot be assigned. Check Manage Roles permission and bot role hierarchy.",ephemeral:true});
    data[guild.id]=role.id;fs.writeFileSync(file,JSON.stringify(data,null,2));
    return interaction.reply({content:"Auto-role saved: "+role,ephemeral:true});
  }
  if (command === "roleall") {
    if(!member.permissions.has(PermissionsBitField.Flags.Administrator)) return interaction.reply({content:"Administrator permission required.",ephemeral:true});
    const role=interaction.options.getRole("role",true),botMember=guild.members.me||await guild.members.fetchMe();
    if(!botMember.permissions.has(PermissionsBitField.Flags.ManageRoles)||role.managed||role.id===guild.id||role.position>=botMember.roles.highest.position) return interaction.reply({content:"Cannot assign this role. Check Manage Roles and role hierarchy.",ephemeral:true});
    await interaction.deferReply({ephemeral:true});
    try{
      const members=await guild.members.fetch();
      const targets=[...members.values()].filter(m=>!m.user.bot&&!m.roles.cache.has(role.id)&&m.roles.highest.position<botMember.roles.highest.position);
      let added=0,failed=0;
      for(let i=0;i<targets.length;i+=5){
        const results=await Promise.allSettled(targets.slice(i,i+5).map(m=>m.roles.add(role,"Bulk role assignment by "+interaction.user.tag)));
        for(const x of results)x.status==="fulfilled"?added++:failed++;
        if(i+5<targets.length)await new Promise(resolve=>setTimeout(resolve,350));
      }
      return interaction.editReply("Bulk role complete. Assigned: "+added+" | Failed: "+failed+" | Skipped: "+(members.size-targets.length));
    }catch(e){console.error("[SLASH ROLEALL]",e);return interaction.editReply("Role assignment failed: "+String(e.message||e).slice(0,500));}
  }
  if (command === "antinuke") {
    if(interaction.user.id!==guild.ownerId) return interaction.reply({content:"Only the actual server owner can manage Anti-Nuke.",ephemeral:true});
    const action=interaction.options.getString("action",true),file=persistentFile("anti-nuke-settings.json");
    let data={};try{data=JSON.parse(fs.readFileSync(file,"utf8"));}catch(_){}
    if(action==="status") return interaction.reply({content:"Anti-Nuke is **"+(data[guild.id]===true?"ON":"OFF")+"**.",ephemeral:true});
    data[guild.id]=action==="on";fs.writeFileSync(file,JSON.stringify(data,null,2));
    return interaction.reply({content:"Anti-Nuke "+action.toUpperCase()+".",ephemeral:true});
  }
  if (command === "antinuke-notify") {
    if(interaction.user.id!==guild.ownerId) return interaction.reply({content:"Only the actual server owner can configure Anti-Nuke notifications.",ephemeral:true});
    const action=interaction.options.getString("action",true),file=persistentFile("anti-nuke-notifications.json");
    let data={};try{data=JSON.parse(fs.readFileSync(file,"utf8"));}catch(_){}
    const cfg=data[guild.id]||{enabled:false,channelId:null};
    if(action==="status") return interaction.reply({content:"Anti-Nuke notifications are **"+(cfg.enabled?"ON":"OFF")+"**. Channel: "+(cfg.channelId?"<#"+cfg.channelId+">":"Not set")+".",ephemeral:true});
    if(action==="set-channel"){
      const channel=interaction.options.getChannel("channel");
      if(!channel||!channel.isTextBased()||!channel.isSendable()) return interaction.reply({content:"Choose a sendable text channel with /antinuke-notify action:set-channel channel:#channel.",ephemeral:true});
      cfg.channelId=channel.id;data[guild.id]=cfg;fs.writeFileSync(file,JSON.stringify(data,null,2));
      return interaction.reply({content:"Anti-Nuke alert channel saved: "+channel+". Now run /antinuke-notify action:on.",ephemeral:true});
    }
    if(action==="on"&&!cfg.channelId) return interaction.reply({content:"Set a channel first with /antinuke-notify action:set-channel.",ephemeral:true});
    cfg.enabled=action==="on";data[guild.id]=cfg;fs.writeFileSync(file,JSON.stringify(data,null,2));
    return interaction.reply({content:"Anti-Nuke notifications "+(cfg.enabled?"enabled.":"disabled."),ephemeral:true});
  }
  if (command === "antinuke-whitelist") {
    if(interaction.user.id!==guild.ownerId) return interaction.reply({content:"Only the actual server owner can manage the Anti-Nuke whitelist.",ephemeral:true});
    const action=interaction.options.getString("action",true),file=persistentFile("anti-nuke-whitelist.json");
    let data={};try{data=JSON.parse(fs.readFileSync(file,"utf8"));}catch(_){}
    const ids=new Set(data[guild.id]||[]);
    if(action==="list") return interaction.reply({content:ids.size?"Trusted users:\n"+[...ids].map(id=>"<@"+id+"> ("+id+")").join("\n"):"The Anti-Nuke whitelist is empty.",ephemeral:true});
    const user=interaction.options.getUser("user");
    if(!user) return interaction.reply({content:"Select a user with /antinuke-whitelist action:"+action+" user:@member.",ephemeral:true});
    if(user.bot||user.id===guild.ownerId) return interaction.reply({content:"Bots and the server owner do not need to be whitelisted.",ephemeral:true});
    if(action==="add") ids.add(user.id); else ids.delete(user.id);
    data[guild.id]=[...ids];fs.writeFileSync(file,JSON.stringify(data,null,2));
    return interaction.reply({content:action==="add"?"Added "+user+" to the Anti-Nuke whitelist.":"Removed "+user+" from the Anti-Nuke whitelist.",ephemeral:true});
  }
  if (command === "afkvc") {
    const action=interaction.options.getString("action",true);
    if(action==="off"){afkChannels.delete(guild.id);saveAfkChannels();const conn=getVoiceConnection(guild.id);if(conn&&conn.state.status!==VoiceConnectionStatus.Destroyed)conn.destroy();return interaction.reply({content:"AFK voice disabled.",ephemeral:true});}
    if(action==="status"){const id=afkChannels.get(guild.id),conn=getVoiceConnection(guild.id);return interaction.reply({content:id?(conn?.state.status===VoiceConnectionStatus.Ready?"Connected to <#"+id+">.":"Configured for <#"+id+"> but not connected."):"AFK voice is OFF.",ephemeral:true});}
    const voice=member.voice?.channel;
    if(!voice)return interaction.reply({content:"Join a voice channel first, then run /afkvc action:set.",ephemeral:true});
    await interaction.deferReply({ephemeral:true});
    try{afkChannels.set(guild.id,voice.id);saveAfkChannels();await joinAfkVC(guild,voice.id);return interaction.editReply("AFK voice enabled in "+voice.name+".");}
    catch(e){afkChannels.delete(guild.id);saveAfkChannels();return interaction.editReply("AFK voice failed: "+(e.message||"Check permissions."));}
  }

  if (command === "server") {
    const sub = interaction.options.getSubcommand();
    if (sub === "icon") {
      const icon = guild.iconURL({ extension: "png", size: 1024 });
      if (!icon) return interaction.reply({ embeds: [embed("Server icon unavailable", "This server has no custom icon.")], ephemeral: true });
      return interaction.reply({ embeds: [embed("<:discord:1581994416183181372> " + guild.name + " • Server Icon", "Server icon preview.").setImage(icon)] });
    }
    const owner = await guild.fetchOwner().catch(() => null);
    return interaction.reply({ embeds: [makeServerInfoEmbed(guild, owner)] });
  }
  if (command === "offline") {
    if (!member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return interaction.reply({ content: "Manage Server permission required.", ephemeral: true });
    const sub = interaction.options.getSubcommand();
    const cfg = getAnnouncementSettings(guild.id);
    if (sub === "channel") {
      const ch = interaction.options.getChannel("channel", true);
      if (!ch.isTextBased() || !ch.isSendable()) return interaction.reply({ content: "Choose a sendable text channel.", ephemeral: true });
      cfg.channelId = ch.id; saveAnnouncementSettings();
      return interaction.reply({ content: "Offline and maintenance announcement channel saved: " + ch + ".", ephemeral: true });
    }
    if (sub === "announce") {
      const startDelay = parseTimeSpan(interaction.options.getString("start_in", true));
      const duration = parseTimeSpan(interaction.options.getString("duration", true));
      const reason = interaction.options.getString("reason", true).trim();
      if (!startDelay || !duration) return interaction.reply({ content: "Use time values such as 1m, 10m, 2h, or 1d. Minimum is 1 minute.", ephemeral: true });
      cfg.channelId = cfg.channelId || interaction.channelId;
      cfg.offline = { startAt: Date.now() + startDelay, durationMs: duration, reason: reason.slice(0, 1000), createdBy: interaction.user.id, createdAt: Date.now() };
      saveAnnouncementSettings();
      try {
        const channel = await resolveAnnouncementChannel(guild, cfg, interaction.channel);
        const posted = await channel.send({ embeds: [makeOfflineAnnouncementEmbed(cfg.offline)], allowedMentions: { parse: [] } });
        cfg.offline.messageId = posted.id; saveAnnouncementSettings();
        return interaction.reply({ content: "Planned offline notice posted in " + channel + ". Starts <t:" + Math.floor(cfg.offline.startAt / 1000) + ":R>; expected duration " + describeTimeSpan(duration) + ".", ephemeral: true });
      } catch (error) { return interaction.reply({ content: "Announcement failed: " + String(error.message || error).slice(0, 500), ephemeral: true }); }
    }
    if (sub === "status") return interaction.reply({ embeds: [cfg.offline ? makeOfflineAnnouncementEmbed(cfg.offline) : embed("No planned downtime", "There is no upcoming offline notice.")], ephemeral: true });
    if (!cfg.offline) return interaction.reply({ content: "There is no planned offline notice to cancel.", ephemeral: true });
    const previous = cfg.offline; cfg.offline = null; saveAnnouncementSettings();
    try {
      const channel = await resolveAnnouncementChannel(guild, cfg, interaction.channel);
      await channel.send({ embeds: [embed("<:green_check:1581300414131867779> Planned downtime cancelled", "The previous offline plan has been cancelled.\nReason: " + String(previous.reason || "Not specified").slice(0, 800))], allowedMentions: { parse: [] } });
    } catch (error) { console.warn("[OFFLINE ANNOUNCE] Cancellation notice failed:", error.message || error); }
    return interaction.reply({ content: "Planned offline notice cancelled.", ephemeral: true });
  }
  if (command === "maintenance") {
    if (!member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return interaction.reply({ content: "Manage Server permission required.", ephemeral: true });
    const sub = interaction.options.getSubcommand();
    const cfg = getAnnouncementSettings(guild.id);
    if (sub === "channel") {
      const ch = interaction.options.getChannel("channel", true);
      if (!ch.isTextBased() || !ch.isSendable()) return interaction.reply({ content: "Choose a sendable text channel.", ephemeral: true });
      cfg.channelId = ch.id; saveAnnouncementSettings();
      return interaction.reply({ content: "Offline and maintenance announcement channel saved: " + ch + ".", ephemeral: true });
    }
    if (sub === "start") {
      if (cfg.maintenance?.active) return interaction.reply({ content: "Maintenance is already active.", ephemeral: true });
      const reason = interaction.options.getString("reason") || "Scheduled system maintenance";
      cfg.channelId = cfg.channelId || interaction.channelId;
      cfg.maintenance = { active: true, reason: reason.slice(0, 1500), startedAt: Date.now(), startedBy: interaction.user.id };
      saveAnnouncementSettings();
      try {
        const channel = await resolveAnnouncementChannel(guild, cfg, interaction.channel);
        await channel.send({ embeds: [makeMaintenanceEmbed(true, cfg.maintenance.reason, cfg.maintenance.startedAt)], allowedMentions: { parse: [] } });
        return interaction.reply({ content: "Maintenance-start announcement posted in " + channel + ".", ephemeral: true });
      } catch (error) { return interaction.reply({ content: "Announcement failed: " + String(error.message || error).slice(0, 500), ephemeral: true }); }
    }
    if (sub === "status") return interaction.reply({ embeds: [cfg.maintenance ? makeMaintenanceEmbed(cfg.maintenance.active, cfg.maintenance.reason, cfg.maintenance.startedAt) : embed("Maintenance status", "No maintenance session has been recorded.")], ephemeral: true });
    if (!cfg.maintenance?.active) return interaction.reply({ content: "Maintenance is not active.", ephemeral: true });
    const previous = cfg.maintenance; cfg.maintenance = { ...previous, active: false, endedAt: Date.now() }; saveAnnouncementSettings();
    try {
      const channel = await resolveAnnouncementChannel(guild, cfg, interaction.channel);
      await channel.send({ embeds: [makeMaintenanceEmbed(false, previous.reason, previous.startedAt)], allowedMentions: { parse: [] } });
    } catch (error) { console.warn("[MAINTENANCE] Completion notice failed:", error.message || error); }
    return interaction.reply({ content: "Maintenance marked complete and announcement sent.", ephemeral: true });
  }
  if (command === "invite") {
    const group = interaction.options.getSubcommandGroup();
    const sub = interaction.options.getSubcommand();
    if (group === "stats") {
      try {
        const stats = await getCurrentInviteStats(guild);
        if (sub === "info") {
          const user = interaction.options.getUser("user", true);
          const found = stats.find(item => item.user.id === user.id);
          return interaction.reply({ embeds: [embed("<:1stplace:1581299164925665381> Invite Stats • " + user.username,
            "**Current invite uses:** " + (found?.uses || 0) + "\n**Active invite codes:** " + (found?.codes || 0) + "\n\nCounts come from currently available Discord invite codes; deleted or expired invite links cannot be counted.")], ephemeral: true });
        }
        const top = stats.filter(item => item.uses > 0).slice(0, 10);
        const body = top.length ? top.map((item, index) => "**" + (index + 1) + ".** <@" + item.user.id + "> — **" + item.uses + "** uses (" + item.codes + " codes)").join("\n") : "No active invite uses were found.";
        return interaction.reply({ embeds: [embed("<:1stplace:1581299164925665381> Invite Leaderboard", body + "\n\nCounts are based on current invite-code usage.")], ephemeral: true });
      } catch (error) { return interaction.reply({ content: "Invite stats unavailable. The bot needs Manage Server permission to fetch invites. " + String(error.message || error).slice(0, 250), ephemeral: true }); }
    }
    if (!member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return interaction.reply({ content: "Manage Server permission required for invite tracking settings.", ephemeral: true });
    if (group !== "tracking") return interaction.reply({ content: "Use /invite tracking or /invite stats.", ephemeral: true });
    const cfg = inviteTrackingSettings[guild.id] || { enabled: false, channelId: null, title: "<:vm_announce:1581298965343899698> Member Invite Tracked", message: "**{user}** joined **{server}**!\n\n**Invited by:** {inviter}\n**Invite code:** {code}\n**Invite uses:** {uses}\n**Member count:** {count}" };
    if (sub === "channel") {
      const ch = interaction.options.getChannel("channel", true);
      if (!ch.isTextBased() || !ch.isSendable()) return interaction.reply({ content: "Choose a sendable text channel.", ephemeral: true });
      cfg.channelId = ch.id; inviteTrackingSettings[guild.id] = cfg; saveInviteTrackingSettings();
      return interaction.reply({ content: "Invite tracking channel saved: " + ch + ".", ephemeral: true });
    }
    if (sub === "on" || sub === "off") {
      if (sub === "on" && !cfg.channelId) return interaction.reply({ content: "Set a channel first with /invite tracking channel.", ephemeral: true });
      cfg.enabled = sub === "on"; inviteTrackingSettings[guild.id] = cfg; saveInviteTrackingSettings();
      return interaction.reply({ content: "Invite tracking is now " + sub.toUpperCase() + ".", ephemeral: true });
    }
    if (sub === "title" || sub === "message") {
      cfg[sub] = interaction.options.getString("text", true);
      inviteTrackingSettings[guild.id] = cfg; saveInviteTrackingSettings();
      return interaction.reply({ content: "Invite tracking " + sub + " template saved.", ephemeral: true });
    }
    if (sub === "test") {
      if (!cfg.channelId) return interaction.reply({ content: "Set a channel first with /invite tracking channel.", ephemeral: true });
      inviteTrackingSettings[guild.id] = cfg; saveInviteTrackingSettings();
      await interaction.deferReply({ ephemeral: true });
      try {
        await sendInviteTrackingMessage(guild, member, { code: "TESTCODE", uses: 1, inviterId: interaction.user.id, inviterName: interaction.user.tag }, true);
        return interaction.editReply("Invite tracking test message sent to <#" + cfg.channelId + ">.");
      } catch (error) { return interaction.editReply("Test failed: " + (error?.message || "Check bot permissions.")); }
    }
    if (sub === "status") return interaction.reply({ content: "Invite tracking: " + (cfg.enabled ? "ON" : "OFF") + "\nChannel: " + (cfg.channelId ? "<#" + cfg.channelId + ">" : "Not set") + ".", ephemeral: true });
  }
  if (command === "ticket") {
    const sub = interaction.options.getSubcommand();
    const config = ticketConfigs.get(guild.id);
    const isAdmin = member.permissions.has(PermissionsBitField.Flags.ManageGuild);
    const isTicket = interaction.channel?.topic?.startsWith("empyre-ticket:");
    const parts = isTicket ? interaction.channel.topic.split(":") : [];
    const ownerId = parts[1];
    const supportRoleId = isTicket ? parts[2] : config?.supportRoleId;
    const isSupport = member.permissions.has(PermissionsBitField.Flags.ManageChannels) || (!!supportRoleId && member.roles.cache.has(supportRoleId));
    if (sub === "setup") {
      if (!isAdmin) return interaction.reply({ embeds: [ticketEmbed("Permission denied", "Manage Server permission is required.")], ephemeral: true });
      const role = interaction.options.getRole("role", true);
      let category = guild.channels.cache.find(c => c.type === 4 && c.name.toLowerCase() === "tickets");
      if (!category) category = await guild.channels.create({ name: "Tickets", type: 4, reason: "Zoya ticket system setup" });
      ticketConfigs.set(guild.id, { categoryId: category.id, supportRoleId: role.id });
      saveTicketConfigs();
      return interaction.reply({ embeds: [ticketEmbed("<:green_check:1581300414131867779> Ticket system configured", "Category: " + category.name + "\nSupport team: " + role + "\nRun /ticket panel in the channel where members should open tickets.")], ephemeral: true });
    }
    if (sub === "panel") {
      if (!isAdmin) return interaction.reply({ embeds: [ticketEmbed("Permission denied", "Manage Server permission is required.")], ephemeral: true });
      if (!config) return interaction.reply({ embeds: [ticketEmbed("Setup required", "First run /ticket setup role:@SupportRole.")], ephemeral: true });
      const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("empyre_ticket_open:" + config.categoryId + ":" + config.supportRoleId).setLabel("Create Ticket").setEmoji({ id: "1581299164925665381", name: "1stplace" }).setStyle(ButtonStyle.Primary));
      await interaction.channel.send({ embeds: [ticketEmbed("<:vm_announce:1581298965343899698> ZOYA SUPPORT CENTER", "Press Create Ticket to open a private support channel. Describe your issue. Authorized support staff will help you.")] , components: [row] });
      return interaction.reply({ content: "Ticket panel posted.", ephemeral: true });
    }
    if (!isTicket) return interaction.reply({ embeds: [ticketEmbed("Ticket commands", "Use /ticket setup and /ticket panel as an administrator. Run ticket actions inside a ticket channel.")], ephemeral: true });
    if (sub === "claim") {
      if (!isSupport) return interaction.reply({ embeds: [ticketEmbed("Permission denied", "Only support staff can claim tickets.")], ephemeral: true });
      ticketClaims.set(interaction.channel.id, interaction.user.id);
      return interaction.reply({ embeds: [ticketEmbed("<:1stplace:1581299164925665381> Ticket claimed", "Claimed by " + interaction.user + ".")] });
    }
    if (sub === "close") {
      if (!isSupport && interaction.user.id !== ownerId) return interaction.reply({ embeds: [ticketEmbed("Permission denied", "Only the ticket owner or support staff can close it.")], ephemeral: true });
      await interaction.channel.permissionOverwrites.edit(ownerId, { ViewChannel: true, SendMessages: false });
      return interaction.reply({ embeds: [ticketEmbed("<:statusdown:1581998344547336264> Ticket closed", "Closed by " + interaction.user + ". Support staff can reopen with /ticket reopen.")] });
    }
    if (sub === "reopen") {
      if (!isSupport) return interaction.reply({ embeds: [ticketEmbed("Permission denied", "Only support staff can reopen tickets.")], ephemeral: true });
      await interaction.channel.permissionOverwrites.edit(ownerId, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
      return interaction.reply({ embeds: [ticketEmbed("<:ms_statusup:1581298354539733153> Ticket reopened", "Reopened by " + interaction.user + ".")] });
    }
    if (sub === "add" || sub === "remove") {
      if (!isSupport) return interaction.reply({ embeds: [ticketEmbed("Permission denied", "Only support staff can change ticket access.")], ephemeral: true });
      const targetUser = interaction.options.getUser("user", true);
      const target = await guild.members.fetch(targetUser.id).catch(() => null);
      if (!target) return interaction.reply({ embeds: [ticketEmbed("Member not found", "That member is not available in this server.")], ephemeral: true });
      const allow = sub === "add";
      await interaction.channel.permissionOverwrites.edit(target.id, { ViewChannel: allow, SendMessages: allow, ReadMessageHistory: allow });
      return interaction.reply({ embeds: [ticketEmbed(allow ? "Member added" : "Member removed", target.user.tag + (allow ? " can access this ticket." : " no longer has access."))] });
    }
    if (sub === "delete") {
      if (!isSupport) return interaction.reply({ embeds: [ticketEmbed("Permission denied", "Only support staff can delete tickets.")], ephemeral: true });
      await interaction.reply({ embeds: [ticketEmbed("Ticket deleting", "This channel will be deleted in 5 seconds.")] });
      const channel = interaction.channel;
      intentionalChannelDeletes.add(channel.id);
      setTimeout(() => channel.delete("Ticket deleted by support").catch(error => { intentionalChannelDeletes.delete(channel.id); console.error("[TICKET] Delete failed:", error); }), 5000);
      return;
    }
  }
  if (command === "welcome") {
    if (!member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return interaction.reply({content:"Manage Server permission required.",ephemeral:true});
    const sub = interaction.options.getSubcommand();
    const cfg = welcomeSettings[guild.id] || { channelId: interaction.channelId, enabled: false, title: DEFAULT_WELCOME_TITLE, description: DEFAULT_WELCOME_DESCRIPTION, image: DEFAULT_WELCOME_IMAGE, color: "7C4DFF", footer: "{server}", avatar: true };
    if (sub === "on") {
      if (!cfg.channelId) cfg.channelId = interaction.channelId;
      cfg.enabled = true;
    } else if (sub === "off") {
      cfg.enabled = false;
    } else if (sub === "channel") {
      const ch = interaction.options.getChannel("channel", true);
      if (!ch.isTextBased() || !ch.isSendable()) return interaction.reply({content:"Choose a sendable text channel.",ephemeral:true});
      cfg.channelId = ch.id;
    } else if (sub === "title") {
      cfg.title = interaction.options.getString("text", true);
    } else if (sub === "description") {
      cfg.description = interaction.options.getString("text", true);
    } else if (sub === "image") {
      const url = interaction.options.getString("url") || "";
      if (url && !(url.toLowerCase().startsWith("https://") || url.toLowerCase().startsWith("http://"))) return interaction.reply({content:"Use a direct image URL beginning with https:// or http://.",ephemeral:true});
      cfg.image = url;
    } else if (sub === "color") {
      const hex = interaction.options.getString("hex", true).replace(/^#/, "");
      if (!/^[0-9a-f]{6}$/i.test(hex)) return interaction.reply({content:"Use a six-digit hex colour, e.g. #7C4DFF.",ephemeral:true});
      cfg.color = hex;
    } else if (sub === "footer") {
      cfg.footer = interaction.options.getString("text", true);
    } else if (sub === "avatar") {
      cfg.avatar = interaction.options.getBoolean("enabled", true);
    } else if (sub === "reset") {
      Object.assign(cfg, { title: DEFAULT_WELCOME_TITLE, description: DEFAULT_WELCOME_DESCRIPTION, image: DEFAULT_WELCOME_IMAGE, color: "7C4DFF", footer: "{server}", avatar: true });
    } else if (sub === "preview") {
      return interaction.reply({embeds:[getWelcomeEmbed(member)],ephemeral:true});
    }
    welcomeSettings[guild.id] = cfg;
    saveWelcomeSettings();
    let message = "Welcome settings saved.";
    if (sub === "on") message = "Welcome messages enabled in <#" + cfg.channelId + ">.";
    else if (sub === "off") message = "Welcome messages disabled.";
    else if (sub === "channel") message = "Welcome channel saved: <#" + cfg.channelId + ">.";
    else if (sub === "image") message = cfg.image ? "Welcome banner image saved." : "Welcome banner image removed.";
    else if (sub === "avatar") message = "Member avatar " + (cfg.avatar ? "enabled." : "disabled.");
    else if (sub === "reset") message = "Luxury welcome defaults restored.";
    return interaction.reply({content:message,ephemeral:true});
  }
  if (command === "logs") {
    if (!member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return interaction.reply({content:"Manage Server permission required.",ephemeral:true});
    const sub=interaction.options.getSubcommand();
    if(sub==="setup"){
      try {
        const result = await setupLogChannels(guild);
        return interaction.reply({content:"Created " + result.category.name + " with 6 separate log channels. Automatic logging is enabled and settings are saved on persistent storage.",ephemeral:true});
      } catch(error) { return interaction.reply({content:"Logs setup failed: " + String(error.message || error),ephemeral:true}); }
    }
    if(sub==="on"){if(!logChannels.has(guild.id))return interaction.reply({content:"Set a channel first with /logs channel.",ephemeral:true});logsEnabled.add(guild.id);logSettings[guild.id]={...(logSettings[guild.id]||{}),channelId:logChannels.get(guild.id),enabled:true};try{saveLogSettings();}catch(e){logsEnabled.delete(guild.id);return interaction.reply({content:"Could not save log settings.",ephemeral:true});}return interaction.reply({content:"Server logs enabled.",ephemeral:true});}
    if(sub==="off"){logsEnabled.delete(guild.id);logSettings[guild.id]={...(logSettings[guild.id]||{}),channelId:logChannels.get(guild.id)||null,enabled:false};try{saveLogSettings();}catch(e){console.error("[LOGS]",e);}return interaction.reply({content:"Server logs disabled.",ephemeral:true});}
    const ch=interaction.options.getChannel("channel",true);if(!ch.isTextBased())return interaction.reply({content:"Choose a text channel.",ephemeral:true});logChannels.set(guild.id,ch.id);logSettings[guild.id]={...(logSettings[guild.id]||{}),channelId:ch.id,enabled:logsEnabled.has(guild.id)};try{saveLogSettings();}catch(e){logChannels.delete(guild.id);return interaction.reply({content:"Could not save log channel.",ephemeral:true});}return interaction.reply({content:"Log channel saved: "+ch,ephemeral:true});
  }
  if (command === "dm" || command === "dmall") {
    if (!member.permissions.has(PermissionsBitField.Flags.Administrator)) return interaction.reply({content:"Administrator permission is required for DM commands.",ephemeral:true});
    const text=interaction.options.getString("message",true);
    if(command==="dm"){
      const user=interaction.options.getUser("user",true);
      try { await user.send({embeds:[embed("Message from "+guild.name,text)]}); return interaction.reply({embeds:[embed("<:green_check:1581300414131867779> DM sent","Your message was delivered to "+user.tag+".")],ephemeral:true}); }
      catch (_) { return interaction.reply({embeds:[embed("DM not delivered","That member may have DMs disabled or may have blocked the bot.")],ephemeral:true}); }
    }
    await interaction.deferReply({ephemeral:true});
    const members=await guild.members.fetch();
    const targets=[...members.values()].filter(m=>!m.user.bot&&m.id!==client.user.id);
    let sent=0,failed=0;
    for(let i=0;i<targets.length;i+=3){
      const results=await Promise.allSettled(targets.slice(i,i+3).map(m=>m.send({embeds:[embed("Message from "+guild.name,text)]})));
      for(const result of results) result.status==="fulfilled"?sent++:failed++;
      if(i+3<targets.length) await new Promise(resolve=>setTimeout(resolve,1200));
    }
    return interaction.editReply({embeds:[embed("DM broadcast finished","**Eligible members:** "+targets.length+"\n**Delivered:** "+sent+"\n**Could not deliver:** "+failed)]});
  }
  if (["warn","kick","ban","timeout","untimeout"].includes(command)) {
    const required = command === "ban" ? PermissionsBitField.Flags.BanMembers : command === "kick" ? PermissionsBitField.Flags.KickMembers : command === "timeout" || command === "untimeout" ? PermissionsBitField.Flags.ModerateMembers : PermissionsBitField.Flags.ModerateMembers;
    if (!member.permissions.has(required)) return interaction.reply({content:"You do not have permission for this action.",ephemeral:true});
    const user=interaction.options.getUser("user",true), target=await guild.members.fetch(user.id).catch(()=>null);
    if (!target) return interaction.reply({content:"That member is not in this server.",ephemeral:true});
    const me=guild.members.me||await guild.members.fetchMe();
    if (target.id===guild.ownerId||target.id===interaction.user.id||target.id===client.user.id||(!member.permissions.has(PermissionsBitField.Flags.Administrator)&&target.roles.highest.position>=member.roles.highest.position)||(command!=="warn"&&target.roles.highest.position>=me.roles.highest.position)) return interaction.reply({content:"Role hierarchy prevents this action. For timeout, my highest role must also be above the member.",ephemeral:true});
    const reason=(interaction.options.getString("reason")||"No reason provided").slice(0,500)+" | Moderator: "+interaction.user.tag;
    try {
      if(command==="warn") {
        const file=persistentFile("moderation-warnings.json");let data={};try{data=JSON.parse(fs.readFileSync(file,"utf8"));}catch(_){}
        data[guild.id]=data[guild.id]||{};data[guild.id][user.id]=data[guild.id][user.id]||[];data[guild.id][user.id].push({reason,moderator:interaction.user.id,at:Date.now()});fs.writeFileSync(file,JSON.stringify(data,null,2));
        const dmSent=await user.send({embeds:[embed("<:red_x:1581997772964499490> Official server warning","You received a warning in **"+guild.name+"**.\n**Reason:** "+reason)]}).then(()=>true).catch(()=>false);
        sendLog(guild,"Member warned","**Member:** "+user.tag+"\n**Moderator:** "+interaction.user.tag+"\n**Reason:** "+reason);
        return interaction.reply({embeds:[embed("<:green_check:1581300414131867779> Warning issued",user.tag+" was warned.\nDM: "+(dmSent?"Delivered":"Could not deliver (DMs closed)."))]});
      }
      if(command==="kick"){await target.kick(reason);sendLog(guild,"Member kicked","**Member:** "+user.tag+"\n**Moderator:** "+interaction.user.tag+"\n**Reason:** "+reason);return interaction.reply({embeds:[embed("Member kicked",user.tag+" was kicked.")]});}
      if(command==="ban"){await target.ban({reason,deleteMessageSeconds:0});sendLog(guild,"Member banned","**Member:** "+user.tag+"\n**Moderator:** "+interaction.user.tag+"\n**Reason:** "+reason);return interaction.reply({embeds:[embed("Member banned",user.tag+" was banned.")]});}
      if(command==="timeout"){const minutes=interaction.options.getInteger("minutes",true);const dmSent=await user.send({embeds:[embed("<:statusdown:1581998344546266264> Server timeout","You were timed out in **"+guild.name+"** for **"+minutes+" minutes**.\n**Reason:** "+reason)]}).then(()=>true).catch(()=>false);await target.timeout(minutes*60000,reason);sendLog(guild,"Member timed out","**Member:** "+user.tag+"\n**Duration:** "+minutes+" minutes\n**Moderator:** "+interaction.user.tag+"\n**Reason:** "+reason);return interaction.reply({embeds:[embed("Timeout applied",user.tag+" was timed out for "+minutes+" minutes.\nDM: "+(dmSent?"Delivered":"Could not deliver (DMs closed)."))]});}
      await target.timeout(null,"Timeout removed by "+interaction.user.tag);sendLog(guild,"Timeout removed","**Member:** "+user.tag+"\n**Moderator:** "+interaction.user.tag);return interaction.reply({embeds:[embed("Timeout removed",user.tag+" can speak again.")]});
    } catch(error){console.error("[MODERATION]",error);return interaction.reply({content:"Moderation action failed: "+String(error.message||error).slice(0,300),ephemeral:true});}
  }
  if(command==="lock"||command==="unlock") {
    if(!member.permissions.has(PermissionsBitField.Flags.ManageChannels))return interaction.reply({content:"Manage Channels permission required.",ephemeral:true});
    if(!interaction.channel?.permissionOverwrites)return interaction.reply({content:"This channel cannot be locked.",ephemeral:true});
    await interaction.channel.permissionOverwrites.edit(guild.roles.everyone.id,{SendMessages:command==="lock"?false:null});
    sendLog(guild,"Channel "+command+"ed","**Channel:** "+interaction.channel+"\n**Moderator:** "+interaction.user.tag);
    return interaction.reply({embeds:[embed(command==="lock"?"Channel locked":"Channel unlocked",interaction.channel+" has been "+(command==="lock"?"locked":"unlocked")+".")]});
  }
  if(command==="slowmode") {
    if(!member.permissions.has(PermissionsBitField.Flags.ManageChannels))return interaction.reply({content:"Manage Channels permission required.",ephemeral:true});
    const seconds=interaction.options.getInteger("seconds",true);
    await interaction.channel.setRateLimitPerUser(seconds,"Slowmode changed by "+interaction.user.tag);
    return interaction.reply({embeds:[embed("Slowmode updated","Slowmode is now **"+seconds+" seconds** in "+interaction.channel+".")]});
  }
  if (command === "purge") {
    if (!member.permissions.has(PermissionsBitField.Flags.ManageMessages)) return interaction.reply({content:"Manage Messages permission required.",ephemeral:true});
    await interaction.deferReply({ephemeral:true});let remaining=interaction.options.getInteger("amount",true),removed=0;
    while(remaining>0){const n=Math.min(100,remaining),batch=await interaction.channel.messages.fetch({limit:n});if(!batch.size)break;const deleted=await interaction.channel.bulkDelete(batch,true);removed+=deleted.size;remaining-=batch.size;if(batch.size<n)break;}
    sendLog(guild,"Moderation • Messages purged","**Moderator:** "+interaction.user.tag+"\n**Channel:** "+interaction.channel+"\n**Messages deleted:** "+removed);
    return interaction.editReply("Purge completed. Deleted "+removed+" messages.");
  }
  if (["pause", "resume", "skip", "stop", "vol", "queue", "nowplaying", "shuffle", "loop"].includes(command)) {
    if (!guild) return interaction.reply({ content: "Use this command inside a server.", ephemeral: true });
    const gid = guild.id;
    const player = client.lavalink.getPlayer(gid);
    if (command === "vol" && !player) {
      const requested = interaction.options.getInteger("percent");
      if (requested === null) return interaction.reply({ embeds: [embed("Music Volume", "No active player. Start a song with /play first.")], ephemeral: true });
    }
    if (!player) return interaction.reply({ embeds: [embed("Nothing playing", "Start music with /play first.")], ephemeral: true });
    const voice = member.voice?.channel;
    if (command !== "vol" && command !== "queue" && command !== "nowplaying" && (!voice || voice.id !== player.voiceChannelId)) {
      return interaction.reply({ content: "Join the same voice channel as the bot to control playback.", ephemeral: true });
    }
    try {
      if (command === "pause") {
        if (!player.playing) return interaction.reply({ embeds: [embed("Nothing playing", "There is no active song to pause.")], ephemeral: true });
        await player.pause();
        return interaction.reply({ embeds: [embed("Paused", "Playback has been paused. Use /resume to continue.")] });
      }
      if (command === "resume") {
        if (!player.paused) return interaction.reply({ embeds: [embed("Not paused", "The player is not paused.")] });
        await player.resume();
        return interaction.reply({ embeds: [embed("Resumed", "Playback has resumed.")] });
      }
      if (command === "skip") {
        if (!player.queue.current) return interaction.reply({ embeds: [embed("Nothing playing", "There is no current song to skip.")], ephemeral: true });
        await player.skip();
        return interaction.reply({ embeds: [embed("Skipped", "Moving to the next song.")] });
      }
      if (command === "stop") {
        await player.stopPlaying(true, false);
        await player.disconnect();
        musicVolumes.delete(gid);
        return interaction.reply({ embeds: [embed("Stopped", "Playback stopped, queue cleared and the bot left voice.")] });
      }
      if (command === "vol") {
        const requested = interaction.options.getInteger("percent");
        const premium = isPremiumGuild(gid);
        const maxVolume = premium ? 500 : 100;
        if (requested === null) return interaction.reply({ embeds: [embed("Music Volume", "Current volume: **" + (musicVolumes.get(gid) ?? DEFAULT_MUSIC_VOLUME) + "%**. Maximum: **" + maxVolume + "%**" + (premium ? " (Premium)" : " (Free)"))], ephemeral: true });
        if (requested < 0 || requested > maxVolume) return interaction.reply({ embeds: [embed("Volume limit", premium ? "Premium servers can use 0–500% volume." : "Free servers can use 0–100%. Upgrade this server to Premium for up to 500%.")], ephemeral: true });
        musicVolumes.set(gid, requested);
        await player.setVolume(requested);
        return interaction.reply({ embeds: [embed("Volume updated", "Music volume set to **" + requested + "%**" + (requested > 100 ? ". High volume may distort audio." : "."))] });
      }
      if (command === "queue") {
        const current = player.queue.current;
        const tracks = Array.isArray(player.queue.tracks) ? player.queue.tracks : [];
        const upcoming = tracks.slice(0, 10).map((track, index) => "**" + (index + 1) + ".** " + (track.info?.title || "Unknown track")).join("\n");
        return interaction.reply({ embeds: [embed("Music Queue", (current ? "**Now Playing:** " + current.info.title : "**Nothing is playing**") + (upcoming ? "\n\n**Up Next:**\n" + upcoming : "\n\nQueue is empty."))] });
      }
      if (command === "nowplaying") {
        const track = player.queue.current;
        return interaction.reply({ embeds: [embed("Now Playing", track ? "**" + track.info.title + "**" : "Nothing is playing.")] });
      }
      if (command === "shuffle") {
        if (!Array.isArray(player.queue.tracks) || player.queue.tracks.length < 2) return interaction.reply({ embeds: [embed("Shuffle", "Add at least two upcoming songs first.")], ephemeral: true });
        if (typeof player.queue.shuffle !== "function") return interaction.reply({ embeds: [embed("Shuffle unavailable", "This Lavalink queue version does not support shuffle.")], ephemeral: true });
        await player.queue.shuffle();
        return interaction.reply({ embeds: [embed("Shuffled", "Upcoming songs have been shuffled.")] });
      }
      if (command === "loop") {
        const mode = interaction.options.getString("mode", true);
        player.setRepeatMode(mode);
        return interaction.reply({ embeds: [embed("Loop updated", "Repeat mode: **" + mode + "**.")] });
      }
    } catch (error) {
      console.error("[MUSIC SLASH]", command, error);
      const message = "Music command failed: " + String(error?.message || error).slice(0, 300);
      return interaction.reply({ embeds: [embed("Music error", message)], ephemeral: true }).catch(() => interaction.followUp({ content: message, ephemeral: true }));
    }
  }

  if (command === "play") {
    const gid = guild.id, voice = member.voice?.channel;
    const query = interaction.options.getString("query", true).trim();
    if (!voice) return interaction.reply({ content: "Join a voice channel first.", ephemeral: true });
    if (!voice.joinable || !voice.speakable) return interaction.reply({ content: "I need Connect and Speak permissions.", ephemeral: true });
    if (!client.lavalink.useable) return interaction.reply({ content: "Lavalink is not connected yet.", ephemeral: true });
    await interaction.deferReply();
    try {
      let player = client.lavalink.getPlayer(gid);
      player = player || client.lavalink.createPlayer({ guildId: gid, voiceChannelId: voice.id, textChannelId: interaction.channelId, selfDeaf: false, selfMute: false, volume: musicVolumes.get(gid) ?? DEFAULT_MUSIC_VOLUME });
      if (player.voiceChannelId !== voice.id) await player.changeVoiceState({ voiceChannelId: voice.id });
      await player.connect();
      const result = await resolveMusicRequest(player, query, interaction.user);
      if (!result?.tracks?.length) return interaction.editReply("No playable music found. No enabled source returned tracks.");
      const queued = await enqueueMusicResult(player, result, interaction.user);
      return interaction.editReply("**" + queued.title + "** added. " + (result.tracks.length > 1 || result.loadType === "playlist" ? "Tracks added: " + queued.added + " (maximum 100 per request). " : "") + (queued.started ? "Connecting to audio source." : ""));
    } catch (error) {
      console.error("[SLASH PLAY]", error);
      return interaction.editReply("Music error: " + (error.message || "Could not play."));
    }
  }
  return;

  const helpEmbed = zoyaEmbed(new EmbedBuilder())
    .setColor(0x7C4DFF)
    .setTitle("<a:article_gif:1581998449178714226> Zoya BOT / HELP MENU")
    .setDescription(
      "Both **/** slash commands and **!** prefix commands are supported.\n\n" +
      "<:1stplace:1581299164925665381> **GENERAL**\n" +
      "`!help` — Open the prefix help menu\n`!ping` — Check bot latency\n\n" +
      "<:amethyst:1581300245575372811> **AI CHAT**\n" +
      "`!ai on` — Enable AI chat\n`!ai off` — Disable AI chat\n\n" +
      "<a:config:1581298831260254241> **SERVER MANAGEMENT**\n" +
      "`!welcome on` — Enable welcome messages\n`!welcome off` — Disable welcome messages\n" +
      "`!logs #channel` — Set log channel\n`!logs on` / `!logs off` — Toggle logs\n<a:config:1581298831260254241> **TICKETS**\n`!ticket setup @SupportRole` — Configure tickets\n`!ticket panel` — Post ticket panel\n`!ticket claim` / `!ticket close` / `!ticket reopen` — Manage ticket\n`!ticket add @member` / `!ticket remove @member` — Manage access\n`!ticket delete` — Delete ticket\n\n" +
      "<:green_check:1581300414131867779> **MODERATION**\n" +
      "`!purge 1-500` — Delete messages\n\n" +
      "<:1stplace:1581299164925665381> **TEAM SYSTEM**\n" +
      "`!team create [NAME]` / `!team invite @user` / `!team accept [NAME]`\n" +
      "`!team info [NAME]` / `!team members` / `!team leave`\n" +
      "`!team leaderboard` / `!team points` / `!team daily` / `!team weekly`\n" +
      "`!team kick @user` / `!team rename [NAME]` / `!team delete`\n" +
      "`!teamsetup` — Create team channels (Admin)\n\n" +
      "<a:minecreft:1581298392271691919> **VOICE & MUSIC**\n" +
      "`!music play <song / YouTube URL / Spotify URL>` — Play music\n`!music pause` / `!music resume` / `!music skip` / `!music stop`\n`!music nowplaying`\n`!music loop off|track|queue` / `!music volume 0-100 (Premium 0-500)`\n\n" +
      "<:vm_announce:1581298965343899698> [Support Server](https://discord.gg/GXZwVcZQ3c)"
    )
    .setFooter({ text: "Zoya Bot • Slash and prefix commands" })
    .setTimestamp();

  await interaction.reply({ embeds: [helpEmbed], ephemeral: true });
});

client.login(process.env.DISCORD_TOKEN);
