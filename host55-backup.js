const {ChannelType}=require("discord.js");
const GROUPS=[
["『 MAIN 』",["✿ㆍ『🎯』ㆍᴀᴄᴛɪᴠɪᴛʏ","✿ㆍ『📨』ㆍɪɴᴠɪᴛᴇꜱ","✿ㆍ『📕』ㆍʀᴜʟᴇꜱ"]],
["『 IMPORTANT 』",["✿ㆍ『📢』ㆍᴀɴɴᴏᴜɴᴄᴇᴍᴇɴᴛ","✿ㆍ『📝』ㆍᴄʜᴀɴɢᴇʟᴏɢ","✿ㆍ『🔗』ㆍʟɪɴᴋꜱ","✿ㆍ『🖥️』ㆍɪɴꜰʀᴀꜱᴛʀᴜᴄᴛᴜʀᴇ","✿ㆍ『🚨』ㆍꜱᴄᴀᴍ-ʀᴇᴘᴏʀᴛ","✿ㆍ『💸』ㆍᴛᴏꜱ-ʀᴇꜰᴜɴᴅꜱ","✿ㆍ『💳』ㆍᴘᴀʏᴍᴇɴᴛ","✿ㆍ『📣』ㆍᴘʀᴏᴍᴏᴛɪᴏɴꜱ"]],
["『 OFFERS 』",["✿ㆍ『🛒』ㆍꜱᴘᴇᴄɪᴀʟ-ᴏꜰꜰᴇʀ","✿ㆍ『🥤』ㆍᴇᴍɪ-ᴘʟᴀɴ","✿ㆍ『🎁』ㆍɢɪᴠᴇᴀᴡᴀʏ"]],
["『 COMMUNITY 』",["✿ㆍ『💬』ㆍɢʟᴏʙᴀʟ-ᴄʜᴀᴛ","✿ㆍ『🤖』ㆍʙᴏᴛ-ᴄᴍᴅ","✿ㆍ『⭐』ㆍʀᴇᴠɪᴇᴡꜱ"]],
["『 DEV PLANS 』",["✿ㆍ『⚡』ㆍᴘᴀɪᴅ-ᴠᴘꜱ","✿ㆍ『🤖』ㆍʙᴏᴛ-ʜᴏꜱᴛɪɴɢ","✿ㆍ『🌐』ㆍᴡᴇʙ-ʜᴏꜱᴛɪɴɢ"]],
["『 PLANS 』",["✿ㆍ『🛒』ㆍʙᴜᴅɢᴇᴛ-ᴘʟᴀɴꜱ","✿ㆍ『📦』ㆍꜱᴛᴀɴᴅᴀʀᴅ-ᴘʟᴀɴꜱ","✿ㆍ『💎』ㆍᴘʀᴇᴍɪᴜᴍ-ᴘʟᴀɴꜱ","✿ㆍ『🌍』ㆍᴅᴏᴍᴀɪɴꜱ","✿ㆍ『💳』ㆍᴘᴀɪᴅ-ᴡᴏʀᴋ"]],
["『 FREE REWARDS 』",["✿ㆍ『🎥』ㆍᴄʀᴇᴀᴛᴏʀ-ᴘʟᴀɴ","✿ㆍ『🚀』ㆍʙᴏᴏꜱᴛᴇʀ","✿ㆍ『✨』ㆍʙᴏᴏꜱᴛ-ᴘᴇʀᴋꜱ","✿ㆍ『🎁』ㆍꜰʀᴇᴇ-ᴘʟᴀɴꜱ","✿ㆍ『🏆』ㆍʀᴇᴡᴀʀᴅꜱ"]],
["『 SUPPORT 』",["✿ㆍ『🎫』ㆍᴛɪᴄᴋᴇᴛ","✿ㆍ『🐛』ㆍʙᴜɢ-ʀᴇᴘᴏʀᴛ","✿ㆍ『💡』ㆍꜱᴜɢɢᴇꜱᴛɪᴏɴ","✿ㆍ『❓』ㆍʜᴇʟᴘ","✿ㆍ『📨』ㆍᴄʟᴀɪᴍ-ᴛɪᴄᴋᴇᴛ"]],
["『 VOICE TALK 』",["✿ㆍ『🏀』ㆍɢᴇɴᴇʀᴀʟ-ᴠᴄ","✿ㆍ『🎮』ㆍɢᴀᴍɪɴɢ-ᴠᴄ","✿ㆍ『📢』ㆍᴅᴜᴏ-ᴠᴄ","✿ㆍ『🔕』ㆍᴀꜰᴋ-ᴠᴄ"],true],
["『 STAFF AREA 』",["✿ㆍ『🔒』ㆍꜱᴛᴀꜰꜰ-ᴄʜᴀᴛ","✿ㆍ『📋』ㆍꜱᴛᴀꜰꜰ-ʟᴏɢꜱ","✿ㆍ『🎫』ㆍᴛɪᴄᴋᴇᴛ-ᴄʟᴀɪᴍ","✿ㆍ『⚙️』ㆍꜱᴛᴀꜰꜰ-ᴄᴍᴅ","✿ㆍ『📢』ㆍꜱᴛᴀꜰꜰ-ᴀɴɴᴏᴜɴᴄᴇ"]]
];
async function handle(message,raw,em,E){
 if(raw.trim()!=="!backup load HOST55"){await message.reply({embeds:[em("Usage: `!backup load HOST55`","BACKUP HELP")]});return;}
 if(message.author.id!==message.guild.ownerId){await message.reply({embeds:[em(E.cross+" Only this server's owner can use this command.","OWNER ONLY")]});return;}
 const bot=message.guild.members.me;
 if(!bot||!bot.permissions.has("ManageChannels")){await message.reply({embeds:[em(E.cross+" I need **Manage Channels** permission.","MISSING PERMISSION")]});return;}
 await message.reply({embeds:[em("HOST55 restore started. Existing channels/categories will be deleted. **Roles will be kept.**","HOST55 BACKUP")]});
 const existing=await message.guild.channels.fetch();
 const channels=[...existing.values()];
 const regular=channels.filter(c=>c.type!==ChannelType.GuildCategory);
 const categories=channels.filter(c=>c.type===ChannelType.GuildCategory);
 const del1=await Promise.allSettled(regular.map(c=>c.delete("Server owner loaded HOST55 backup")));
 const del2=await Promise.allSettled(categories.map(c=>c.delete("Server owner loaded HOST55 backup")));
 const deleteFailures=del1.filter(x=>x.status==="rejected").length+del2.filter(x=>x.status==="rejected").length;
 let categoryCount=0,channelCount=0,createFailures=0;
 for(const [name,list,isVoice=false] of GROUPS){
  try{
   const category=await message.guild.channels.create({name,type:ChannelType.GuildCategory,reason:"Load HOST55 channel backup"});
   categoryCount++;
   for(const channelName of list){
    try{await message.guild.channels.create({name:channelName,type:isVoice?ChannelType.GuildVoice:ChannelType.GuildText,parent:category.id,reason:"Load HOST55 channel backup"});channelCount++;}
    catch(e){createFailures++;console.error("[ZOYA HOST55] Channel create failed:",channelName,e.message);}
   }
  }catch(e){createFailures+=list.length+1;console.error("[ZOYA HOST55] Category create failed:",name,e.message);}
 }
 await message.channel.send({embeds:[em(E.check+" HOST55 restore finished.\n**Categories:** "+categoryCount+"/10\n**Channels:** "+channelCount+"/44\n**Delete failures:** "+deleteFailures+"\n**Create failures:** "+createFailures+"\n**Roles:** Preserved.","HOST55 BACKUP RESULT")],allowedMentions:{parse:[]}});
}
module.exports={handle};
