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
  entersState,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  NoSubscriberBehavior
} = require("@discordjs/voice");

const play = require("play-dl");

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
const musicQueues = new Map();
const musicPlayers = new Map();
const musicVolumes = new Map();

const DEFAULT_MUSIC_VOLUME = 60;
const PREFIX = "+";

async function playNext(guildId, textChannel) {
  const queue = musicQueues.get(guildId);
  const player = musicPlayers.get(guildId);
  if (!queue || !player) return;
  const track = queue.shift();
  if (!track) {
    textChannel.send({ embeds: [embed("🎵 Music queue finished", "No more songs are queued.")] }).catch(() => {});
    return;
  }

  try {
    const stream = await play.stream(track.url, { quality: 2 });
    const volume = (musicVolumes.get(guildId) ?? DEFAULT_MUSIC_VOLUME) / 100;
    const resource = createAudioResource(stream.stream, {
      inputType: stream.type,
      inlineVolume: true
    });
    resource.volume.setVolume(volume);
    player.play(resource);
    textChannel.send({
      embeds: [embed("🎶 Now playing", "**" + track.title + "**\nRequested by " + track.requester)]
    }).catch(() => {});
  } catch (error) {
    console.error("Music stream error:", error);
    textChannel.send({ embeds: [embed("Music playback failed", "I couldn't stream this track. Try another song.")] }).catch(() => {});
    playNext(guildId, textChannel);
  }
}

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

  // Audit every prefix command, regardless of the member's permissions or role.
  if (command.startsWith(PREFIX)) {
    sendLog(
      message.guild,
      "📜 Command used",
      "**User:** " + message.author.tag + " (" + message.author.id + ")\\n" +
      "**Channel:** " + message.channel + "\\n" +
      "**Command:** `" + message.content.slice(0, 1500) + "`"
    );
  }

  if (command === "+help") {
    const helpEmbed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle("<:discord:1581994416183181372> Eᴍᴘʏʀᴇ Bot • Command List")
      .setDescription(
        "<a:18:1581298552519270440> **General**\n" +
        "`+help` — Show all commands\n" +
        "`+ping` — Check bot latency\n\n" +
        "<:ms_tick:1581299667256484012> **AI Chat**\n" +
        "`+ai on` — Enable AI chat (Administrator)\n" +
        "`+ai off` — Disable AI chat (Administrator)\n\n" +
        "👋 **Welcome System**\n" +
        "`+welcome on` — Set this channel for welcome messages (Manage Server)\n" +
        "`+welcome off` — Disable welcome messages (Manage Server)\n\n" +
        "📋 **Logs System**\n" +
        "`+logs #channel` — Set the log channel (Manage Server)\n" +
        "`+logs on` — Enable server logs (Manage Server)\n" +
        "`+logs off` — Disable server logs (Manage Server)\n" +
        "Logs include command use, message edits/deletes, member joins/leaves and bans.\n\n" +
        "🛡️ **Moderation**\n" +
        "`+clear 1-100` — Delete 1 to 100 messages (Manage Messages)\n\n" +
        "🔊 **Voice AFK**\n" +
        "`+vc afk on #voice-channel` — Join a voice channel (Move Members)\n" +
        "`+vc afk 24/7` — Reconnect after disconnects while bot is online\n" +
        "`+vc afk off` — Leave voice channel and disable reconnect\n\n" +
        "🎵 **Music**\n" +
        "`+music play song name` — Play a song in your voice channel\n" +
        "`+music stop` — Stop playback and clear queue\n" +
        "`+music bal` — Show current volume\n" +
        "`+music bal 0-100` — Set volume (default 60%, max 100%)\n\n" +
        "💎 **Support Server**\n" +
        "[Join Eᴍᴘʏʀᴇ Support Server](https://discord.gg/GXZwVcZQ3c)"
      )
      .setFooter({ text: "Eᴍᴘʏʀᴇ Bot • Use +help to view commands" })
      .setTimestamp();
    return message.reply({ embeds: [helpEmbed] });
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


  if (command === "+music") {
    const subcommand = (args[1] || "").toLowerCase();
    const voiceChannel = message.member.voice.channel;

    if (subcommand === "play") {
      const query = args.slice(2).join(" ").trim();
      if (!query) {
        return message.reply({ embeds: [embed("🎵 Music", "Use `+music play song name`.")] });
      }
      if (!voiceChannel) {
        return message.reply({ embeds: [embed("🔊 Join a voice channel", "Join a voice channel first, then use `+music play song name`.")] });
      }
      if (!voiceChannel.joinable || !voiceChannel.speakable) {
        return message.reply({ embeds: [embed("Voice permission missing", "I need **Connect** and **Speak** permissions in that channel.")] });
      }

      try {
        const results = await play.search(query, { limit: 1 });
        const track = results && results[0];
        if (!track || !track.url) {
          return message.reply({ embeds: [embed("No results found", "Try a different song name.")] });
        }

        let connection = getVoiceConnection(message.guild.id);
        if (!connection || connection.joinConfig.channelId !== voiceChannel.id) {
          if (connection) connection.destroy();
          connection = joinVoiceChannel({
            channelId: voiceChannel.id,
            guildId: message.guild.id,
            adapterCreator: message.guild.voiceAdapterCreator,
            selfDeaf: false,
            selfMute: false
          });
          await entersState(connection, VoiceConnectionStatus.Ready, 20000);
        }

        let player = musicPlayers.get(message.guild.id);
        if (!player) {
          player = createAudioPlayer({
            behaviors: { noSubscriber: NoSubscriberBehavior.Pause }
          });
          player.on(AudioPlayerStatus.Idle, () => {
            playNext(message.guild.id, message.channel);
          });
          player.on("error", error => {
            console.error("Music player error:", error);
            playNext(message.guild.id, message.channel);
          });
          musicPlayers.set(message.guild.id, player);
          connection.subscribe(player);
        } else {
          connection.subscribe(player);
        }

        if (!musicQueues.has(message.guild.id)) musicQueues.set(message.guild.id, []);
        musicQueues.get(message.guild.id).push({
          title: track.title || query,
          url: track.url,
          requester: message.author.tag
        });

        if (player.state.status === AudioPlayerStatus.Idle && musicQueues.get(message.guild.id).length === 1) {
          await playNext(message.guild.id, message.channel);
        } else {
          return message.reply({ embeds: [embed("➕ Added to queue", "**" + (track.title || query) + "**")] });
        }
      } catch (error) {
        console.error("Music command error:", error);
        return message.reply({ embeds: [embed("Music error", "Couldn't start playback. Check voice permissions and try again.")] });
      }
      return;
    }

    if (subcommand === "stop") {
      const player = musicPlayers.get(message.guild.id);
      if (player) player.stop(true);
      musicQueues.set(message.guild.id, []);
      const connection = getVoiceConnection(message.guild.id);
      if (connection && connection.joinConfig.channelId === voiceChannel?.id) connection.destroy();
      return message.reply({ embeds: [embed("⏹️ Music stopped", "Playback stopped and the queue was cleared.")] });
    }

    if (subcommand === "bal" || subcommand === "volume") {
      const raw = args[2];
      if (raw === undefined) {
        const volume = musicVolumes.get(message.guild.id) ?? DEFAULT_MUSIC_VOLUME;
        return message.reply({ embeds: [embed("🔊 Music volume", "Current volume: **" + volume + "%**\nDefault volume: **60%**\nMaximum volume: **100%**\nSet with `+music bal 80`.")] });
      }
      const volume = Number(raw.replace("%", ""));
      if (!Number.isInteger(volume) || volume < 0 || volume > 100) {
        return message.reply({ embeds: [embed("Invalid volume", "Choose a number from **0 to 100**. Maximum is **100%**.")] });
      }
      musicVolumes.set(message.guild.id, volume);
      const player = musicPlayers.get(message.guild.id);
      if (player && player.state.resource?.volume) {
        player.state.resource.volume.setVolume(volume / 100);
      }
      return message.reply({ embeds: [embed("🔊 Volume updated", "Music volume set to **" + volume + "%**.")] });
    }

    return message.reply({ embeds: [embed("🎵 Music commands", "`+music play song name`\n`+music stop`\n`+music bal [0-100]`")] });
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
