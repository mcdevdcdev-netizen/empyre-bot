const {
  Client,
  GatewayIntentBits,
  PermissionsBitField,
  EmbedBuilder
} = require("discord.js");

const { GoogleGenAI } = require("@google/genai");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
  GatewayIntentBits.GuildModeration
  ]
});

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY
});

const aiEnabled = new Set();
const welcomeChannels = new Map();
const logChannels = new Map();
const logsEnabled = new Set();
const cooldowns = new Map();

const PREFIX = "+";

function embed(title, description) {
  return new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: "Eᴍᴘʏʀᴇ Bot" })
    .setTimestamp();
}

client.once("ready", () => {
  console.log(`Logged in as ${client.user.tag}`);
  client.user.setPresence({
    status: "dnd",
    activities: [{ name: "+help | Eᴍᴘʏʀᴇ Bot" }]
  });
});

client.on("guildMemberAdd", async member => {
  const channelId = welcomeChannels.get(member.guild.id);
  if (!channelId) return;

  const channel = member.guild.channels.cache.get(channelId);
  if (!channel) return;

  channel.send({
    embeds: [
      embed(
        "Welcome to Eᴍᴘʏʀᴇ Bot!",
        `Welcome ${member}!\nYou are member **#${member.guild.memberCount}**.`
      )
    ]
  }).catch(console.error);
});

function sendLog(guild, title, description) {
  if (!logsEnabled.has(guild.id)) return;
  const channelId = logChannels.get(guild.id);
  if (!channelId) return;
  const channel = guild.channels.cache.get(channelId);
  if (!channel || !channel.isTextBased()) return;
  channel.send({ embeds: [embed(title, description)] }).catch(console.error);
}

client.on("messageDelete", message => {
  if (!message.guild || message.author?.bot) return;
  sendLog(message.guild, "🗑️ Message deleted", "**Author:** " + (message.author ? message.author.tag : "Unknown") + "\\n**Channel:** " + message.channel + "\\n**Content:** " + (message.content || "Unavailable").slice(0, 1500));
});

client.on("messageUpdate", (oldMessage, newMessage) => {
  if (!oldMessage.guild || oldMessage.author?.bot || oldMessage.content === newMessage.content) return;
  sendLog(oldMessage.guild, "✏️ Message edited", "**Author:** " + (newMessage.author?.tag || "Unknown") + "\\n**Channel:** " + newMessage.channel + "\\n**Before:** " + (oldMessage.content || "Unavailable").slice(0, 700) + "\\n**After:** " + (newMessage.content || "Unavailable").slice(0, 700));
});

client.on("guildMemberAdd", member => {
  sendLog(member.guild, "📥 Member joined", member.user.tag + " joined. Member count: " + member.guild.memberCount);
});

client.on("guildMemberRemove", member => {
  sendLog(member.guild, "📤 Member left", member.user.tag + " left the server.");
});

client.on("guildBanAdd", ban => {
  sendLog(ban.guild, "🔨 Member banned", ban.user.tag + " was banned.");
});

client.on("guildBanRemove", ban => {
  sendLog(ban.guild, "♻️ Member unbanned", ban.user.tag + " was unbanned.");
});

client.on("messageCreate", async message => {
  if (!message.guild || message.author.bot) return;

  const args = message.content.trim().split(/\s+/);
  const command = args[0].toLowerCase();

  if (command === "+help") {
    return message.reply({
      embeds: [
        embed(
          "Eᴍᴘʏʀᴇ Bot Commands",
          [
            "`+help` — Show commands",
            "`+ping` — Check bot latency",
            "`+ai on` — Enable AI (admin)",
            "`+ai off` — Disable AI (admin)",
            "`+clear 10` — Delete messages (manage messages)",
            "`+welcome on` — Set this channel as welcome channel",
            "`+welcome off` — Disable welcome messages",
            "`+logs #channel` — Set the log channel",
            "`+logs on` — Enable server logs",
            "`+logs off` — Disable server logs"
          ].join("\n")
        )
      ]
    });
  }

  if (command === "+ping") {
    const latency = client.ws.ping;
    return message.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle("<:discord:1581994416183181372> Eᴍᴘʏʀᴇ Bot • Pong!")
          .setDescription(
            "<a:18:1581298552519270440> **Connection:** Online\n" +
            "<:ms_tick:1581299667256484012> **WebSocket latency:** `" + latency + "ms`"
          )
          .setFooter({ text: "Eᴍᴘʏʀᴇ Bot • System Status" })
          .setTimestamp()
      ]
    });
  }

  if (command === "+ai") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
      return message.reply("Only administrators can use this command.");
    }

    if (args[1] === "on") {
      aiEnabled.add(message.guild.id);
      return message.reply("AI chat enabled.");
    }

    if (args[1] === "off") {
      aiEnabled.delete(message.guild.id);
      return message.reply("AI chat disabled.");
    }

    return message.reply("Use `+ai on` or `+ai off`.");
  }

  if (command === "+welcome") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) {
      return message.reply("You need Manage Server permission.");
    }

    if (args[1] === "on") {
      welcomeChannels.set(message.guild.id, message.channel.id);
      return message.reply("Welcome messages enabled in this channel.");
    }

    if (args[1] === "off") {
      welcomeChannels.delete(message.guild.id);
      return message.reply("Welcome messages disabled.");
    }

    return message.reply("Use `+welcome on` or `+welcome off`.");
  }

  if (command === "+logs") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) {
      return message.reply({ embeds: [embed("🔒 Permission denied", "You need **Manage Server** permission.")] });
    }

    if (args[1] === "on") {
      if (!logChannels.has(message.guild.id)) {
        return message.reply({ embeds: [embed("❗ Logs not configured", "First set a channel with `+logs #channel`.")] });
      }
      logsEnabled.add(message.guild.id);
      return message.reply({ embeds: [embed("✅ Server logs enabled", "Log channel: <#" + logChannels.get(message.guild.id) + ">")] });
    }

    if (args[1] === "off") {
      logsEnabled.delete(message.guild.id);
      return message.reply({ embeds: [embed("🔕 Server logs disabled", "Logging has been turned off.")] });
    }

    const target = message.mentions.channels.first()
      || message.guild.channels.cache.find(c => c.isTextBased() && c.name.toLowerCase() === args.slice(1).join("-").toLowerCase())
      || message.guild.channels.cache.find(c => c.isTextBased() && c.name.toLowerCase() === args.slice(1).join(" ").toLowerCase());

    if (target && target.isTextBased()) {
      logChannels.set(message.guild.id, target.id);
      return message.reply({ embeds: [embed("📋 Log channel set", "Server logs will be sent to " + target + ". Now use `+logs on` to enable them.")] });
    }

    return message.reply({ embeds: [embed("Logs setup", "Use `+logs #channel`, `+logs on`, or `+logs off`.")] });
  }

  if (command === "+clear") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageMessages)) {
      return message.reply("You need Manage Messages permission.");
    }

    const amount = Number(args[1]);

    if (!Number.isInteger(amount) || amount < 1 || amount > 100) {
      return message.reply("Use `+clear 1` to `+clear 100`.");
    }

    const deleted = await message.channel.bulkDelete(amount + 1, true);
    const notice = await message.channel.send(
      `Deleted ${Math.max(0, deleted.size - 1)} messages.`
    );

    setTimeout(() => notice.delete().catch(() => {}), 4000);
    return;
  }

  if (!aiEnabled.has(message.guild.id)) return;

  if (message.content.startsWith(PREFIX)) return;

  const now = Date.now();
  const last = cooldowns.get(message.author.id) || 0;

  if (now - last < 8000) return;
  cooldowns.set(message.author.id, now);

  try {
    await message.channel.sendTyping();

    const result = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: message.content
    });

    const answer = result.text || "I couldn't generate a response.";
    await message.reply(answer.slice(0, 1900));
  } catch (error) {
    console.error("Gemini error:", error);
    message.reply("AI is temporarily unavailable.").catch(() => {});
  }
});

client.login(process.env.DISCORD_TOKEN);
