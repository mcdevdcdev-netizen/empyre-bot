const { ChannelType } = require("discord.js");

const GROUPS = [
  ["『 ENTRANCE 』", [
    "⤷🔎ㆍᴄʟɪᴄᴋ-ᴍᴇ◞"
  ]],
  ["『 WELCOME 』", [
    "⤷🌿ㆍᴡᴇʟᴄᴏᴍᴇ◞",
    "⤷🌿ㆍɪɴᴠɪᴛᴇꜱ◞",
    "⤷📕ㆍʀᴜʟᴇꜱ◞",
    "⤷🎯ㆍᴀᴄᴛɪᴠɪᴛʏ◞",
    "⤷🎐ㆍᴄᴜꜱᴛᴏᴍᴇʀ-ᴘʀᴏᴏꜰ◞"
  ]],
  ["『 IMPORTANT 』", [
    "⤷📑ㆍꜱᴛᴀꜰꜰ-ᴀᴘᴘʟɪᴄᴀᴛɪᴏɴ◞",
    "⤷🛟ㆍɪɴꜰᴏʀᴍᴀᴛɪᴏɴ◞",
    "⤷🧃ㆍꜱᴛᴀᴛᴜꜱ◞",
    "⤷🧩ㆍʟɪɴᴋꜱ◞",
    "⤷🪴ㆍᴘᴏʟʟꜱ◞",
    "⤷🍂ㆍᴄʜᴀɴɢᴇʟᴏɢ◞",
    "⤷🍄ㆍɢɪᴠᴇᴀᴡᴀʏ◞"
  ]],
  ["『 PLANS 』", [
    "⤷🛒ㆍꜱᴘᴇᴄɪᴀʟ-ᴘʟᴀɴꜱ◞",
    "⤷🛒ㆍᴍɪɴᴇᴄʀᴀꜰᴛ-ᴘʟᴀɴꜱ◞",
    "⤷🛒ㆍᴠᴘꜱ-ᴘʟᴀɴꜱ◞",
    "⤷🛒ㆍꜰʀᴇᴇ-ᴘʟᴀɴꜱ◞"
  ]],
  ["『 BOOSTER 』", [
    "⤷🪀ㆍʙᴏᴏꜱᴛ-ᴘᴇʀᴋꜱ◞",
    "⤷🪀ㆍʙᴏᴏꜱᴛᴇʀ◞"
  ]],
  ["『 SHARE YOUR THOUGHTS 』", [
    "⤷🏵ㆍꜱᴜɢɢᴇꜱᴛɪᴏɴ◞",
    "⤷🏵ㆍꜰᴇᴇᴅʙᴀᴄᴋ◞"
  ]],
  ["『 PARTNERS 』", [
    "⤷🍀ㆍᴘᴀʀᴛɴᴇʀꜱʜɪᴘ◞",
    "⤷🍀ㆍᴘᴀʀᴛɴᴇʀꜱʜɪᴘ-ʀᴇǫᴜɪʀᴇᴍᴇɴᴛ◞"
  ]],
  ["『 MAIN 』", [
    "⤷🌴ㆍɢʟᴏʙᴀʟ-ᴄʜᴀᴛ◞",
    "⤷🌵ㆍʙᴏᴛ-ᴄᴍᴅ◞",
    "⤷🌵ㆍᴍᴇᴅɪᴀ◞"
  ]],
  ["『 SUPPORT 』", [
    "⤷🧩ㆍᴛɪᴄᴋᴇᴛ◞",
    "⤷🧩ㆍᴘᴜʙʟɪᴄ-ꜱᴜᴘᴘᴏʀᴛ◞",
    { name: "⤷🧩ㆍꜱᴜᴘᴘᴏʀᴛ-ᴠᴄ", type: ChannelType.GuildVoice }
  ]]
];

async function handle(message, raw, em, E) {
  if (raw.trim().toLowerCase() !== "!backup host57") {
    await message.reply({
      embeds: [em("Usage: `!backup host57`", "BACKUP HELP")],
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
    embeds: [em("HOST57 restore started. Existing channels and categories will be deleted. **All roles will be preserved.**", "HOST57 BACKUP")],
    allowedMentions: { parse: [] }
  });

  const existing = await message.guild.channels.fetch();
  const channels = [...existing.values()];
  const regular = channels.filter(c => c.type !== ChannelType.GuildCategory);
  const categories = channels.filter(c => c.type === ChannelType.GuildCategory);

  const deleteRegular = await Promise.allSettled(regular.map(c => c.delete("Server owner loaded HOST57 backup")));
  const deleteCategories = await Promise.allSettled(categories.map(c => c.delete("Server owner loaded HOST57 backup")));
  const deleteFailures =
    deleteRegular.filter(x => x.status === "rejected").length +
    deleteCategories.filter(x => x.status === "rejected").length;

  let categoryCount = 0;
  let channelCount = 0;
  let createFailures = 0;

  for (const [categoryName, channelEntries] of GROUPS) {
    try {
      const category = await message.guild.channels.create({
        name: categoryName,
        type: ChannelType.GuildCategory,
        reason: "Load HOST57 backup"
      });
      categoryCount++;

      for (const entry of channelEntries) {
        const channelName = typeof entry === "string" ? entry : entry.name;
        const type = typeof entry === "string" ? ChannelType.GuildText : entry.type;
        try {
          await message.guild.channels.create({
            name: channelName,
            type,
            parent: category.id,
            reason: "Load HOST57 backup"
          });
          channelCount++;
        } catch (error) {
          createFailures++;
          console.error("[HOST57] Channel create failed:", channelName, error.message);
        }
      }
    } catch (error) {
      createFailures += channelEntries.length + 1;
      console.error("[HOST57] Category create failed:", categoryName, error.message);
    }
  }

  await message.channel.send({
    embeds: [em(
      E.check + " HOST57 restore finished.\n**Categories:** " + categoryCount + "/9\n**Channels:** " + channelCount + "/29\n**Delete failures:** " + deleteFailures + "\n**Create failures:** " + createFailures + "\n**Roles:** Preserved.",
      "HOST57 BACKUP RESULT"
    )],
    allowedMentions: { parse: [] }
  });
}

module.exports = { handle };
