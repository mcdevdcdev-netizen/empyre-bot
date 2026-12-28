const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionsBitField,
  AutoModerationRuleEventType,
  AutoModerationRuleTriggerType,
  AutoModerationActionType,
  AutoModerationRuleKeywordPresetType
} = require("discord.js");

const PREFIX = "ZOYA • AutoMod • ";
const F = PermissionsBitField.Flags;
const slash = new SlashCommandBuilder()
  .setName("automod-native")
  .setDescription("Manage ZOYA's native Discord AutoMod rules.")
  .setDMPermission(false)
  .addSubcommand(s => s.setName("setup").setDescription("Create ZOYA's native AutoMod rules in this server."))
  .addSubcommand(s => s.setName("status").setDescription("Count this server's native AutoMod rules."))
  .addSubcommand(s => s.setName("clear").setDescription("Remove only native AutoMod rules created by ZOYA."));

const definitions = [
  { key: "spam", name: "Spam", triggerType: AutoModerationRuleTriggerType.Spam, triggerMetadata: {}, message: "Please do not send spam." },
  { key: "mentions", name: "Mass mentions", triggerType: AutoModerationRuleTriggerType.MentionSpam, triggerMetadata: { mentionTotalLimit: 5 }, message: "Too many mentions in one message." },
  { key: "content-safety", name: "Content safety filter", triggerType: AutoModerationRuleTriggerType.KeywordPreset, triggerMetadata: { presets: [AutoModerationRuleKeywordPresetType.Profanity, AutoModerationRuleKeywordPresetType.SexualContent, AutoModerationRuleKeywordPresetType.Slurs] }, message: "This message was blocked by the server content safety filter." },
  { key: "invites", name: "Discord invite links", triggerType: AutoModerationRuleTriggerType.Keyword, triggerMetadata: { keywordFilter: ["discord.gg/", "discord.com/invite/", "discordapp.com/invite/"] }, message: "Discord invite links are not allowed here." },
  { key: "scam-bait", name: "Common gift scams", triggerType: AutoModerationRuleTriggerType.Keyword, triggerMetadata: { keywordFilter: ["free nitro", "nitro gift", "steam gift"] }, message: "This message matched a common gift-scam phrase." }
];

function embed(description, title = "ZOYA BOT • NATIVE AUTOMOD") {
  return new EmbedBuilder().setColor(0x8B5CF6).setTitle(title).setDescription(String(description).slice(0, 3900)).setFooter({ text: "ZOYA BOT • Discord AutoMod" }).setTimestamp();
}
function canManage(member) {
  return member?.permissions?.has(F.ManageGuild) || member?.permissions?.has(F.Administrator);
}
function ownedByZoya(rule, client) {
  return rule.creatorId === client.user.id && rule.name.startsWith(PREFIX);
}
async function execute(guild, member, action, reply, client) {
  if (!guild || !member) return reply("Use this command inside a server.");
  if (!canManage(member)) return reply("You need **Manage Server** permission.");
  const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
  if (!me?.permissions.has(F.ManageGuild)) return reply("I need the **Manage Server** permission to create or manage native AutoMod rules.");
  let rules;
  try { rules = await guild.autoModerationRules.fetch(); }
  catch (error) { console.error("[ZOYA] Native AutoMod fetch failed:", error); return reply("I could not read native AutoMod rules. Check my **Manage Server** permission and try again."); }

  if (action === "status") {
    const own = rules.filter(rule => ownedByZoya(rule, client));
    return reply("**NATIVE DISCORD AUTOMOD STATUS**\nTotal rules in this server: **" + rules.size + "**\nZOYA-managed rules: **" + own.size + "/" + definitions.length + "**\n\n" + (own.size ? own.map(rule => "• " + rule.name.slice(PREFIX.length) + " — " + (rule.enabled ? "ON" : "OFF")).join("\n") : "No ZOYA native rules found.") + "\n\nThis is Discord's built-in AutoMod, not only ZOYA's message scanner.");
  }

  if (action === "clear") {
    const own = rules.filter(rule => ownedByZoya(rule, client));
    if (!own.size) return reply("There are no ZOYA-managed native AutoMod rules to remove.");
    let removed = 0;
    for (const rule of own.values()) {
      try { await rule.delete("Removed by a server manager using ZOYA native AutoMod clear"); removed++; }
      catch (error) { console.error("[ZOYA] Could not delete native AutoMod rule " + rule.id + ":", error.message); }
    }
    return reply("Removed **" + removed + "/" + own.size + "** ZOYA-managed native AutoMod rules. Other bots' and manually-created rules were left untouched.");
  }

  if (action !== "setup") return reply("Usage: `!automod-native setup`, `status` or `clear`.");
  const existingNames = new Set(rules.filter(rule => ownedByZoya(rule, client)).map(rule => rule.name));
  let created = 0, skipped = 0, failed = [];
  for (const def of definitions) {
    const name = PREFIX + def.name;
    if (existingNames.has(name)) { skipped++; continue; }

    // Discord permits only ONE Keyword Preset rule per server. Reuse and
    // upgrade ZOYA's earlier profanity-only rule instead of creating another.
    if (def.triggerType === AutoModerationRuleTriggerType.KeywordPreset) {
      const presetRule = rules.find(rule => rule.triggerType === AutoModerationRuleTriggerType.KeywordPreset);
      if (presetRule) {
        if (ownedByZoya(presetRule, client)) {
          try {
            await presetRule.edit({
              name,
              triggerMetadata: def.triggerMetadata,
              reason: "Combine ZOYA content safety presets into Discord's single allowed preset rule"
            });
            skipped++;
          } catch (error) {
            console.error("[ZOYA] Native AutoMod preset update failed:", error);
            failed.push(def.name + " (" + (error.rawError?.message || error.message || "Discord API error") + ")");
          }
        } else {
          failed.push(def.name + " (another bot or an admin already uses Discord's one allowed Keyword Preset rule)");
        }
        continue;
      }
    }

    if (rules.size + created >= 10) { failed.push(def.name + " (Discord's 10-rule server limit reached)"); continue; }
    try {
      await guild.autoModerationRules.create({
        name,
        eventType: AutoModerationRuleEventType.MessageSend,
        triggerType: def.triggerType,
        triggerMetadata: def.triggerMetadata,
        actions: [{ type: AutoModerationActionType.BlockMessage, metadata: { customMessage: def.message } }],
        enabled: true,
        reason: "ZOYA BOT native Discord AutoMod setup"
      });
      created++;
    } catch (error) {
      console.error("[ZOYA] Native AutoMod create failed for " + def.name + ":", error);
      failed.push(def.name + " (" + (error.rawError?.message || error.message || "Discord API error") + ")");
    }
  }
  const total = rules.size + created;
  const lines = [
    "**NATIVE DISCORD AUTOMOD SETUP**",
    "Created: **" + created + "**",
    "Already present: **" + skipped + "**",
    "Existing server rules: **" + rules.size + "**",
    "Rules after setup: **" + total + "/10**",
    "",
    created || skipped ? "ZOYA native rules are enabled. Discord blocks matching messages before they appear." : "No rules were created."
  ];
  if (failed.length) lines.push("", "**Not created:**\n" + failed.slice(0, 8).join("\n"));
  lines.push("", "Run `!automod-native status` to check the rules. ZOYA creates only useful moderation rules; it does not generate fake or duplicate rules just to inflate a badge count.");
  return reply(lines.join("\n"));
}

async function prefix(message, raw, client) {
  const action = String(raw || "").trim().split(/\s+/)[0]?.toLowerCase() || "status";
  return execute(message.guild, message.member, action, text => message.reply({ embeds: [embed(text)], allowedMentions: { repliedUser: false } }), client);
}
async function interaction(i, client) {
  const action = i.options.getSubcommand();
  await i.deferReply({ ephemeral: true });
  const member = await i.guild.members.fetch(i.user.id).catch(() => null);
  return execute(i.guild, member, action, text => i.editReply({ embeds: [embed(text)] }), client);
}
module.exports = { slash, prefix, interaction };
