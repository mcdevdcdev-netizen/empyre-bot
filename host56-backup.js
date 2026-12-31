const { ChannelType } = require("discord.js");

const GROUPS = [
  ["『 MAIN 』", [
    "📊・✧・ᴀᴄᴛɪᴠɪᴛʏ",
    "🤝・✧・ɪɴᴠɪᴛᴇꜱ",
    "📜・✧・ʀᴜʟᴇꜱ"
  ]],
  ["『 IMPORTANT 』", [
    "📢・✧・ᴀɴɴᴏᴜɴᴄᴇᴍᴇɴᴛ",
    "📝・✧・ᴄʜᴀɴɢᴇʟᴏɢ",
    "🔗・✧・ʟɪɴᴋꜱ",
    "🏗️・✧・ɪɴꜰʀᴀꜱᴛʀᴜᴄᴛᴜʀᴇ",
    "🚨・✧・ꜱᴄᴀᴍ-ʀᴇᴘᴏʀᴛ",
    "↩️・✧・ᴛᴏꜱ-ʀᴇꜰᴜɴᴅꜱ",
    "💳・✧・ᴘᴀʏᴍᴇɴᴛ",
    "🎁・✧・ᴘʀᴏᴍᴏᴛɪᴏɴꜱ"
  ]],
  ["『 OFFERS 』", [
    "🏷️・✧・ꜱᴘᴇᴄɪᴀʟ-ᴏꜰꜰᴇʀ",
    "📦・✧・ᴇᴍɪ-ᴘʟᴀɴ",
    "🎉・✧・ɢɪᴠᴇᴀᴡᴀʏ"
  ]],
  ["『 COMMUNITY 』", [
    "💬・✧・ɢʟᴏʙᴀʟ-ᴄʜᴀᴛ",
    "🤖・✧・ʙᴏᴛ-ᴄᴍᴅ",
    "⭐・✧・ʀᴇᴠɪᴇᴡꜱ"
  ]],
  ["『 DEV PLANS 』", [
    "🖥️・✧・ᴘᴀɪᴅ-ᴠᴘꜱ",
    "🎮・✧・ʙᴏᴛ-ʜᴏꜱᴛɪɴɢ",
    "🌐・✧・ᴡᴇʙ-ʜᴏꜱᴛɪɴɢ"
  ]],
  ["『 PLANS 』", [
    "💰・✧・ʙᴜᴅɢᴇᴛ-ᴘʟᴀɴꜱ",
    "📦・✧・ꜱᴛᴀɴᴅᴀʀᴅ-ᴘʟᴀɴꜱ",
    "💎・✧・ᴘʀᴇᴍɪᴜᴍ-ᴘʟᴀɴꜱ",
    "🌍・✧・ᴅᴏᴍᴀɪɴꜱ",
    "🛠️・✧・ᴘᴀɪᴅ-ᴡᴏʀᴋ"
  ]],
  ["『 FREE REWARDS 』", [
    "🎨・✧・ᴄʀᴇᴀᴛᴏʀ-ᴘʟᴀɴ",
    "🚀・✧・ʙᴏᴏꜱᴛᴇʀ",
    "💠・✧・ʙᴏᴏꜱᴛ-ᴘᴇʀᴋꜱ",
    "🎟️・✧・ꜰʀᴇᴇ-ᴘʟᴀɴꜱ",
    "🏆・✧・ʀᴇᴡᴀʀᴅꜱ"
  ]],
  ["『 SUPPORT 』", [
    "🎫・✧・ᴛɪᴄᴋᴇᴛ",
    "🐞・✧・ʙᴜɢ-ʀᴇᴘᴏʀᴛ",
    "💡・✧・ꜱᴜɢɢᴇꜱᴛɪᴏɴ",
    "🆘・✧・ʜᴇʟᴘ",
    "🔐・✧・ᴄʟᴀɪᴍ-ᴛɪᴄᴋᴇᴛ"
  ]],
  ["『 VOICE TALK 』", [
    "🔊・✧・ɢᴇɴᴇʀᴀʟ-ᴠᴄ",
    "🎧・✧・ɢᴀᴍɪɴɢ-ᴠᴄ",
    "👥・✧・ᴅᴜᴏ-ᴠᴄ",
    "💤・✧・ᴀꜰᴋ-ᴠᴄ"
  ], true],
  ["『 STAFF AREA 』", [
    "🛡️・✧・ꜱᴛᴀꜰꜰ-ᴄʜᴀᴛ",
    "📋・✧・ꜱᴛᴀꜰꜰ-ʟᴏɢꜱ",
    "🎯・✧・ᴛɪᴄᴋᴇᴛ-ᴄʟᴀɪᴍ",
    "⚙️・✧・ꜱᴛᴀꜰꜰ-ᴄᴍᴅ",
    "📣・✧・ꜱᴛᴀꜰꜰ-ᴀɴɴᴏᴜɴᴄᴇ"
  ]]
];

async function handle(message, raw, em, E) {
  if (raw.trim().toLowerCase() !== "!backup load host56") {
    await message.reply({
      embeds: [em("Usage: `!backup load host56`", "BACKUP HELP")],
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
    embeds: [em("HOST56 restore started. Existing channels and categories will be deleted. **All roles will be preserved.**", "HOST56 BACKUP")],
    allowedMentions: { parse: [] }
  });

  const existing = await message.guild.channels.fetch();
  const channels = [...existing.values()];
  const regular = channels.filter(c => c.type !== ChannelType.GuildCategory);
  const categories = channels.filter(c => c.type === ChannelType.GuildCategory);

  const deleteRegular = await Promise.allSettled(
    regular.map(c => c.delete("Server owner loaded HOST56 backup"))
  );
  const deleteCategories = await Promise.allSettled(
    categories.map(c => c.delete("Server owner loaded HOST56 backup"))
  );
  const deleteFailures =
    deleteRegular.filter(x => x.status === "rejected").length +
    deleteCategories.filter(x => x.status === "rejected").length;

  let categoryCount = 0;
  let channelCount = 0;
  let createFailures = 0;

  for (const [categoryName, channelNames, isVoice = false] of GROUPS) {
    try {
      const category = await message.guild.channels.create({
        name: categoryName,
        type: ChannelType.GuildCategory,
        reason: "Load updated HOST56 backup"
      });
      categoryCount++;

      for (const channelName of channelNames) {
        try {
          await message.guild.channels.create({
            name: channelName,
            type: isVoice ? ChannelType.GuildVoice : ChannelType.GuildText,
            parent: category.id,
            reason: "Load updated HOST56 backup"
          });
          channelCount++;
        } catch (error) {
          createFailures++;
          console.error("[HOST56] Channel create failed:", channelName, error.message);
        }
      }
    } catch (error) {
      createFailures += channelNames.length + 1;
      console.error("[HOST56] Category create failed:", categoryName, error.message);
    }
  }

  await message.channel.send({
    embeds: [em(
      E.check + " HOST56 restore finished.\n**Categories:** " + categoryCount + "/10\n**Channels:** " + channelCount + "/44\n**Delete failures:** " + deleteFailures + "\n**Create failures:** " + createFailures + "\n**Roles:** Preserved.",
      "HOST56 BACKUP RESULT"
    )],
    allowedMentions: { parse: [] }
  });
}

module.exports = { handle };
