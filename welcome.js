const fs = require("node:fs");
const path = require("node:path");
const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

const FILE = process.env.WELCOME_DATA_FILE || "/data/welcome-settings.json";
const DEFAULT = {
  enabled: false,
  channelId: "",
  title: "<:1stplace:1581299164925665381> WELCOME TO THE ᏃᎾᎽᎪ ᎷᎪΝᎪᏀᎬᎷᎬΝͲ",
  description: "Congratulations **{user}**\n\nYou've officially become part of our family.\n\n<:crystal:1581299669210767541> Respect everyone.\n<:crystal:1581299669210767541> Follow the guidelines.\n<:crystal:1581299669210767541> Be active and enjoy!\n\n**Stay awesome. Stay legendary.**",
  image: "https://cdn.discordapp.com/attachments/1581320733483868190/1584947436936237148/IMG-20261218-WA0001.jpg?ex=6b2be0d3&is=6b2a8f53&hm=f3bb82b887d380a306af5c50a72c9250886c359d85ae6feaee221bb572645b64&",
  color: "8B5CF6",
  footer: "{server}",
  avatar: true
};

let settings = {};
try {
  if (fs.existsSync(FILE)) settings = JSON.parse(fs.readFileSync(FILE, "utf8")) || {};
} catch (error) { console.error("[ZOYA] Welcome settings load failed:", error.message); }

function config(guildId) {
  const saved = settings[guildId] || {};
  let migrated = false;
  const oldTitle = String(saved.title || "").toLowerCase();
  if (saved.title && oldTitle.includes("welcome to the") && (oldTitle.includes("{server}") || oldTitle.includes("ᏃᎾᎽᎪ") || oldTitle.includes("zoya"))) {
    saved.title = DEFAULT.title;
    migrated = true;
  }
  const oldDescription = String(saved.description || "").replace(/\\\\n/g, "\n").replace(/\\r/g, "").trim();
  const defaultBody = "you've officially become part of our family.";
  if (saved.description && oldDescription.toLowerCase().includes(defaultBody) && oldDescription.toLowerCase().includes("respect everyone.") && oldDescription.toLowerCase().includes("follow the guidelines.") && oldDescription.toLowerCase().includes("be active and enjoy!")) {
    saved.description = DEFAULT.description;
    migrated = true;
  }
  if (migrated) {
    settings[guildId] = saved;
    save();
  }
  return { ...DEFAULT, ...saved };
}
function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(settings, null, 2));
  } catch (error) { console.error("[ZOYA] Welcome settings save failed:", error.message); }
}
function render(text, member) {
  return String(text || "")
    .replace(/\{user\}/gi, member.toString())
    .replace(/\{username\}/gi, member.user.username)
    .replace(/\{server\}/gi, member.guild.name)
    .replace(/\{count\}/gi, String(member.guild.memberCount || member.guild.members.cache.size));
}
function embed(member, cfg = config(member.guild.id)) {
  const hex = String(cfg.color || DEFAULT.color).replace(/^#/, "");
  const out = new EmbedBuilder()
    .setColor(/^[0-9a-f]{6}$/i.test(hex) ? parseInt(hex, 16) : 0x8B5CF6)
    .setTitle(render(cfg.title, member).slice(0, 256))
    .setDescription(render(cfg.description, member).slice(0, 4000))
    .setFooter({ text: render(cfg.footer, member).slice(0, 2048) })
    .setTimestamp();
  if (cfg.avatar) out.setThumbnail(member.user.displayAvatarURL({ size: 256, dynamic: true }));
  if (cfg.image) out.setImage(cfg.image);
  return out;
}
const slash = new SlashCommandBuilder().setName("welcome").setDescription("Configure server welcome messages.").setDMPermission(false)
  .addSubcommand(x => x.setName("on").setDescription("Enable welcome messages."))
  .addSubcommand(x => x.setName("off").setDescription("Disable welcome messages."))
  .addSubcommand(x => x.setName("channel").setDescription("Set the welcome channel.").addChannelOption(o => o.setName("channel").setDescription("Text channel").setRequired(true)))
  .addSubcommand(x => x.setName("title").setDescription("Set the welcome title.").addStringOption(o => o.setName("text").setDescription("Use {server}").setRequired(true)))
  .addSubcommand(x => x.setName("desc").setDescription("Set the welcome message.").addStringOption(o => o.setName("text").setDescription("Use {user}, {username}, {server}, {count}").setRequired(true)))
  .addSubcommand(x => x.setName("image").setDescription("Set the banner image.").addStringOption(o => o.setName("url").setDescription("HTTP/HTTPS image URL").setRequired(true)))
  .addSubcommand(x => x.setName("color").setDescription("Set the embed colour.").addStringOption(o => o.setName("hex").setDescription("Six-digit HEX colour").setRequired(true)))
  .addSubcommand(x => x.setName("footer").setDescription("Set the footer.").addStringOption(o => o.setName("text").setDescription("Footer text").setRequired(true)))
  .addSubcommand(x => x.setName("avatar").setDescription("Show or hide the member avatar.").addBooleanOption(o => o.setName("enabled").setDescription("Show avatar").setRequired(true)))
  .addSubcommand(x => x.setName("preview").setDescription("Preview the welcome embed."))
  .addSubcommand(x => x.setName("test").setDescription("Send a test welcome message to the configured channel."))
  .addSubcommand(x => x.setName("status").setDescription("View the current welcome configuration."))
  .addSubcommand(x => x.setName("setup").setDescription("Show all welcome setup commands."))
  .addSubcommand(x => x.setName("reset").setDescription("Restore default welcome settings."));

async function prefix(message, args, E, em) {
  if (!message.member.permissions.has("ManageGuild") && !message.member.permissions.has("Administrator")) {
    return message.reply({ embeds: [em("You need Manage Server permission.", "ZOYA • WELCOME")], allowedMentions: { repliedUser: false } });
  }
  const [action, ...parts] = args.trim().split(/\s+/);
  const value = parts.join(" ").trim();
  const cfg = config(message.guild.id);
  const reply = text => message.reply({ embeds: [em(text, "ZOYA • WELCOME")], allowedMentions: { repliedUser: false } });
  if (action === "setup") return reply("**WELCOME SETUP GUIDE**\n1. !welcome channel #welcome\n2. !welcome title Your title\n3. !welcome desc Your message\n4. !welcome image IMAGE_URL\n5. !welcome color 8B5CF6\n6. !welcome footer Your footer\n7. !welcome avatar on/off\n8. !welcome preview\n9. !welcome test\n10. !welcome on\n\nPlaceholders: {user}, {username}, {server}, {count}\nOther: !welcome status • !welcome reset");
  if (action === "status") return reply("**WELCOME STATUS**\nEnabled: "+(cfg.enabled?"Yes":"No")+"\nChannel: "+(cfg.channelId?"<#"+cfg.channelId+">":"Not set")+"\nAvatar: "+(cfg.avatar?"On":"Off")+"\nImage: "+(cfg.image?"Set":"Not set")+"\nColor: #"+cfg.color);
  if (action === "test") {
    if (!cfg.channelId) return reply("Set a channel first: !welcome channel #welcome");
    const channel = await message.guild.channels.fetch(cfg.channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || !channel.isSendable()) return reply("The configured welcome channel is unavailable. Set it again with !welcome channel #welcome");
    await channel.send({ embeds: [embed(message.member, cfg)], allowedMentions: { users: [message.author.id], roles: [], everyone: false } });
    return reply("Test welcome message sent to <#"+channel.id+">.");
  }
  if (action === "on" || action === "off") cfg.enabled = action === "on";
  else if (action === "channel") {
    const id = value.replace(/[<#>]/g, "");
    const channel = await message.guild.channels.fetch(id).catch(() => null);
    if (!channel || !channel.isTextBased() || !channel.isSendable()) return reply("Mention a valid text channel. Usage: !welcome channel #welcome");
    cfg.channelId = channel.id;
  } else if (action === "title") { if (!value) return reply("Usage: !welcome title Your title"); cfg.title = value; }
  else if (action === "desc") { if (!value) return reply("Usage: !welcome desc Your message"); cfg.description = value; }
  else if (action === "image") {
    if (!/^https?:\/\//i.test(value)) return reply("Provide a valid HTTP/HTTPS image URL.");
    cfg.image = value;
  } else if (action === "color") {
    const color = value.replace(/^#/, "").toUpperCase();
    if (!/^[0-9A-F]{6}$/.test(color)) return reply("Use a six-digit HEX colour, e.g. !welcome color 8B5CF6");
    cfg.color = color;
  } else if (action === "footer") { if (!value) return reply("Usage: !welcome footer Your footer"); cfg.footer = value; }
  else if (action === "avatar") {
    if (value !== "on" && value !== "off") return reply("Usage: !welcome avatar on/off");
    cfg.avatar = value === "on";
  } else if (action === "preview") {
    return message.reply({ embeds: [embed(message.member, cfg)], allowedMentions: { users: [], roles: [], everyone: false } });
  } else if (action === "reset") {
    settings[message.guild.id] = { ...DEFAULT }; save();
    return reply("Default welcome design restored. Set a channel, then use !welcome on.");
  } else return reply("Commands: !welcome setup • channel • title • desc • image • color • footer • avatar on/off • preview • test • status • on/off • reset");
  settings[message.guild.id] = cfg; save();
  return reply("<:contest:1581299396547584001> Welcome settings saved.");
}

async function interaction(i, E, em) {
  if (!i.guild) return i.reply({ embeds: [em("<:crystal:1581299669210767541> This command only works inside a server.", "ZOYA • WELCOME")], ephemeral: true });
  if (!i.memberPermissions?.has("ManageGuild") && !i.memberPermissions?.has("Administrator")) {
    return i.reply({ embeds: [em("You need Manage Server permission.", "ZOYA • WELCOME")], ephemeral: true });
  }
  const sub = i.options.getSubcommand();
  const cfg = config(i.guild.id);
  if (sub === "on" || sub === "off") cfg.enabled = sub === "on";
  else if (sub === "channel") {
    const ch = i.options.getChannel("channel");
    if (!ch.isTextBased() || !ch.isSendable()) return i.reply({ embeds: [em("<:crystal:1581299669210767541> Choose a sendable text channel.", "ZOYA • WELCOME")], ephemeral: true });
    cfg.channelId = ch.id;
  } else if (sub === "title") cfg.title = i.options.getString("text");
  else if (sub === "desc") cfg.description = i.options.getString("text");
  else if (sub === "image") {
    const url = i.options.getString("url");
    if (!/^https?:\/\//i.test(url)) return i.reply({ embeds: [em("<:crystal:1581299669210767541> Use a valid HTTP/HTTPS URL.", "ZOYA • WELCOME")], ephemeral: true });
    cfg.image = url;
  } else if (sub === "color") {
    const color = i.options.getString("hex").replace(/^#/, "").toUpperCase();
    if (!/^[0-9A-F]{6}$/.test(color)) return i.reply({ embeds: [em("<:crystal:1581299669210767541> Use a six-digit HEX colour.", "ZOYA • WELCOME")], ephemeral: true });
    cfg.color = color;
  } else if (sub === "footer") cfg.footer = i.options.getString("text");
  else if (sub === "avatar") cfg.avatar = i.options.getBoolean("enabled");
  else if (sub === "setup") return i.reply({ embeds: [em("**WELCOME SETUP GUIDE**\n1. /welcome channel\n2. /welcome title\n3. /welcome desc\n4. /welcome image\n5. /welcome color\n6. /welcome footer\n7. /welcome avatar\n8. /welcome preview\n9. /welcome test\n10. /welcome on\n\nPlaceholders: {user}, {username}, {server}, {count}\nOther: /welcome status • /welcome reset", "ZOYA • WELCOME SETUP")], ephemeral: true });
  else if (sub === "status") return i.reply({ embeds: [em("**WELCOME STATUS**\nEnabled: "+(cfg.enabled?"Yes":"No")+"\nChannel: "+(cfg.channelId?"<#"+cfg.channelId+">":"Not set")+"\nAvatar: "+(cfg.avatar?"On":"Off")+"\nImage: "+(cfg.image?"Set":"Not set")+"\nColor: #"+cfg.color, "ZOYA • WELCOME")], ephemeral: true });
  else if (sub === "test") {
    if (!cfg.channelId) return i.reply({ embeds: [em("Set a channel first with /welcome channel.", "ZOYA • WELCOME")], ephemeral: true });
    const channel = await i.guild.channels.fetch(cfg.channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || !channel.isSendable()) return i.reply({ embeds: [em("The configured welcome channel is unavailable. Set it again.", "ZOYA • WELCOME")], ephemeral: true });
    const member = await i.guild.members.fetch(i.user.id);
    await channel.send({ embeds: [embed(member, cfg)], allowedMentions: { users: [i.user.id], roles: [], everyone: false } });
    return i.reply({ embeds: [em("Test welcome message sent to <#"+channel.id+">.", "ZOYA • WELCOME")], ephemeral: true });
  }
  else if (sub === "preview") { const member = await i.guild.members.fetch(i.user.id); return i.reply({ embeds: [embed(member, cfg)], allowedMentions: { users: [], roles: [], everyone: false } }); }
  else if (sub === "reset") {
    settings[i.guild.id] = { ...DEFAULT }; save();
    return i.reply({ embeds: [em("<:contest:1581299396547584001> Default welcome design restored. Set a channel, then enable it.", "ZOYA • WELCOME")] });
  }
  settings[i.guild.id] = cfg; save();
  return i.reply({ embeds: [em("<:contest:1581299396547584001> Welcome settings saved.", "ZOYA • WELCOME")] });
}

async function onJoin(member) {
  try {
    const cfg = config(member.guild.id);
    if (!cfg.enabled || !cfg.channelId) return;
    const channel = await member.guild.channels.fetch(cfg.channelId).catch(() => null);
    if (channel && channel.isTextBased() && channel.isSendable()) {
      await channel.send({ embeds: [embed(member, cfg)], allowedMentions: { users: [member.id], roles: [], everyone: false } });
    }
  } catch (error) { console.error("[ZOYA] Welcome event failed:", error); }
}

module.exports = { slash, prefix, interaction, onJoin };
