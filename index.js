const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder
} = require("discord.js");

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error("[ZOYA] DISCORD_TOKEN is missing. Configure it in Railway.");
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

const rest = new REST({ version: "10" }).setToken(token);

const pingCommand = new SlashCommandBuilder()
  .setName("ping")
  .setDescription("Check ZOYA BOT status, connection and latency.");

function makeEmbed(description, title = "ZOYA BOT") {
  return new EmbedBuilder()
    .setColor(0x8B5CF6)
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: "ZOYA BOT • Status System" })
    .setTimestamp();
}

async function getPingEmbed() {
  const online = client.isReady();
  const connected = online && client.ws.ping >= 0;
  const serviceRunning = true;

  let apiLatency = "Unavailable";
  if (connected) {
    try {
      const startedAt = performance.now();
      await client.rest.get(Routes.user());
      apiLatency = `${Math.round(performance.now() - startedAt)}ms`;
    } catch (error) {
      console.error("[ZOYA] API latency check failed:", error.message);
    }
  }

  const gatewayPing = connected ? `${Math.round(client.ws.ping)}ms` : "Unavailable";

  // Use only the user's supplied Discord custom emojis.
  const description = [
    `<:alex_gamer:1581300368078278717> **Bot:** ${online ? "<a:online:1581298615928885379> Online" : "<a:offline:1581298590016344134> Offline"}`,
    `<a:config:1581298831260254241> **Connection:** ${connected ? "<:ms_statusup:1581298354539733153> Connected" : "<a:offline:1581298590016344134> Disconnected"}`,
    `<:crystal:1581299669210767541> **Service:** ${serviceRunning ? "<a:online:1581298615928885379> Running" : "<a:offline:1581298590016344134> Stopped"}`,
    `<a:cpu2:1581597384532688908> **Gateway Ping:** ${gatewayPing}`,
    `<:caze_wrench:1581597032752087101> **API Latency:** ${apiLatency}`
  ].join("\n");

  return makeEmbed(description, "ZOYA BOT • PING");
}

client.once("ready", async () => {
  console.log(`[ZOYA] Logged in as ${client.user.tag}`);
  try {
    await rest.put(Routes.applicationCommands(client.user.id), {
      body: [pingCommand.toJSON()]
    });
    console.log("[ZOYA] Registered /ping.");
  } catch (error) {
    console.error("[ZOYA] Could not register /ping:", error);
  }
});

client.on("messageCreate", async message => {
  if (message.author.bot || !message.guild) return;
  if (message.content.trim().toLowerCase() !== "!ping") return;

  try {
    await message.reply({
      embeds: [await getPingEmbed()],
      allowedMentions: { repliedUser: false }
    });
  } catch (error) {
    console.error("[ZOYA] !ping failed:", error);
  }
});

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== "ping") return;

  try {
    await interaction.reply({ embeds: [await getPingEmbed()] });
  } catch (error) {
    console.error("[ZOYA] /ping failed:", error);
    const errorEmbed = makeEmbed(
      "<:red_x:1581997772964499490> Ping check could not be completed. Please try again.",
      "ZOYA BOT • ERROR"
    );
    if (interaction.deferred) {
      await interaction.editReply({ embeds: [errorEmbed] }).catch(() => {});
    } else if (!interaction.replied) {
      await interaction.reply({ embeds: [errorEmbed], ephemeral: true }).catch(() => {});
    }
  }
});

client.on("error", error => console.error("[ZOYA] Discord client error:", error));
process.on("unhandledRejection", error => console.error("[ZOYA] Unhandled rejection:", error));

client.login(token).catch(error => {
  console.error("[ZOYA] Login failed:", error);
  process.exit(1);
});
