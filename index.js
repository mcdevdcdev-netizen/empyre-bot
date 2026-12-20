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
    GatewayIntentBits.GuildMembers
  ]
});

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY
});

const aiEnabled = new Set();
const welcomeChannels = new Map();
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
            "`+welcome off` — Disable welcome messages"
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
