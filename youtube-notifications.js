const fs = require("fs");
const path = require("path");
const { EmbedBuilder, PermissionsBitField } = require("discord.js");

const DATA_DIR = process.env.RAILWAY_VOLUME_MOUNT_PATH || "/data";
const FILE = path.join(DATA_DIR, "youtube-notifications.json");
let settings = {};
try { settings = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (_) {}
function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(settings, null, 2));
}
function config(guildId) {
  if (!settings[guildId]) settings[guildId] = { enabled: false, channelId: null, roleId: null, mentionEveryone: false, channels: {} };
  const c = settings[guildId];
  c.channels ||= {};
  return c;
}
function clean(s) { return String(s || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">"); }
async function fetchFeed(channelId) {
  const res = await fetch("https://www.youtube.com/feeds/videos.xml?channel_id=" + encodeURIComponent(channelId), { signal: AbortSignal.timeout(12000), headers: { "User-Agent": "ZOYA-YouTube-Alerts/1.0" } });
  if (!res.ok) throw new Error("YouTube feed returned HTTP " + res.status);
  const xml = await res.text();
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)];
  if (!entries.length) throw new Error("No videos found. Check that the channel ID is correct.");
  const e = entries[0][1];
  const get = tag => clean((e.match(new RegExp("<" + tag + "[^>]*>([\\s\\S]*?)<\\/" + tag + ">")) || [])[1] || "");
  const id = get("yt:videoId");
  return { id, title: get("title"), author: get("name"), published: get("published"), url: "https://www.youtube.com/watch?v=" + id };
}
async function findLive(channelId) {
  // Public Invidious API: no Google API key or authentication required.
  // Try maintained public instances in order; public instances can be rate-limited or unavailable.
  const instances = [
    "https://inv.nadeko.net",
    "https://invidious.nerdvpn.de",
    "https://yt.chocolatemoo53.com",
    "https://invidious.tiekoetter.com"
  ];
  for (const base of instances) {
    try {
      const url = base + "/api/v1/channels/" + encodeURIComponent(channelId) + "/streams";
      const res = await fetch(url, {
        signal: AbortSignal.timeout(12000),
        headers: { "Accept": "application/json", "User-Agent": "ZOYA-YouTube-Alerts/1.0" }
      });
      if (!res.ok) continue;
      const data = await res.json();
      const videos = Array.isArray(data) ? data : (data.videos || []);
      const live = videos.find(v => v && v.liveNow === true && v.videoId);
      if (live) return {
        id: live.videoId,
        title: live.title || "Live stream",
        author: live.author || "YouTube creator",
        url: "https://www.youtube.com/watch?v=" + live.videoId
      };
      return null;
    } catch (error) {
      console.warn("[YOUTUBE ALERTS] Public Invidious instance failed:", base, error?.message || error);
    }
  }
  throw new Error("All public YouTube API instances are unavailable; will retry next poll.");
}
function alertEmbed(title, description, url, live) {
  const e = new EmbedBuilder().setColor(live ? 0xED4245 : 0xFF0033).setTitle(title).setDescription(description)
    .setURL(url).setTimestamp().setFooter({ text: "ZOYA Bot • YouTube Alerts" });
  if (url) e.setImage("https://i.ytimg.com/vi/" + url.split("v=")[1] + "/hqdefault.jpg");
  return e;
}
async function poll(client) {
  for (const [guildId, raw] of Object.entries(settings)) {
    const cfg = config(guildId);
    if (!cfg.enabled || !cfg.channelId || !Object.keys(cfg.channels).length) continue;
    const guild = client.guilds.cache.get(guildId);
    if (!guild) continue;
    const channel = await guild.channels.fetch(cfg.channelId).catch(() => null);
    if (!channel?.isTextBased() || !channel.isSendable()) continue;
    for (const [channelId, tracked] of Object.entries(cfg.channels)) {
      try {
        const latest = await fetchFeed(channelId);
        if (tracked.lastVideoId && latest.id !== tracked.lastVideoId) {
          await channel.send({
            content: cfg.mentionEveryone ? "@everyone" : (cfg.roleId ? "<@&" + cfg.roleId + ">" : ""),
            embeds: [alertEmbed("<:youtube:1581597098770571275> NEW YOUTUBE VIDEO", "**" + latest.author + "** just uploaded a new video!\n\n**" + latest.title + "**\n[Watch now](" + latest.url + ")", latest.url, false)],
            allowedMentions: { parse: cfg.mentionEveryone ? ["everyone"] : [], roles: cfg.roleId ? [cfg.roleId] : [] }
          });
        }
        tracked.lastVideoId = latest.id;
        {
          const live = await findLive(channelId);
          if (live && live.id !== tracked.activeLiveId) {
            await channel.send({
              content: cfg.mentionEveryone ? "@everyone" : (cfg.roleId ? "<@&" + cfg.roleId + ">" : ""),
              embeds: [alertEmbed("<a:online:1581298615928885379> YOUTUBE LIVE NOW", "**" + live.author + "** is live right now!\n\n**" + live.title + "**\n[Watch live](" + live.url + ")", live.url, true)],
              allowedMentions: { parse: cfg.mentionEveryone ? ["everyone"] : [], roles: cfg.roleId ? [cfg.roleId] : [] }
            });
          }
          tracked.activeLiveId = live?.id || null;
        }
      } catch (error) { console.warn("[YOUTUBE ALERTS] " + channelId + ": " + (error?.message || error)); }
    }
    try { save(); } catch (error) { console.error("[YOUTUBE ALERTS] Save failed:", error); }
  }
}
let pollStarted = false;
function start(client) {
  if (pollStarted) return;
  pollStarted = true;
  setTimeout(() => poll(client).catch(e => console.error("[YOUTUBE ALERTS]", e)), 15000);
  setInterval(() => poll(client).catch(e => console.error("[YOUTUBE ALERTS]", e)), 180000);
}
async function handle(interaction) {
  const guild = interaction.guild;
  if (!guild) return interaction.reply({ content: "Use this command inside a server.", ephemeral: true });
  const member = interaction.member;
  if (!member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return interaction.reply({ content: "Manage Server permission required.", ephemeral: true });
  const cfg = config(guild.id);
  const sub = interaction.options.getSubcommand();
  if (sub === "add") {
    const id = interaction.options.getString("channel_id", true).trim();
    if (!/^UC[a-zA-Z0-9_-]{22}$/.test(id)) return interaction.reply({ content: "Invalid YouTube channel ID. It should start with UC and contain 24 characters.", ephemeral: true });
    try {
      const latest = await fetchFeed(id);
      cfg.channels[id] = { lastVideoId: latest.id, activeLiveId: null };
      save();
      return interaction.reply({ content: "Added **" + latest.author + "**. New uploads will be announced automatically. (Existing videos will not be spammed.)", ephemeral: true });
    } catch (error) { return interaction.reply({ content: "Could not add channel: " + (error.message || "Check the channel ID."), ephemeral: true }); }
  }
  if (sub === "remove") {
    const id = interaction.options.getString("channel_id", true).trim();
    if (!cfg.channels[id]) return interaction.reply({ content: "That YouTube channel is not being tracked.", ephemeral: true });
    delete cfg.channels[id]; save();
    return interaction.reply({ content: "YouTube channel removed.", ephemeral: true });
  }
  if (sub === "list") {
    const ids = Object.keys(cfg.channels);
    return interaction.reply({ content: ids.length ? "**Tracked YouTube channels**\n" + ids.map(id => "• " + id).join("\n") : "No YouTube channels added yet.", ephemeral: true });
  }
  if (sub === "channel") {
    const ch = interaction.options.getChannel("channel", true);
    if (!ch.isTextBased() || !ch.isSendable()) return interaction.reply({ content: "Choose a sendable text channel.", ephemeral: true });
    cfg.channelId = ch.id; save();
    return interaction.reply({ content: "YouTube alert destination saved: " + ch, ephemeral: true });
  }
  if (sub === "role") {
    cfg.roleId = interaction.options.getRole("role")?.id || null;
    cfg.mentionEveryone = interaction.options.getBoolean("everyone") || false;
    save();
    return interaction.reply({ content: "Mention settings saved. " + (cfg.mentionEveryone ? "@everyone" : cfg.roleId ? "Custom role mention enabled." : "No role mention."), ephemeral: true });
  }
  if (sub === "on" || sub === "off") {
    if (sub === "on" && !cfg.channelId) return interaction.reply({ content: "Set an alert channel first with /youtube channel.", ephemeral: true });
    cfg.enabled = sub === "on"; save();
    return interaction.reply({ content: "YouTube notifications are now **" + (cfg.enabled ? "ON" : "OFF") + "**.", ephemeral: true });
  }
  if (sub === "test") {
    if (!cfg.channelId) return interaction.reply({ content: "Set an alert channel first with /youtube channel.", ephemeral: true });
    const ch = await guild.channels.fetch(cfg.channelId).catch(() => null);
    if (!ch?.isTextBased() || !ch.isSendable()) return interaction.reply({ content: "Saved alert channel is unavailable.", ephemeral: true });
    await ch.send({ content: cfg.mentionEveryone ? "@everyone" : (cfg.roleId ? "<@&" + cfg.roleId + ">" : ""), embeds: [alertEmbed("<:youtube:1581597098770571275> YOUTUBE ALERT TEST", "Your YouTube notification system is configured correctly.", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", false)], allowedMentions: { parse: cfg.mentionEveryone ? ["everyone"] : [], roles: cfg.roleId ? [cfg.roleId] : [] } });
    return interaction.reply({ content: "Test notification sent to " + ch + ".", ephemeral: true });
  }
}
async function handlePrefix(message) {
  if (!message.guild || !message.content.trim().toLowerCase().startsWith("!youtube")) return false;
  if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) {
    await message.reply("Manage Server permission required for YouTube notification settings.");
    return true;
  }
  const args = message.content.trim().split(/\s+/);
  const sub = (args[1] || "help").toLowerCase();
  const cfg = config(message.guild.id);
  if (sub === "help") {
    await message.reply("**YouTube notifications**\n!youtube add <UC channel ID>\n!youtube remove <UC channel ID>\n!youtube list\n!youtube channel #channel\n!youtube role @role\n!youtube everyone on|off\n!youtube on|off\n!youtube test");
    return true;
  }
  if (sub === "add") {
    const id = args[2] || "";
    if (!/^UC[a-zA-Z0-9_-]{22}$/.test(id)) { await message.reply("Invalid YouTube channel ID. It must start with UC and contain 24 characters."); return true; }
    try { const latest = await fetchFeed(id); cfg.channels[id] = { lastVideoId: latest.id, activeLiveId: null }; save(); await message.reply("Added **" + latest.author + "**. New uploads will be announced automatically."); }
    catch (error) { await message.reply("Could not add channel: " + (error.message || "Check the channel ID.")); }
    return true;
  }
  if (sub === "remove") {
    const id = args[2] || "";
    if (!cfg.channels[id]) { await message.reply("That YouTube channel is not being tracked."); return true; }
    delete cfg.channels[id]; save(); await message.reply("YouTube channel removed."); return true;
  }
  if (sub === "list") {
    const ids = Object.keys(cfg.channels);
    await message.reply(ids.length ? "**Tracked YouTube channels**\n" + ids.map(id => "• " + id).join("\n") : "No YouTube channels added yet.");
    return true;
  }
  if (sub === "channel") {
    const ch = message.mentions.channels.first();
    if (!ch || !ch.isTextBased() || !ch.isSendable()) { await message.reply("Usage: !youtube channel #channel"); return true; }
    cfg.channelId = ch.id; save(); await message.reply("YouTube alert destination saved: " + ch + "."); return true;
  }
  if (sub === "role") {
    const role = message.mentions.roles.first();
    cfg.roleId = role?.id || null; save();
    await message.reply(role ? "YouTube notification role saved: " + role + "." : "Mention role cleared.");
    return true;
  }
  if (sub === "everyone") {
    const value = (args[2] || "").toLowerCase();
    if (!["on", "off"].includes(value)) { await message.reply("Usage: !youtube everyone on|off"); return true; }
    if (value === "on" && !message.member.permissions.has(PermissionsBitField.Flags.MentionEveryone)) { await message.reply("Mention Everyone permission required."); return true; }
    cfg.mentionEveryone = value === "on"; save(); await message.reply("@everyone mentions are " + value.toUpperCase() + "."); return true;
  }
  if (sub === "on" || sub === "off") {
    if (sub === "on" && !cfg.channelId) { await message.reply("Set an alert channel first with !youtube channel #channel."); return true; }
    if (sub === "on" && !Object.keys(cfg.channels).length) { await message.reply("Add a YouTube channel first with !youtube add CHANNEL_ID."); return true; }
    cfg.enabled = sub === "on"; save(); await message.reply("YouTube notifications are now **" + sub.toUpperCase() + "**."); return true;
  }
  if (sub === "test") {
    if (!cfg.channelId) { await message.reply("Set an alert channel first with !youtube channel #channel."); return true; }
    const ch = await message.guild.channels.fetch(cfg.channelId).catch(() => null);
    if (!ch?.isTextBased() || !ch.isSendable()) { await message.reply("Saved alert channel is unavailable."); return true; }
    await ch.send({ content: cfg.mentionEveryone ? "@everyone" : (cfg.roleId ? "<@&" + cfg.roleId + ">" : ""), embeds: [alertEmbed("YOUTUBE ALERT TEST", "Your YouTube notification system is configured correctly.", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", false)], allowedMentions: { parse: cfg.mentionEveryone ? ["everyone"] : [], roles: cfg.roleId ? [cfg.roleId] : [] } });
    await message.reply("Test notification sent to " + ch + "."); return true;
  }
  await message.reply("Unknown YouTube command. Use !youtube help.");
  return true;
}
module.exports = { start, handle, handlePrefix };
