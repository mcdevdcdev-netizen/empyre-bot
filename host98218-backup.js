const { ChannelType } = require("discord.js");

const GROUPS = [
  ["MAIN", [
    "〆〢ᴡᴇʟᴄᴏᴍᴇ",
    "✦〢ɪɴᴠɪᴛᴇs",
    "❖〢ʙᴏᴏsᴛ"
  ]],
  ["INFORMATION", [
    "〆〢ᴀɴɴᴏᴜɴᴄᴇᴍᴇɴᴛ",
    "✦〢ᴜᴘᴅᴀᴛᴇ",
    "❖〢ɢᴜɪᴅᴇʟɪɴᴇ",
    "〆〢ᴄʜᴀɴɢᴇ-ʟᴏɢs",
    "✦〢ᴘᴀʏᴍᴇɴᴛ-ᴍᴇᴛʜᴏᴅs",
    "❖〢ʟɪɴᴋs",
    "〆〢ɪɴꜰʀᴀꜱᴛʀᴜᴄᴛᴜʀᴇ",
    "✦〢sᴄᴀᴍ-ʀᴇᴘᴏʀᴛ",
    "❖〢ʀᴇғᴜɴᴅ-ɢᴜɪᴅᴇʟɪɴᴇ",
    "〆〢sᴘᴇᴄɪᴀʟ-ᴏғғᴇʀ",
    "✦〢ᴘʀᴏᴍᴏᴛɪᴏɴ"
  ]],
  ["COMMUNITY", [
    "〆〢ᴄʜᴀᴛ",
    "✦〢ᴍᴇᴅɪᴀ",
    "❖〢ʙᴏᴛ-ᴄᴍᴅ"
  ]],
  ["FREE-PLANS", [
    "〆〢ғʀᴇᴇ-ᴍᴄ-ᴘʟᴀɴs",
    "✦〢ғʀᴇᴇ-ᴠᴘs-ᴘʟᴀɴs",
    "❖〢ʙᴏᴏsᴛ-ᴘʟᴀɴs",
    "〆〢ᴄᴜsᴛᴏᴍ-ᴘʟᴀɴs"
  ]],
  ["PLANS", [
    "〆〢ʙᴜᴅɢᴇᴛ-ᴘʟᴀɴs",
    "✦〢sᴛᴀɴᴅᴀʀᴅ-ᴘʟᴀɴs",
    "❖〢ᴘʀᴇᴍɪᴜᴍ-ᴘʟᴀɴs",
    "〆〢ᴅᴏᴍᴀɪɴ-ᴘʟᴀɴs"
  ]],
  ["VPS PLANS", [
    "〆〢ᴘʀᴇᴍɪᴜᴍ-ᴠᴘs-ᴘʟᴀɴs",
    "✦〢ᴀᴍᴅ-ᴇᴘʏᴄ",
    "❖〢ɪɴᴛᴇʟ-ᴘʟᴀɴs"
  ]],
  ["SUPPORT", [
    "〆〢ᴛɪᴄᴋᴇᴛ-sᴜᴘᴘᴏʀᴛ",
    "✦〢sᴛᴀғғ-ᴀᴘᴘʟʏ"
  ]],
  ["VOICE ARENA", [
    { name: "〆〢ᴘᴜʙʟɪᴄ-ᴠᴄ", type: ChannelType.GuildVoice },
    { name: "✦〢ᴅᴜᴏ", type: ChannelType.GuildVoice },
    { name: "❖〢ᴛʀɪᴏ", type: ChannelType.GuildVoice },
    { name: "〆〢ᴄʟɪᴇɴᴛ-ᴠᴄ", type: ChannelType.GuildVoice }
  ]],
  ["STAFF ARENA", [
    "〆〢sᴛᴀғғ-ᴀɴɴᴏᴜɴᴄᴇᴍᴇɴᴛ",
    "✦〢sᴛᴀғғ-ᴜᴘɢʀᴀᴅᴇ-ɪɴғᴏ",
    "❖〢sᴛᴀғғ-ᴄʜᴀᴛ",
    "〆〢sᴛᴀғғ-ᴍᴇᴅɪᴀ",
    "✦〢sᴛᴀғғ-ʙᴏᴛ-ᴄᴍᴅ"
  ]]
];

async function handle(message, raw, em, E) {
  if (!["!backup load 98218", "!backup load host98218"].includes(raw.trim().toLowerCase())) {
    await message.reply({
      embeds: [em("Usage: `!backup load 98218`", "BACKUP HELP")],
      allowedMentions: { parse: [] }
    });
    return;
  }

  const member = await message.guild.members.fetch(message.author.id).catch(() => null);
  const isServerOwner = message.author.id === message.guild.ownerId;
  const isAdministrator = Boolean(member?.permissions?.has("Administrator"));
  if (!isServerOwner && !isAdministrator) {
    await message.reply({
      embeds: [em(E.cross + " Only the server owner or a member with the Administrator permission can use this command.", "OWNER ONLY")],
      allowedMentions: { parse: [] }
    });
    return;
  }

  const bot = message.guild.members.me;
  if (!bot || !bot.permissions.has("ManageChannels")) {
    await message.reply({
      embeds: [em(E.cross + " I need **Manage Channels** permission.", "MISSING PERMISSION")],
      allowedMentions: { parse: [] }
    });
    return;
  }

  await message.reply({
    embeds: [em("Template 98218 restore started. Existing channels and categories will be deleted. **All roles will be preserved.**", "TEMPLATE HOST98218 BACKUP")],
    allowedMentions: { parse: [] }
  });

  const existing = await message.guild.channels.fetch();
  const channels = [...existing.values()];
  const regular = channels.filter(c => c.type !== ChannelType.GuildCategory);
  const categories = channels.filter(c => c.type === ChannelType.GuildCategory);

  const deleteRegular = await Promise.allSettled(
    regular.map(c => c.delete("Server owner loaded ZOYA template 98218"))
  );
  const deleteCategories = await Promise.allSettled(
    categories.map(c => c.delete("Server owner loaded ZOYA template 98218"))
  );
  const deleteFailures =
    deleteRegular.filter(x => x.status === "rejected").length +
    deleteCategories.filter(x => x.status === "rejected").length;

  let categoryCount = 0;
  let channelCount = 0;
  let createFailures = 0;

  for (const [categoryName, entries] of GROUPS) {
    try {
      const category = await message.guild.channels.create({
        name: categoryName,
        type: ChannelType.GuildCategory,
        reason: "Load ZOYA template 98218"
      });
      categoryCount++;

      for (const entry of entries) {
        const channelName = typeof entry === "string" ? entry : entry.name;
        const type = typeof entry === "string" ? ChannelType.GuildText : entry.type;
        try {
          await message.guild.channels.create({
            name: channelName,
            type,
            parent: category.id,
            reason: "Load ZOYA template 98218"
          });
          channelCount++;
        } catch (error) {
          createFailures++;
          console.error("[ZOYA TEMPLATE HOST98218] Channel create failed:", channelName, error.message);
        }
      }
    } catch (error) {
      createFailures += entries.length + 1;
      console.error("[ZOYA TEMPLATE HOST98218] Category create failed:", categoryName, error.message);
    }
  }

  await message.channel.send({
    embeds: [em(
      E.check + " Template 98218 restore finished.\n**Categories:** " + categoryCount + "/9\n**Channels:** " + channelCount + "/39\n**Delete failures:** " + deleteFailures + "\n**Create failures:** " + createFailures + "\n**Roles:** Preserved.",
      "ZOYA TEMPLATE HOST98218 RESULT"
    )],
    allowedMentions: { parse: [] }
  });
}

module.exports = { handle };
