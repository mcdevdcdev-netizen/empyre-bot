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
  if (!cfg.enabled) return false;
  const channelId = cfg.channels?.[kind] || "";
  if (!channelId) { console.warn("[ZOYA] Missing " + kind + " log channel for guild " + guild.id); return false; }
  const ch = await guild.channels.fetch(channelId).catch(e => { console.error("[ZOYA] Cannot fetch " + kind + " log channel:", e.message); return null; });
  if (!ch || !ch.isTextBased() || !ch.isSendable()) { console.warn("[ZOYA] " + kind + " log channel is unavailable or not sendable."); return false; }
  try { await ch.send({ embeds: [makeEmbed(text, "ZOYA " + kind.toUpperCase() + " LOG")] }); return true; }
  catch (e) { console.error("[ZOYA] " + kind + " log send failed:", e.message); return false; }
}
function attach(client) {
  client.on("messageCreate", m => {
    if (!m.guild || !m.author?.bot) return;
    const cfg = guildCfg(m.guild.id).logs;
    if (Object.values(cfg.channels || {}).includes(m.channelId)) return;
    sendLog(m.guild, "bots", "**Bot message sent**\nBot: " + m.author.tag + " (" + m.author.id + ")\nChannel: <#" + m.channelId + ">\nContent: " + String(m.content || "[embed/attachment]").slice(0, 900));
  });
  client.on("messageDeleteBulk", (messages, channel) => {
    if (channel.guild) sendLog(channel.guild, "messages", "**Bulk message deletion**\\nChannel: <#" + channel.id + ">\\nMessages deleted: " + messages.size);
  });
  client.on("messageDeleteBulk", (messages, channel) => { if (channel.guild) sendLog(channel.guild, "messages", "**Bulk message deletion**\nChannel: <#" + channel.id + ">\nMessages deleted: " + messages.size); });
  client.on("messageDelete", async m => {
    if (m.partial) m = await m.fetch().catch(() => m);
    if (!m.guild) return;
    const cfg = guildCfg(m.guild.id).logs;
    if (Object.values(cfg.channels || {}).includes(m.channelId)) return;
    const kind = m.author?.bot ? "bots" : "messages";
    sendLog(m.guild, kind, "**Message deleted**\nChannel: <#" + m.channelId + ">\nAuthor: " + (m.author ? m.author.tag : "Unknown") + "\nContent: " + String(m.content || "Unavailable").slice(0, 1200));
  });
  client.on("messageUpdate", async (oldM, newM) => {
    if (oldM.partial) oldM = await oldM.fetch().catch(() => oldM);
    if (newM.partial) newM = await newM.fetch().catch(() => newM);
    if (!newM.guild || oldM.content === newM.content) return;
    const cfg = guildCfg(newM.guild.id).logs;
    if (Object.values(cfg.channels || {}).includes(newM.channelId)) return;
    const kind = newM.author?.bot ? "bots" : "messages";
    sendLog(newM.guild, kind, "**Message edited**\nChannel: <#" + newM.channelId + ">\nAuthor: " + (newM.author ? newM.author.tag : "Unknown") + "\nBefore: " + String(oldM.content || "Unavailable").slice(0, 500) + "\nAfter: " + String(newM.content || "Unavailable").slice(0, 500));
  });
  client.on("guildMemberAdd", m => sendLog(m.guild, "members", "**Member joined**\n" + m.user.tag + " (" + m.id + ")"));
  client.on("guildMemberRemove", m => sendLog(m.guild, "members", "**Member left**\n" + m.user.tag + " (" + m.id + ")"));
  client.on("guildBanAdd", ban => sendLog(ban.guild, "moderation", "**Member banned**\nUser: " + ban.user.tag + " (" + ban.user.id + ")"));
  client.on("inviteCreate", invite => sendLog(invite.guild, "invites", "**Invite created**\nCode: " + invite.code + "\nChannel: " + (invite.channel ? invite.channel.name : "Unknown") + "\nInviter: " + (invite.inviter ? invite.inviter.tag : "Unknown")));
  client.on("inviteDelete", invite => sendLog(invite.guild, "invites", "**Invite deleted**\nCode: " + invite.code + "\nChannel: " + (invite.channel ? invite.channel.name : "Unknown")));
  client.on("guildBanRemove", ban => sendLog(ban.guild, "moderation", "**Member unbanned**\nUser: " + ban.user.tag + " (" + ban.user.id + ")"));
  client.on("guildMemberUpdate", (oldM, newM) => {
    if (oldM.nickname !== newM.nickname) sendLog(newM.guild, "moderation", "**Nickname changed**\nMember: " + newM.user.tag + "\nBefore: " + (oldM.nickname || "None") + "\nAfter: " + (newM.nickname || "None"));
    const before = oldM.roles.cache, after = newM.roles.cache;
    const added = after.filter(r => !before.has(r.id)).map(r => r.name);
    const removed = before.filter(r => !after.has(r.id)).map(r => r.name);
    if (added.length || removed.length) sendLog(newM.guild, "moderation", "**Member roles updated**\nMember: " + newM.user.tag + "\nAdded: " + (added.join(", ") || "None") + "\nRemoved: " + (removed.join(", ") || "None"));
    if (oldM.communicationDisabledUntilTimestamp !== newM.communicationDisabledUntilTimestamp) sendLog(newM.guild, "moderation", "**Timeout updated**\nMember: " + newM.user.tag + "\nTimeout: " + (newM.communicationDisabledUntil ? newM.communicationDisabledUntil.toISOString() : "Removed"));
  });
  client.on("voiceStateUpdate", (oldS, newS) => {
    const m = newS.member || oldS.member;
    if (!m) return;
    if (!oldS.channelId && newS.channelId) sendLog(m.guild, "voice", "**Joined voice channel**\nMember: " + m.user.tag + "\nChannel: <#" + newS.channelId + ">");
    else if (oldS.channelId && !newS.channelId) sendLog(m.guild, "voice", "**Left voice channel**\nMember: " + m.user.tag + "\nChannel: <#" + oldS.channelId + ">");
    else if (oldS.channelId !== newS.channelId) sendLog(m.guild, "voice", "**Moved voice channel**\nMember: " + m.user.tag + "\nFrom: <#" + oldS.channelId + ">\nTo: <#" + newS.channelId + ">");
    else if (oldS.serverMute !== newS.serverMute || oldS.serverDeaf !== newS.serverDeaf || oldS.selfMute !== newS.selfMute || oldS.selfDeaf !== newS.selfDeaf) sendLog(m.guild, "voice", "**Voice mute/deafen changed**\nMember: " + m.user.tag + "\nServer muted: " + newS.serverMute + "\nServer deafened: " + newS.serverDeaf + "\nSelf muted: " + newS.selfMute + "\nSelf deafened: " + newS.selfDeaf);
  });
  client.on("roleCreate", r => sendLog(r.guild, "server", "**Role created**\n" + r.name + " (" + r.id + ")"));
  client.on("roleDelete", r => sendLog(r.guild, "server", "**Role deleted**\n" + r.name + " (" + r.id + ")"));
  client.on("roleUpdate", (oldR, newR) => { if (oldR.name !== newR.name || oldR.color !== newR.color || oldR.hoist !== newR.hoist || oldR.mentionable !== newR.mentionable) sendLog(newR.guild, "server", "**Role updated**\nBefore: " + oldR.name + "\nAfter: " + newR.name); });
  client.on("channelCreate", c => { if (c.guild) sendLog(c.guild, "server", "**Channel created**\n" + c.name + " (" + c.id + ")"); });
  client.on("channelDelete", c => { if (c.guild) sendLog(c.guild, "server", "**Channel deleted**\n" + c.name + " (" + c.id + ")"); });
  client.on("channelUpdate", (oldC, newC) => { if (newC.guild && (oldC.name !== newC.name || oldC.parentId !== newC.parentId || oldC.topic !== newC.topic)) sendLog(newC.guild, "server", "**Channel updated**\nBefore: " + oldC.name + "\nAfter: " + newC.name); });
  client.on("threadCreate", t => sendLog(t.guild, "server", "**Thread created**\n" + t.name + " in <#" + t.parentId + ">"));
  client.on("threadDelete", t => sendLog(t.guild, "server", "**Thread deleted**\n" + t.name));
  client.on("guildUpdate", (oldG, newG) => { if (oldG.name !== newG.name || oldG.icon !== newG.icon) sendLog(newG, "server", "**Server updated**\nName: " + oldG.name + " → " + newG.name); });
}
async function setupLogs(message, cfg, reply) {
  const guild = message.guild;
  const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
  if (!me || !me.permissions.has(PermissionsBitField.Flags.ManageChannels)) return reply("I need **Manage Channels** permission to create and configure the LOGS category.");
  await guild.channels.fetch().catch(e => console.error("[ZOYA] Could not refresh guild channels:", e.message));
  const categoryName = "ㆍ✿ㆍLOGS";
  let category = cfg.logs.categoryId ? await guild.channels.fetch(cfg.logs.categoryId).catch(() => null) : null;
  if (!category || category.type !== ChannelType.GuildCategory) category = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && c.name === categoryName) || null;
  if (!category) category = await guild.channels.create({
    name: categoryName, type: ChannelType.GuildCategory,
    permissionOverwrites: [
      { id: guild.roles.everyone.id, deny: [PermissionsBitField.Flags.ViewChannel] },
      { id: me.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.EmbedLinks, PermissionsBitField.Flags.ReadMessageHistory, PermissionsBitField.Flags.ManageChannels] }
    ],
    reason: "ZOYA BOT automatic logs setup"
  });
  await category.permissionOverwrites.edit(guild.roles.everyone.id, { ViewChannel: false }).catch(e => console.error("[ZOYA] Could not make logs category private:", e.message));
  await category.permissionOverwrites.edit(me.id, { ViewChannel: true, SendMessages: true, EmbedLinks: true, ReadMessageHistory: true, ManageChannels: true }).catch(e => console.error("[ZOYA] Could not grant bot log permissions:", e.message));
  for (const role of guild.roles.cache.values()) {
    if (role.id !== guild.id && (role.permissions.has(PermissionsBitField.Flags.ManageGuild) || role.permissions.has(PermissionsBitField.Flags.Administrator))) {
      await category.permissionOverwrites.edit(role.id, { ViewChannel: true, ReadMessageHistory: true }).catch(e => console.error("[ZOYA] Could not grant log access to " + role.name + ":", e.message));
    }
  }
  const specs = [
    ["server", "✿・server-logs"], ["messages", "✿・message-logs"], ["voice", "✿・voice-logs"],
    ["moderation", "✿・mod-logs"], ["bots", "✿・bot-logs"], ["members", "✿・join-leave-logs"],
    ["invites", "✿・invite-logs"]
  ];
  const channels = {}, failed = [];
  for (const [key, name] of specs) {
    let channel = cfg.logs.channels[key] ? await guild.channels.fetch(cfg.logs.channels[key]).catch(() => null) : null;
    if (!channel || channel.parentId !== category.id) channel = guild.channels.cache.find(c => c.type === ChannelType.GuildText && c.parentId === category.id && c.name === name) || null;
    if (!channel) channel = await guild.channels.create({ name, type: ChannelType.GuildText, parent: category.id, reason: "ZOYA BOT automatic logs setup" });
    else if (channel.name !== name) await channel.setName(name, "ZOYA BOT standardize log channel names");
    await channel.permissionOverwrites.edit(me.id, { ViewChannel: true, SendMessages: true, EmbedLinks: true, ReadMessageHistory: true }).catch(e => console.error("[ZOYA] Could not grant permissions in " + name + ":", e.message));
    channels[key] = channel.id;
    try { await channel.send({ embeds: [makeEmbed("This channel is connected and ready to receive " + key + " logs.", "ZOYA LOGGING TEST")] }); }
    catch (e) { failed.push(name + " (" + e.message + ")"); }
  }
  cfg.logs.categoryId = category.id;
  cfg.logs.channels = channels;
  cfg.logs.channelId = channels.messages;
  cfg.logs.enabled = failed.length === 0;
  save();
  const summary = specs.map(([key, name]) => "<:green_check:1581300414131867777> " + name).join("\n");
  if (failed.length) return reply("<a:config:1581298831260254241> **LOGS SETUP NEEDS ATTENTION**\n" + summary + "\n\n<a:offline:1581298590016344134> Could not send test embeds in:\n" + failed.join("\n") + "\n\nFix the bot's channel permissions, then run **!logs setup** again.");
  return reply("<a:config:1581298831260254241> **LOGS SETUP COMPLETE**\n" + summary + "\n\n<a:online:1581298615928885379> All 7 channels passed the send test. Logging is ON.");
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
    if (Object.keys(cfg.logs.channels || {}).length !== 7) return reply("Run **!logs setup** first. All 7 log channels must be configured.");
    cfg.logs.enabled = true; save();
    return reply("<a:online:1581298615928885379> **Server logging is now ON.**");
  }
  if (action === "off") { cfg.logs.enabled = false; save(); return reply("<a:offline:1581298590016344134> **Server logging is now OFF.** Your LOGS category and channels were kept."); }
  if (action === "status") return reply("<a:config:1581298831260254241> **LOGS STATUS**\nStatus: " + (cfg.logs.enabled ? "ON" : "OFF") + "\nConfigured channels: " + Object.keys(cfg.logs.channels || {}).length + "/7" + "\n" + Object.entries(cfg.logs.channels || {}).map(([k,v]) => k.toUpperCase() + ": <#" + v + ">").join("\n"));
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
  return reply("<:caze_wrench:1581597032752087101> **LOGS COMMANDS**\n`!logs setup` • `!logs on` • `!logs off` • `!logs status`\n`/logs setup` • `/logs on` • `/logs off` • `/logs status`\n\n<:amethyst:1581300245575372811> **VERIFICATION**\n`!verify setup` • `!verify panel` • `!verify role @role` • `!verify off`");
}
async function logsSlash(interaction, action, em) {
  const perms = interaction.memberPermissions;
  if (!perms?.has(PermissionsBitField.Flags.ManageGuild) && !perms?.has(PermissionsBitField.Flags.Administrator)) return interaction.reply({ embeds: [em("You need Manage Server permission.", "ZOYA • SECURITY")], ephemeral: true });
  await interaction.deferReply({ ephemeral: true });
  const cfg = guildCfg(interaction.guild.id);
  const reply = text => interaction.editReply({ embeds: [em(text, "ZOYA • SECURITY")] });
  if (action === "setup") return setupLogs({ guild: interaction.guild, channel: interaction.channel, member: interaction.member, reply }, cfg, reply);
  if (action === "on") {
    if (Object.keys(cfg.logs.channels || {}).length !== 7) return reply("Run **/logs setup** first. All 7 log channels must be configured.");
    cfg.logs.enabled = true; save(); return reply("<a:online:1581298615928885379> **Server logging is now ON.**");
  }
  if (action === "off") { cfg.logs.enabled = false; save(); return reply("<a:offline:1581298590016344134> **Server logging is now OFF.** Your LOGS category and channels were kept."); }
  if (action === "status") return reply("<a:config:1581298831260254241> **LOGS STATUS**\nStatus: " + (cfg.logs.enabled ? "ON" : "OFF") + "\nConfigured channels: " + Object.keys(cfg.logs.channels || {}).length + "/7");
  return reply("Choose setup, on, off or status.");
}

async function verifySlash(interaction, action, roleOption, em) {
  const perms = interaction.memberPermissions;
  if (!perms?.has(PermissionsBitField.Flags.ManageGuild) && !perms?.has(PermissionsBitField.Flags.Administrator)) return interaction.reply({ embeds: [em("You need Manage Server permission.", "ZOYA • SECURITY")], ephemeral: true });
  const cfg = guildCfg(interaction.guild.id).verify;
  if (action === "off") { cfg.enabled = false; save(); return interaction.reply({ embeds: [em("Verification is now OFF.", "ZOYA • SECURITY")], ephemeral: true }); }
  if (action === "role") {
    const role = roleOption;
    if (!role || role.id === interaction.guild.id) return interaction.reply({ embeds: [em("Select a valid verification role.", "ZOYA • SECURITY")], ephemeral: true });
    cfg.roleId = role.id; save();
    return interaction.reply({ embeds: [em("Verification role saved: <@&" + role.id + ">.", "ZOYA • SECURITY")], ephemeral: true });
  }
  if (action === "setup" || action === "panel") {
    await interaction.deferReply({ ephemeral: true });
    cfg.enabled = true; cfg.channelId = interaction.channelId; save();
    await sendPanel(interaction.channel);
    return interaction.editReply({ embeds: [em("Verification panel posted. Configure the role with **/verify role**.", "ZOYA • SECURITY")] });
  }
  return interaction.reply({ embeds: [em("Choose setup, panel, role or off.", "ZOYA • SECURITY")], ephemeral: true });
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
module.exports = { attach, prefix, logsSlash, verifySlash, handleInteraction };
