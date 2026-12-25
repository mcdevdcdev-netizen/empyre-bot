const fs = require("node:fs");
const path = require("node:path");
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionsBitField, ChannelType } = require("discord.js");

const FILE = process.env.SECURITY_TOOLS_FILE || path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH || "/data", "security-tools.json");
let data = {};
try { if (fs.existsSync(FILE)) data = JSON.parse(fs.readFileSync(FILE, "utf8")) || {}; }
catch (e) { console.error("[ZOYA] Security tools settings load failed:", e.message); }
function save() {
  try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(data, null, 2)); }
  catch (e) { console.error("[ZOYA] Security tools save failed:", e.message); }
}
function guildCfg(id) {
  data[id] ||= {};
  data[id].logs ||= { enabled: false, channelId: "", categoryId: "", channels: {} };
  data[id].logs.channels ||= {};
  data[id].verify ||= { enabled: false, channelId: "", roleId: "" };
  return data[id];
}
function canManage(member) {
  return member.permissions.has(PermissionsBitField.Flags.ManageGuild) || member.permissions.has(PermissionsBitField.Flags.Administrator);
}
function makeEmbed(text, title) {
  return new EmbedBuilder().setColor(0x8B5CF6).setTitle(title).setDescription(String(text).slice(0, 4000)).setTimestamp().setFooter({ text: "ZOYA BOT" });
}
async function sendLog(guild, kind, text) {
  const cfg = guildCfg(guild.id).logs;
  if (!cfg.enabled) return;
  const channelId = cfg.channels?.[kind] || cfg.channelId;
  if (!channelId) return;
  const ch = await guild.channels.fetch(channelId).catch(() => null);
  if (ch && ch.isTextBased() && ch.isSendable()) await ch.send({ embeds: [makeEmbed(text, "SERVER " + kind.toUpperCase() + " LOG")] }).catch(e => console.error("[ZOYA] Log send failed:", e.message));
}
function attach(client) {
  client.on("messageDelete", m => {
    if (m.guild && !m.author?.bot) sendLog(m.guild, "messages", "**Message deleted**\nChannel: <#" + m.channelId + ">\nAuthor: " + (m.author ? m.author.tag : "Unknown") + "\nContent: " + String(m.content || "Unavailable").slice(0, 1200));
  });
  client.on("messageUpdate", (oldM, newM) => {
    if (newM.guild && !newM.author?.bot && oldM.content !== newM.content) sendLog(newM.guild, "messages", "**Message edited**\nChannel: <#" + newM.channelId + ">\nAuthor: " + (newM.author ? newM.author.tag : "Unknown") + "\nBefore: " + String(oldM.content || "Unavailable").slice(0, 500) + "\nAfter: " + String(newM.content || "Unavailable").slice(0, 500));
  });
  client.on("guildMemberAdd", m => sendLog(m.guild, "members", "**Member joined**\n" + m.user.tag + " (" + m.id + ")"));
  client.on("guildMemberRemove", m => sendLog(m.guild, "members", "**Member left**\n" + m.user.tag + " (" + m.id + ")"));
  client.on("roleCreate", r => sendLog(r.guild, "server", "**Role created**\n" + r.name + " (" + r.id + ")"));
  client.on("roleDelete", r => sendLog(r.guild, "server", "**Role deleted**\n" + r.name + " (" + r.id + ")"));
  client.on("channelCreate", c => { if (c.guild) sendLog(c.guild, "server", "**Channel created**\n" + c.name + " (" + c.id + ")"); });
  client.on("channelDelete", c => { if (c.guild) sendLog(c.guild, "server", "**Channel deleted**\n" + c.name + " (" + c.id + ")"); });
}
async function setupLogs(message, cfg, reply) {
  const guild = message.guild;
  const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
  if (!me || !me.permissions.has(PermissionsBitField.Flags.ManageChannels)) {
    return reply("I need the **Manage Channels** permission to create the LOGS category and channels.");
  }
  const categoryName = "ㆍ✿ㆍLOGS";
  let category = cfg.logs.categoryId ? await guild.channels.fetch(cfg.logs.categoryId).catch(() => null) : null;
  if (!category || category.type !== ChannelType.GuildCategory) {
    category = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && c.name === categoryName) || null;
  }
  if (!category) category = await guild.channels.create({ name: categoryName, type: ChannelType.GuildCategory, reason: "ZOYA BOT automatic logs setup" });
  const specs = [
    ["messages", "✿ㆍ『📋』ㆍᴍᴇssᴀɢᴇ-ʟᴏɢs"],
    ["members", "✿ㆍ『📋』ㆍᴍᴇᴍʙᴇʀ-ʟᴏɢs"],
    ["server", "✿ㆍ『📋』ㆍsᴇʀᴠᴇʀ-ʟᴏɢs"]
  ];
  const channels = {};
  for (const [key, name] of specs) {
    let channel = cfg.logs.channels[key] ? await guild.channels.fetch(cfg.logs.channels[key]).catch(() => null) : null;
    if (!channel || channel.parentId !== category.id) {
      channel = guild.channels.cache.find(c => c.type === ChannelType.GuildText && c.parentId === category.id && c.name === name) || null;
    }
    if (!channel) channel = await guild.channels.create({ name, type: ChannelType.GuildText, parent: category.id, reason: "ZOYA BOT automatic logs setup" });
    channels[key] = channel.id;
  }
  cfg.logs.categoryId = category.id;
  cfg.logs.channels = channels;
  cfg.logs.channelId = channels.messages;
  cfg.logs.enabled = true;
  save();
  return reply("<a:config:1581298831260254241> **LOGS SETUP COMPLETE**\n<:green_check:1581300414131867777> Created/reused **" + category.name + "**\n<:green_check:1581300414131867777> Message logs\n<:green_check:1581300414131867777> Member logs\n<:green_check:1581300414131867777> Server logs\n\n<a:online:1581298615928885379> Logging is now ON.\nUse **!logs off** to pause or **!logs on** to resume.");
}
function panelEmbed() { return makeEmbed("Press the button below to verify and receive the server verification role.", "SERVER VERIFICATION"); }
async function sendPanel(channel) {
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("zoya_verify").setLabel("Verify").setStyle(ButtonStyle.Success));
  return channel.send({ embeds: [panelEmbed()], components: [row] });
}
async function prefix(message, args, em) {
  if (!message.guild || !message.member) return;
  const reply = text => message.reply({ embeds: [em(text, "ZOYA • SECURITY")], allowedMentions: { repliedUser: false } });
  if (!canManage(message.member)) return reply("You need Manage Server permission.");
  const parts = String(args || "").trim().split(/\s+/).filter(Boolean);
  const action = (parts.shift() || "").toLowerCase();
  const value = parts.join(" ").trim();
  const cfg = guildCfg(message.guild.id);
  if (action === "setup") return setupLogs(message, cfg, reply);
  if (action === "on") {
    if (!cfg.logs.categoryId && !cfg.logs.channelId) return reply("Run **!logs setup** first to create the logs category and channels.");
    cfg.logs.enabled = true; save();
    return reply("<a:online:1581298615928885379> **Server logging is now ON.**");
  }
  if (action === "off") { cfg.logs.enabled = false; save(); return reply("<a:offline:1581298590016344134> **Server logging is now OFF.** Your LOGS category and channels were kept."); }
  if (action === "verify") {
    const sub = (parts.shift() || "").toLowerCase();
    const roleText = parts.join(" ").trim();
    if (sub === "off") { cfg.verify.enabled = false; save(); return reply("Verification panel button disabled."); }
    if (sub === "role") {
      const id = roleText.replace(/[<@&>]/g, "");
      const role = await message.guild.roles.fetch(id).catch(() => null);
      if (!role || role.id === message.guild.id) return reply("Usage: !verify role @role");
      cfg.verify.roleId = role.id; save();
      return reply("Verification role saved: <@&" + role.id + ">.");
    }
    if (sub === "setup" || sub === "panel") {
      cfg.verify.enabled = true; cfg.verify.channelId = message.channel.id; save();
      await sendPanel(message.channel);
      return reply("Verification panel posted. Set its role with !verify role @role if you have not already.");
    }
  }
  return reply("<:caze_wrench:1581597032752087101> **LOGS COMMANDS**\n`!logs setup` • `!logs on` • `!logs off`\n`/logs setup` • `/logs on` • `/logs off`\n\n<:amethyst:1581300245575372811> **VERIFICATION**\n`!verify setup` • `!verify panel` • `!verify role @role` • `!verify off`");
}
async function logsSlash(interaction, action, em) {
  const perms = interaction.memberPermissions;
  if (!perms?.has(PermissionsBitField.Flags.ManageGuild) && !perms?.has(PermissionsBitField.Flags.Administrator)) return interaction.reply({ embeds: [em("You need Manage Server permission.", "ZOYA • SECURITY")], ephemeral: true });
  const cfg = guildCfg(interaction.guild.id);
  const reply = text => interaction.reply({ embeds: [em(text, "ZOYA • SECURITY")], ephemeral: true });
  if (action === "setup") return setupLogs({ guild: interaction.guild, channel: interaction.channel, member: interaction.member, reply }, cfg, reply);
  if (action === "on") {
    if (!cfg.logs.categoryId && !cfg.logs.channelId) return reply("Run **/logs setup** first to create the logs category and channels.");
    cfg.logs.enabled = true; save(); return reply("<a:online:1581298615928885379> **Server logging is now ON.**");
  }
  if (action === "off") { cfg.logs.enabled = false; save(); return reply("<a:offline:1581298590016344134> **Server logging is now OFF.** Your LOGS category and channels were kept."); }
  return reply("Choose setup, on or off.");
}
async function handleInteraction(i) {
  if (!i.isButton() || i.customId !== "zoya_verify") return false;
  if (!i.guild) { await i.reply({ content: "Use this button inside a server.", ephemeral: true }); return true; }
  const cfg = guildCfg(i.guild.id).verify;
  if (!cfg.enabled) { await i.reply({ content: "Verification is currently disabled.", ephemeral: true }); return true; }
  if (!cfg.roleId) { await i.reply({ content: "The server has not configured a verification role yet. Contact a server administrator.", ephemeral: true }); return true; }
  const role = await i.guild.roles.fetch(cfg.roleId).catch(() => null);
  const member = await i.guild.members.fetch(i.user.id).catch(() => null);
  if (!role || !member) { await i.reply({ content: "Verification setup is incomplete. Contact a server administrator.", ephemeral: true }); return true; }
  if (member.roles.cache.has(role.id)) { await i.reply({ content: "You are already verified.", ephemeral: true }); return true; }
  try { await member.roles.add(role, "Completed server verification button"); await i.reply({ content: "You are now verified.", ephemeral: true }); }
  catch (e) { console.error("[ZOYA] Verification role assignment failed:", e); await i.reply({ content: "I could not assign the role. Please check my Manage Roles permission and role hierarchy.", ephemeral: true }); }
  return true;
}
module.exports = { attach, prefix, logsSlash, handleInteraction };
