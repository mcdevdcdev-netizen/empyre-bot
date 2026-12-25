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

  const description = [
    `${online ? "<:ms_statusup:1581298354539733153>" : "<:statusdown:1581998344547336264>"} **Bot:** ${online ? "Online" : "Offline"}`,
    `${connected ? "<:green_check:1581300414131867779>" : "<:statusdown:1581998344547336264>"} **Connection:** ${connected ? "Connected" : "Disconnected"}`,
    `${serviceRunning ? "<:ms_statusup:1581298354539733153>" : "<:statusdown:1581998344547336264>"} **Service:** ${serviceRunning ? "Running" : "Stopped"}`,
    `<:config:1581298831260254241> **Ping:** ${gatewayPing}`,
    `<:config:1581298831260254241> **API Latency:** ${apiLatency}`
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
      "<:statusdown:1581998344547336264> Ping check could not be completed. Please try again.",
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
