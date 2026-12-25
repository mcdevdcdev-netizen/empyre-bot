const fs = require("node:fs");
const path = require("node:path");
const { SlashCommandBuilder, EmbedBuilder, PermissionsBitField } = require("discord.js");

const DATA_DIR = process.env.RAILWAY_VOLUME_MOUNT_PATH || "/data";
const FILE = process.env.ANNOUNCEMENT_DATA_FILE || path.join(DATA_DIR, "announcement-settings.json");
const DEFAULT = { enabled: false, channelId: "", title: "SERVER ANNOUNCEMENT", description: "Your announcement message goes here.", color: "8B5CF6", footer: "ZOYA BOT" };
let settings = {};
try { if (fs.existsSync(FILE)) settings = JSON.parse(fs.readFileSync(FILE, "utf8")) || {}; }
catch (e) { console.error("[ZOYA] Announcement settings load failed:", e.message); }
function save() {
  try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(settings, null, 2)); }
  catch (e) { console.error("[ZOYA] Announcement settings save failed:", e.message); }
}
function config(id) { return { ...DEFAULT, ...(settings[id] || {}) }; }
function makeEmbed(cfg) {
  const hex = String(cfg.color || DEFAULT.color).replace(/^#/, "");
  const color = /^[0-9a-f]{6}$/i.test(hex) ? parseInt(hex, 16) : 0x8B5CF6;
  return new EmbedBuilder().setColor(color).setTitle(String(cfg.title || DEFAULT.title).slice(0, 256))
    .setDescription(String(cfg.description || DEFAULT.description).slice(0, 4000))
    .setFooter({ text: String(cfg.footer || DEFAULT.footer).slice(0, 2048) }).setTimestamp();
}
const slash = new SlashCommandBuilder().setName("announcement").setDescription("Configure server announcement embeds.").setDMPermission(false)
  .addSubcommand(s => s.setName("setup").setDescription("Show the announcement setup guide."))
  .addSubcommand(s => s.setName("channel").setDescription("Choose where announcement previews are sent.")
    .addChannelOption(o => o.setName("channel").setDescription("A text channel").setRequired(true)))
  .addSubcommand(s => s.setName("embed").setDescription("Configure the announcement embed.")
    .addStringOption(o => o.setName("title").setDescription("Embed title").setRequired(true))
    .addStringOption(o => o.setName("description").setDescription("Embed message").setRequired(true))
    .addStringOption(o => o.setName("color").setDescription("Six-digit HEX colour, e.g. 8B5CF6").setRequired(false)))
  .addSubcommand(s => s.setName("preview").setDescription("Preview the current announcement embed."))
  .addSubcommand(s => s.setName("reset").setDescription("Restore default announcement settings."));
function canManage(member) { return member.permissions.has(PermissionsBitField.Flags.ManageGuild) || member.permissions.has(PermissionsBitField.Flags.Administrator); }
function help(cfg) {
  return "**ANNOUNCEMENT SETUP**\n1. `!announcement channel #announcements`\n2. `!announcement embed Title | Message | 8B5CF6`\n3. `!announcement preview`\n4. `!announcement reset` restores defaults.\n\n**Status:** "+(cfg.enabled ? "Enabled" : "Not enabled")+"\n**Channel:** "+(cfg.channelId ? "<#"+cfg.channelId+">" : "Not set")+"\n\nUse the matching `/announcement` slash commands too.";
}
async function prefix(message, args, E, em) {
  if (!canManage(message.member)) return message.reply({ embeds: [em("You need Manage Server permission.", "ZOYA • ANNOUNCEMENT")], allowedMentions: { repliedUser: false } });
  const cfg = config(message.guild.id);
  const [action, ...rest] = args.trim().split(/\s+/);
  const value = rest.join(" ").trim();
  const reply = text => message.reply({ embeds: [em(text, "ZOYA • ANNOUNCEMENT")], allowedMentions: { repliedUser: false } });
  if (!action || action === "setup") return reply(help(cfg));
  if (action === "channel") {
    const id = value.replace(/[<#>]/g, "");
    const channel = await message.guild.channels.fetch(id).catch(() => null);
    if (!channel || !channel.isTextBased() || !channel.isSendable()) return reply("Usage: `!announcement channel #channel` — choose a sendable text channel.");
    cfg.channelId = channel.id;
  } else if (action === "embed") {
    const parts = value.split("|").map(x => x.trim());
    if (parts.length < 2 || !parts[0] || !parts[1]) return reply("Usage: `!announcement embed Title | Main message | 8B5CF6`");
    const color = (parts[2] || cfg.color).replace(/^#/, "").toUpperCase();
    if (!/^[0-9A-F]{6}$/.test(color)) return reply("Use a six-digit HEX colour, e.g. `8B5CF6`.");
    cfg.title = parts[0]; cfg.description = parts[1]; cfg.color = color;
  } else if (action === "preview") {
    return message.reply({ embeds: [makeEmbed(cfg)], allowedMentions: { users: [], roles: [], everyone: false } });
  } else if (action === "reset") {
    settings[message.guild.id] = { ...DEFAULT }; save();
    return reply("Default announcement embed restored. Set the channel and customize it again.");
  } else return reply(help(cfg));
  settings[message.guild.id] = cfg; save();
  return reply("Announcement settings saved successfully.");
}

async function quickSend(message, args, em) {
  if (!canManage(message.member)) return message.reply({ embeds: [em("You need Manage Server permission.", "ZOYA • ANNOUNCEMENT")], allowedMentions: { repliedUser: false } });
  const parts = String(args || "").split("|").map(x => x.trim());
  if (parts.length < 3 || !parts[0] || !parts[1] || !parts[2]) {
    return message.reply({ embeds: [em("Usage: `!ann red | TITLE | DESCRIPTION` (also supports blue, green, purple, orange, gold, black, white, or a HEX colour).", "ZOYA • ANNOUNCEMENT")], allowedMentions: { repliedUser: false } });
  }
  const colors = { red:"ED4245", blue:"3498DB", green:"2ECC71", purple:"8B5CF6", orange:"E67E22", gold:"F1C40F", black:"23272A", white:"FFFFFF", yellow:"F1C40F", pink:"EB459E", teal:"1ABC9C" };
  const raw = parts.shift().replace(/^#/, "").toLowerCase();
  const color = (colors[raw] || raw).toUpperCase();
  if (!/^[0-9A-F]{6}$/.test(color)) return message.reply({ embeds: [em("Unknown colour. Use a supported colour name or six-digit HEX.", "ZOYA • ANNOUNCEMENT")], allowedMentions: { repliedUser: false } });
  const title = parts.shift(), description = parts.join(" | ");
  const cfg = { ...config(message.guild.id), color, title, description };
  const channel = cfg.channelId ? await message.guild.channels.fetch(cfg.channelId).catch(() => null) : message.channel;
  if (!channel || !channel.isTextBased() || !channel.isSendable()) return message.reply({ embeds: [em("Announcement channel is unavailable. Set it with !announcement channel #channel or run !ann in a text channel.", "ZOYA • ANNOUNCEMENT")], allowedMentions: { repliedUser: false } });
  await channel.send({ embeds: [makeEmbed(cfg)], allowedMentions: { users: [], roles: [], everyone: false } });
  return message.reply({ embeds: [em("Announcement sent to <#" + channel.id + ">.", "ZOYA • ANNOUNCEMENT")], allowedMentions: { repliedUser: false } });
}

async function interaction(i, E, em) {
  if (!i.guild) return i.reply({ content: "This command only works inside a server.", ephemeral: true });
  if (!i.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild) && !i.memberPermissions?.has(PermissionsBitField.Flags.Administrator))
    return i.reply({ embeds: [em("You need Manage Server permission.", "ZOYA • ANNOUNCEMENT")], ephemeral: true });
  const cfg = config(i.guild.id), sub = i.options.getSubcommand();
  if (sub === "setup") return i.reply({ embeds: [em(help(cfg), "ZOYA • ANNOUNCEMENT SETUP")], ephemeral: true });
  if (sub === "channel") {
    const channel = i.options.getChannel("channel");
    if (!channel.isTextBased() || !channel.isSendable()) return i.reply({ embeds: [em("Choose a sendable text channel.", "ZOYA • ANNOUNCEMENT")], ephemeral: true });
    cfg.channelId = channel.id;
  } else if (sub === "embed") {
    const color = (i.options.getString("color") || cfg.color).replace(/^#/, "").toUpperCase();
    if (!/^[0-9A-F]{6}$/.test(color)) return i.reply({ embeds: [em("Use a six-digit HEX colour.", "ZOYA • ANNOUNCEMENT")], ephemeral: true });
    cfg.title = i.options.getString("title"); cfg.description = i.options.getString("description"); cfg.color = color;
  } else if (sub === "preview") return i.reply({ embeds: [makeEmbed(cfg)], ephemeral: true, allowedMentions: { users: [], roles: [], everyone: false } });
  else if (sub === "reset") {
    settings[i.guild.id] = { ...DEFAULT }; save();
    return i.reply({ embeds: [em("Default announcement embed restored.", "ZOYA • ANNOUNCEMENT")] });
  }
  settings[i.guild.id] = cfg; save();
  return i.reply({ embeds: [em("Announcement settings saved successfully.", "ZOYA • ANNOUNCEMENT")], ephemeral: true });
}
module.exports = { slash, prefix, interaction, quickSend };
