const { Client, GatewayIntentBits, REST, Routes } = require("discord.js");

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error("[ZOYA] DISCORD_TOKEN is missing. Configure it in Railway.");
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

client.once("ready", async () => {
  console.log(`[ZOYA] Logged in as ${client.user.tag}`);

  const rest = new REST({ version: "10" }).setToken(token);

  try {
    // Remove every globally registered slash command.
    await rest.put(Routes.applicationCommands(client.user.id), { body: [] });
    console.log("[ZOYA] Global slash commands cleared.");

    // Also clear any guild-specific slash commands.
    for (const guild of client.guilds.cache.values()) {
      try {
        await rest.put(
          Routes.applicationGuildCommands(client.user.id, guild.id),
          { body: [] }
        );
        console.log(`[ZOYA] Cleared guild commands: ${guild.name} (${guild.id})`);
      } catch (error) {
        console.error(`[ZOYA] Could not clear commands in ${guild.id}:`, error.message);
      }
    }

    console.log("[ZOYA] Reset complete. Bot is online with no commands enabled.");
  } catch (error) {
    console.error("[ZOYA] Slash-command cleanup failed:", error);
  }
});

client.on("error", error => console.error("[ZOYA] Discord client error:", error));
process.on("unhandledRejection", error => console.error("[ZOYA] Unhandled rejection:", error));

client.login(token).catch(error => {
  console.error("[ZOYA] Login failed:", error);
  process.exit(1);
});
