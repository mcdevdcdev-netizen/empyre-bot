const fs = require("node:fs");
const path = require("node:path");
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionsBitField } = require("discord.js");

const FILE = process.env.SECURITY_TOOLS_FILE || path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH || "/data", "security-tools.json");
let data = {};
try { if (fs.existsSync(FILE)) data = JSON.parse(fs.readFileSync(FILE, "utf8")) || {}; }
catch (e) { console.error("[ZOYA] Security tools settings load failed:", e.message); }
function save() {
  try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(data, null, 2)); }
  catch (e) { console.error("[ZOYA] Security tools save failed:", e.message); }
}
function guildCfg(id) { data[id] ||= { logs: { enabled: false, channelId: "" }, verify: { enabled: false, channelId: "", roleId: "" } }; return data[id]; }
function canManage(member) { return member.permissions.has(PermissionsBitField.Flags.ManageGuild) || member.permissions.has(PermissionsBitField.Flags.Administrator); }
function makeEmbed(text, title) { return new EmbedBuilder().setColor(0x8B5CF6).setTitle(title).setDescription(text).setTimestamp().setFooter({ text: "ZOYA BOT" }); }
async function sendLog(guild, text) {
  const cfg = guildCfg(guild.id).logs;
  if (!cfg.enabled || !cfg.channelId) return;
  const ch = await guild.channels.fetch(cfg.channelId).catch(() => null);
  if (ch && ch.isTextBased() && ch.isSendable()) await ch.send({ embeds: [makeEmbed(text, "SERVER LOG")] }).catch(() => {});
}
function attach(client) {
  client.on("messageDelete", m => { if (m.guild && !m.author?.bot) sendLog(m.guild, "**Message deleted**\nChannel: <#" + m.channelId + ">\nAuthor: " + (m.author ? m.author.tag : "Unknown") + "\nContent: " + String(m.content || "Unavailable").slice(0, 1200)); });
  client.on("messageUpdate", (oldM, newM) => { if (newM.guild && !newM.author?.bot && oldM.content !== newM.content) sendLog(newM.guild, "**Message edited**\nChannel: <#" + newM.channelId + ">\nAuthor: " + (newM.author ? newM.author.tag : "Unknown") + "\nBefore: " + String(oldM.content || "Unavailable").slice(0, 500) + "\nAfter: " + String(newM.content || "Unavailable").slice(0, 500)); });
  client.on("guildMemberAdd", m => sendLog(m.guild, "**Member joined**\n" + m.user.tag + " (" + m.id + ")"));
  client.on("guildMemberRemove", m => sendLog(m.guild, "**Member left**\n" + m.user.tag + " (" + m.id + ")"));
}
function panelEmbed() { return makeEmbed("Press the button below to verify and receive the server verification role.", "SERVER VERIFICATION"); }
async function sendPanel(channel) {
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("zoya_verify").setLabel("Verify").setStyle(ButtonStyle.Success));
  return channel.send({ embeds: [panelEmbed()], components: [row] });
}
async function prefix(message, args, em) {
  if (!canManage(message.member)) return message.reply({ embeds: [em("You need Manage Server permission.", "ZOYA • SECURITY")], allowedMentions: { repliedUser: false } });
  const [action, ...rest] = String(args || "").trim().split(/\s+/);
  const value = rest.join(" ").trim();
  const cfg = guildCfg(message.guild.id);
  const reply = text => message.reply({ embeds: [em(text, "ZOYA • SECURITY")], allowedMentions: { repliedUser: false } });
  if (action === "setup") {
    cfg.logs.enabled = true; cfg.logs.channelId = message.channel.id; save();
    return reply("Server logs enabled in this channel. Message edits/deletions and member joins/leaves will be recorded.");
  }
  if (action === "off") { cfg.logs.enabled = false; save(); return reply("Server logs disabled."); }
  if (action === "verify") {
    const sub = (rest.shift() || "").toLowerCase();
    const roleText = rest.join(" ").trim();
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
  return reply("Commands: !logs setup • !logs off • !verify setup • !verify panel • !verify role @role • !verify off");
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
module.exports = { attach, prefix, handleInteraction };
