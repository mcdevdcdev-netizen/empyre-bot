const fs = require("fs");
const path = require("path");
const DATA_DIR = process.env.RAILWAY_VOLUME_MOUNT_PATH || "/data";
try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (_) {}
function persistentFile(name) {
  const target = path.join(DATA_DIR, name);
  const legacy = path.join(__dirname, name);
  try {
    if (!fs.existsSync(target) && fs.existsSync(legacy)) fs.copyFileSync(legacy, target);
  } catch (error) {
    console.error("[DATA] Could not migrate " + name + ":", error?.message || error);
  }
  return target;
}

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionsBitField
} = require("discord.js");

const FILE = persistentFile("giveaways.json");
let giveaways = {};
try { giveaways = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (_) {}
const timers = new Map();

function zoyaEmbed(embed) {
  return embed.setFooter({ text: "Zoya Bot" });
}

function save() {
  fs.writeFileSync(FILE, JSON.stringify(giveaways, null, 2));
}
function parseDuration(value) {
  const match = /^(\d+)(s|m|h|d)$/i.exec(value || "");
  if (!match) return 0;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const ms = amount * ({ s: 1000, m: 60000, h: 3600000, d: 86400000 }[unit]);
  return ms > 0 && ms <= 30 * 86400000 ? ms : 0;
}
function makeEmbed(g, ended = false, cancelled = false) {
  const e = zoyaEmbed(new EmbedBuilder())
    .setColor(cancelled ? 0x747F8D : ended ? 0x5865F2 : 0x2ECC71)
    .setTitle(g.title)
    .setDescription(g.description)
    .addFields(
      { name: "Prize", value: g.prize, inline: true },
      { name: "Winners", value: String(g.winnerCount), inline: true },
      { name: "Entries", value: String(g.entries.length), inline: true }
    )
    .setFooter({ text: "Zoya Bot • Giveaway ID: " + g.id });
  if (cancelled) e.addFields({ name: "Status", value: "CANCELLED" });
  else if (ended) {
    e.addFields({ name: "Status", value: "ENDED" });
    e.addFields({ name: "Winner(s)", value: g.winnerIds?.length ? g.winnerIds.map(id => "<@" + id + ">").join(", ") : "No valid entries." });
  } else {
    e.addFields({ name: "Ends", value: "<t:" + Math.floor(g.endsAt / 1000) + ":R>" });
  }
  return e;
}
function row(g, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("empyre_giveaway_enter:" + g.id)
      .setLabel("Enter Giveaway")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled)
  );
}
async function updateMessage(client, g, ended = false, cancelled = false) {
  const channel = await client.channels.fetch(g.channelId).catch(() => null);
  if (!channel?.isTextBased()) return null;
  const message = await channel.messages.fetch(g.messageId).catch(() => null);
  if (!message) return null;
  await message.edit({ embeds: [makeEmbed(g, ended, cancelled)], components: [row(g, ended || cancelled)] }).catch(() => {});
  return channel;
}
function pickWinners(g, excluded = []) {
  const pool = g.entries.filter(id => !excluded.includes(id));
  const selected = [];
  while (pool.length && selected.length < g.winnerCount) {
    const index = Math.floor(Math.random() * pool.length);
    selected.push(pool.splice(index, 1)[0]);
  }
  return selected;
}
async function finish(client, g, reroll = false) {
  if (!g || g.cancelled) return { error: "This giveaway was cancelled." };
  if (reroll) {
    if (!g.ended) return { error: "End the giveaway before rerolling." };
    g.winnerIds = pickWinners(g, g.winnerIds || []);
  } else {
    if (g.ended) return { error: "This giveaway has already ended." };
    g.ended = true;
    g.winnerIds = pickWinners(g);
    if (timers.has(g.id)) clearTimeout(timers.get(g.id));
    timers.delete(g.id);
  }
  save();
  const channel = await updateMessage(client, g, true, false);
  if (channel) {
    const winners = g.winnerIds.length ? g.winnerIds.map(id => "<@" + id + ">").join(", ") : "No valid entries.";
    await channel.send({ embeds: [zoyaEmbed(new EmbedBuilder()).setColor(0x5865F2).setTitle(reroll ? "Giveaway rerolled" : "Giveaway ended").setDescription("**Prize:** " + g.prize + "\n**Winner(s):** " + winners)] }).catch(() => {});
  }
  return { winners: g.winnerIds };
}
function schedule(client, g) {
  if (g.ended || g.cancelled) return;
  if (timers.has(g.id)) clearTimeout(timers.get(g.id));
  const delay = Math.max(0, Math.min(g.endsAt - Date.now(), 2147483647));
  const timer = setTimeout(async () => {
    if (g.endsAt > Date.now()) return schedule(client, g);
    await finish(client, g, false);
  }, delay);
  timers.set(g.id, timer);
}
async function handleGiveawayCommand(message, client) {
  const args = message.content.trim().split(/\s+/);
  if (args[0].toLowerCase() !== "!giveaway") return false;
  const sub = (args[1] || "help").toLowerCase();
  const isAdmin = message.member.permissions.has(PermissionsBitField.Flags.ManageGuild) ||
    message.member.permissions.has(PermissionsBitField.Flags.Administrator);
  if (sub === "help") {
    await message.reply({ embeds: [zoyaEmbed(new EmbedBuilder()).setColor(0x5865F2).setTitle("Giveaway Commands").setDescription(
      "`!giveaway start <duration> <winners> <prize> | <title> | <description> | #channel`\n" +
      "`!giveaway end <giveaway-id>`\n`!giveaway reroll <giveaway-id>`\n" +
      "`!giveaway cancel <giveaway-id>`\n`!giveaway list`\n\n" +
      "Duration examples: `30m`, `2h`, `1d` (maximum 30 days).\n" +
      "Only members with Manage Server or Administrator can manage giveaways. Everyone can enter."
    )] }).catch(() => {});
    return true;
  }
  if (sub === "list") {
    const active = Object.values(giveaways).filter(g => g.guildId === message.guild.id && !g.ended && !g.cancelled);
    await message.reply({ embeds: [zoyaEmbed(new EmbedBuilder()).setColor(0x5865F2).setTitle("Active Giveaways").setDescription(
      active.length ? active.map(g => "**" + g.title + "** — " + g.prize + " • " + g.entries.length + " entries • ID: `" + g.id + "`").join("\n") : "There are no active giveaways."
    ).setFooter({ text: "Zoya Bot" })] }).catch(() => {});
    return true;
  }
  if (!isAdmin) {
    await message.reply({ embeds: [zoyaEmbed(new EmbedBuilder()).setColor(0xED4245).setTitle("Permission denied").setDescription("You need **Manage Server** or **Administrator** to manage giveaways.")] }).catch(() => {});
    return true;
  }
  if (sub === "start") {
    const raw = message.content.trim().slice(args[0].length + args[1].length + 2);
    const parts = raw.split("|").map(x => x.trim());
    const head = (parts.shift() || "").split(/\s+/);
    const duration = parseDuration(head[0]);
    const winnerCount = Number(head[1]);
    const prize = head.slice(2).join(" ").replace(/^["']|["']$/g, "");
    const title = parts[0] || "";
    const description = parts[1] || "";
    const channelMention = parts[2]?.match(/^<#(\d+)>$/);
    const channel = channelMention ? await message.guild.channels.fetch(channelMention[1]).catch(() => null) : message.channel;
    if (!duration || !Number.isInteger(winnerCount) || winnerCount < 1 || winnerCount > 20 || !prize || !title || !description || !channel?.isTextBased() || !channel.isSendable()) {
      await message.reply({ embeds: [zoyaEmbed(new EmbedBuilder()).setColor(0xED4245).setTitle("Giveaway setup format").setDescription(
        "`!giveaway start 2h 1 Minecraft Rank | CUSTOM TITLE | CUSTOM DESCRIPTION | #giveaways`\n" +
        "The channel section is optional. Duration: seconds, minutes, hours or days; maximum 30 days. Winners: 1–20."
      )] }).catch(() => {});
      return true;
    }
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const g = { id, guildId: message.guild.id, channelId: channel.id, messageId: null, prize, title: title.slice(0, 256), description: description.slice(0, 4000), winnerCount, entries: [], endsAt: Date.now() + duration, ended: false, cancelled: false, winnerIds: [] };
    const sent = await channel.send({ embeds: [makeEmbed(g)], components: [row(g)] }).catch(() => null);
    if (!sent) {
      await message.reply({ embeds: [zoyaEmbed(new EmbedBuilder()).setColor(0xED4245).setTitle("Giveaway could not start").setDescription("Check the bot's Send Messages and Embed Links permissions in that channel.")] }).catch(() => {});
      return true;
    }
    g.messageId = sent.id;
    giveaways[id] = g;
    save();
    schedule(client, g);
    await message.reply({ embeds: [zoyaEmbed(new EmbedBuilder()).setColor(0x2ECC71).setTitle("Giveaway started").setDescription("Posted in " + channel + "\n**Title:** " + g.title + "\n**Giveaway ID:** `" + id + "`")] }).catch(() => {});
    return true;
  }
  const id = args[2];
  const g = giveaways[id];
  if (!g || g.guildId !== message.guild.id) {
    await message.reply({ embeds: [zoyaEmbed(new EmbedBuilder()).setColor(0xED4245).setTitle("Giveaway not found").setDescription("Use `!giveaway list` to view active giveaway IDs.")] }).catch(() => {});
    return true;
  }
  if (sub === "end" || sub === "reroll") {
    const result = await finish(client, g, sub === "reroll");
    if (result.error) await message.reply({ embeds: [zoyaEmbed(new EmbedBuilder()).setColor(0xED4245).setTitle("Giveaway action failed").setDescription(result.error)] }).catch(() => {});
    else await message.reply({ embeds: [zoyaEmbed(new EmbedBuilder()).setColor(0x2ECC71).setTitle(sub === "reroll" ? "Winner rerolled" : "Giveaway ended").setDescription(result.winners.length ? result.winners.map(uid => "<@" + uid + ">").join(", ") : "No eligible entries.")] }).catch(() => {});
    return true;
  }
  if (sub === "cancel") {
    if (g.ended || g.cancelled) {
      await message.reply({ embeds: [zoyaEmbed(new EmbedBuilder()).setColor(0xED4245).setTitle("Giveaway is already closed").setDescription("This giveaway has already ended or been cancelled.")] }).catch(() => {});
      return true;
    }
    g.cancelled = true;
    if (timers.has(g.id)) clearTimeout(timers.get(g.id));
    timers.delete(g.id);
    save();
    await updateMessage(client, g, false, true);
    await message.reply({ embeds: [zoyaEmbed(new EmbedBuilder()).setColor(0x2ECC71).setTitle("Giveaway cancelled").setDescription("Giveaway `" + g.id + "` was cancelled.")] }).catch(() => {});
    return true;
  }
  await message.reply({ embeds: [zoyaEmbed(new EmbedBuilder()).setColor(0x5865F2).setTitle("Giveaway Commands").setDescription("Use `!giveaway help` to view all commands.")] }).catch(() => {});
  return true;
}
async function handleGiveawayButton(interaction, client) {
  if (!interaction.customId.startsWith("empyre_giveaway_enter:")) return false;
  const id = interaction.customId.split(":")[1];
  const g = giveaways[id];
  if (!g || g.ended || g.cancelled || Date.now() >= g.endsAt) {
    await interaction.reply({ content: "This giveaway is closed.", ephemeral: true });
    return true;
  }
  if (g.guildId !== interaction.guildId) {
    await interaction.reply({ content: "This giveaway does not belong to this server.", ephemeral: true });
    return true;
  }
  if (g.entries.includes(interaction.user.id)) {
    await interaction.reply({ content: "You have already entered this giveaway.", ephemeral: true });
    return true;
  }
  g.entries.push(interaction.user.id);
  save();
  await interaction.update({ embeds: [makeEmbed(g)], components: [row(g)] });
  return true;
}
function restoreGiveaways(client) {
  for (const g of Object.values(giveaways)) schedule(client, g);
}
async function handleGiveawayInteraction(interaction, client) {
  if (!interaction.guild) return interaction.reply({ content: "Use this command inside a server.", ephemeral: true });
  const sub = interaction.options.getSubcommand();
  let content = "!giveaway " + sub;
  if (sub === "start") {
    const duration = interaction.options.getString("duration", true);
    const winners = interaction.options.getInteger("winners", true);
    const prize = interaction.options.getString("prize", true);
    const title = interaction.options.getString("title", true);
    const description = interaction.options.getString("description", true);
    const channel = interaction.options.getChannel("channel");
    content = "!giveaway start " + duration + " " + winners + " " + prize + " | " + title + " | " + description + (channel ? " | <#" + channel.id + ">" : "");
  } else if (["end", "reroll", "cancel"].includes(sub)) {
    content += " " + interaction.options.getString("id", true);
  }
  const fakeMessage = {
    guild: interaction.guild,
    member: interaction.member,
    channel: interaction.channel,
    content,
    reply: payload => interaction.replied || interaction.deferred ? interaction.followUp(payload) : interaction.reply(payload)
  };
  return handleGiveawayCommand(fakeMessage, client);
}

const giveawaySlash = new (require("discord.js").SlashCommandBuilder)()
 .setName("giveaway").setDescription("Manage server giveaways.").setDMPermission(false)
 .addSubcommand(s=>s.setName("start").setDescription("Start a giveaway.")
  .addStringOption(o=>o.setName("duration").setDescription("Examples: 30m, 2h, 1d; max 30d.").setRequired(true))
  .addIntegerOption(o=>o.setName("winners").setDescription("Number of winners (1-20).").setMinValue(1).setMaxValue(20).setRequired(true))
  .addStringOption(o=>o.setName("prize").setDescription("Giveaway prize.").setMaxLength(200).setRequired(true))
  .addStringOption(o=>o.setName("title").setDescription("Giveaway title.").setMaxLength(256).setRequired(true))
  .addStringOption(o=>o.setName("description").setDescription("Giveaway description.").setMaxLength(4000).setRequired(true))
  .addChannelOption(o=>o.setName("channel").setDescription("Channel to post in.").setRequired(false)))
 .addSubcommand(s=>s.setName("end").setDescription("End a giveaway.").addStringOption(o=>o.setName("id").setDescription("Giveaway ID.").setRequired(true)))
 .addSubcommand(s=>s.setName("reroll").setDescription("Pick new winner(s).").addStringOption(o=>o.setName("id").setDescription("Giveaway ID.").setRequired(true)))
 .addSubcommand(s=>s.setName("cancel").setDescription("Cancel a giveaway.").addStringOption(o=>o.setName("id").setDescription("Giveaway ID.").setRequired(true)))
 .addSubcommand(s=>s.setName("list").setDescription("List active giveaways."))
 .addSubcommand(s=>s.setName("settings").setDescription("Show giveaway command and duration limits."));

module.exports = { slash: giveawaySlash, handleGiveawayCommand, handleGiveawayInteraction, handleGiveawayButton, restoreGiveaways };
