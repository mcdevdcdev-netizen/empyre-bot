const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  WebSocketStatus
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
  .setDescription("Check ZOYA BOT connection and service status.");

async function getPingStatus() {
  const botOnline = client.isReady();
  const connected = botOnline && client.ws.status === WebSocketStatus.Ready;
  const serviceRunning = true; // This response can only be generated while the bot process is running.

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

  const gatewayPing = Number.isFinite(client.ws.ping)
    ? `${Math.round(client.ws.ping)}ms`
    : "Unavailable";

  return [
    `${botOnline ? "<:ms_statusup:1581298354539733153>" : "<:statusdown:1581998344547336264>"} **Bot:** ${botOnline ? "Online" : "Offline"}`,
    `${connected ? "<:green_check:1581300414131867779>" : "<:statusdown:1581998344547336264>"} **Connection:** ${connected ? "Connected" : "Disconnected"}`,
    `${serviceRunning ? "<:ms_statusup:1581298354539733153>" : "<:statusdown:1581998344547336264>"} **Service:** ${serviceRunning ? "Running" : "Stopped"}`,
    `<:config:1581298831260254241> **Ping:** ${gatewayPing}`,
    `<:config:1581298831260254241> **API Latency:** ${apiLatency}`
  ].join("\n");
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
    await message.reply({ content: await getPingStatus(), allowedMentions: { repliedUser: false } });
  } catch (error) {
    console.error("[ZOYA] !ping failed:", error);
  }
});

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== "ping") return;

  try {
    await interaction.reply({ content: await getPingStatus() });
  } catch (error) {
    console.error("[ZOYA] /ping failed:", error);
    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: "ZOYA ping check failed.", ephemeral: true }).catch(() => {});
    }
  }
});

client.on("error", error => console.error("[ZOYA] Discord client error:", error));
process.on("unhandledRejection", error => console.error("[ZOYA] Unhandled rejection:", error));

client.login(token).catch(error => {
  console.error("[ZOYA] Login failed:", error);
  process.exit(1);
});
