const {
  Client,
  GatewayIntentBits,
  PermissionsBitField,
  EmbedBuilder
} = require("discord.js");

const {
  joinVoiceChannel,
  getVoiceConnection,
  VoiceConnectionStatus,
  entersState
} = require("@discordjs/voice");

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
const afkVoiceChannels = new Map();
const afkVoice24x7 = new Set();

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
            "`+logs off` — Disable server logs",
            "`+vc afk on #channel` — Join a voice channel",
            "`+vc afk 24/7` — Auto-reconnect after disconnects",
            "`+vc afk off` — Leave voice channel"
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

  if (command === "+vc") {
    if (!message.member.permissions.has(PermissionsBitField.Flags.MoveMembers)) {
      return message.reply({ embeds: [embed("🔒 Permission denied", "You need **Move Members** permission to control the bot's voice connection.")] });
    }

    if (args[1] !== "afk") {
      return message.reply({ embeds: [embed("Voice AFK", "Use `+vc afk on #voice-channel`, `+vc afk 24/7`, or `+vc afk off`.")] });
    }

    if (args[2] === "off") {
      afkVoice24x7.delete(message.guild.id);
      afkVoiceChannels.delete(message.guild.id);
      const connection = getVoiceConnection(message.guild.id);
      if (connection) connection.destroy();
      return message.reply({ embeds: [embed("🔕 Voice AFK disabled", "Eᴍᴘʏʀᴇ Bot has left the voice channel.")] });
    }

    if (args[2] === "on") {
      const channel = message.mentions.channels.first()
        || message.guild.channels.cache.find(c => c.isVoiceBased() && c.name.toLowerCase() === args.slice(3).join("-").replace(/^#/, "").toLowerCase());
      if (!channel || !channel.isVoiceBased()) {
        return message.reply({ embeds: [embed("Voice channel required", "Use `+vc afk on #Voice-Channel` and mention a voice channel.")] });
      }
      if (!channel.joinable) {
        return message.reply({ embeds: [embed("Cannot join channel", "I need **Connect** permission in that voice channel.")] });
      }
      afkVoiceChannels.set(message.guild.id, channel.id);
      try {
        const connection = joinVoiceChannel({
          channelId: channel.id,
          guildId: message.guild.id,
          adapterCreator: message.guild.voiceAdapterCreator,
          selfDeaf: true,
          selfMute: true
        });
        connection.on(VoiceConnectionStatus.Disconnected, async () => {
          try {
            await Promise.race([
              entersState(connection, VoiceConnectionStatus.Signalling, 5000),
              entersState(connection, VoiceConnectionStatus.Connecting, 5000)
            ]);
          } catch {
            if (afkVoice24x7.has(message.guild.id)) {
              connection.destroy();
              setTimeout(() => {
                const current = message.guild.channels.cache.get(afkVoiceChannels.get(message.guild.id));
                if (current && current.isVoiceBased() && current.joinable) {
                  joinVoiceChannel({
                    channelId: current.id,
                    guildId: message.guild.id,
                    adapterCreator: message.guild.voiceAdapterCreator,
                    selfDeaf: true,
                    selfMute: true
                  });
                }
              }, 3000);
            } else {
              connection.destroy();
            }
          }
        });
        await entersState(connection, VoiceConnectionStatus.Ready, 20000);
        return message.reply({ embeds: [embed("🔊 Voice AFK connected", "Joined " + channel + ". Use `+vc afk 24/7` to enable automatic reconnects.")] });
      } catch (error) {
        console.error("Voice connection error:", error);
        return message.reply({ embeds: [embed("Voice connection failed", "Check my **Connect** permission and try again.")] });
      }
    }

    if (args[2] === "24/7") {
      const channelId = afkVoiceChannels.get(message.guild.id);
      const channel = channelId && message.guild.channels.cache.get(channelId);
      if (!channel || !channel.isVoiceBased()) {
        return message.reply({ embeds: [embed("Set a voice channel first", "Use `+vc afk on #Voice-Channel` first.")] });
      }
      afkVoice24x7.add(message.guild.id);
      return message.reply({ embeds: [embed("♾️ Voice AFK 24/7 enabled", "I will attempt to reconnect to " + channel + " after voice disconnects while the bot process is online.")] });
    }

    return message.reply({ embeds: [embed("Voice AFK", "Use `+vc afk on #voice-channel`, `+vc afk 24/7`, or `+vc afk off`.")] });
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
