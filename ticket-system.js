const {ChannelType,PermissionFlagsBits,EmbedBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,SlashCommandBuilder}=require("discord.js");

const slash=new SlashCommandBuilder()
 .setName("ticket")
 .setDescription("Create and manage private support tickets.")
 .setDMPermission(false)
 .addSubcommand(s=>s.setName("setup").setDescription("Post the support ticket panel in this channel."))
 .addSubcommand(s=>s.setName("panel").setDescription("Post another support ticket panel here."))
 .addSubcommand(s=>s.setName("claim").setDescription("Claim the current ticket."))
 .addSubcommand(s=>s.setName("close").setDescription("Close the current ticket."));

const color=0x8B5CF6;
const makePanel=()=>({
 embeds:[new EmbedBuilder().setColor(color).setTitle("ZOYA BOT • SUPPORT CENTER").setDescription("Need help? Press **Create Ticket** below to open a private support channel.\n\nOur staff will assist you as soon as possible.").setFooter({text:"ZOYA BOT • Ticket Support"})],
 components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("zoya_ticket_create").setLabel("Create Ticket").setStyle(ButtonStyle.Primary))]
});
const error=(msg)=>new EmbedBuilder().setColor(0xED4245).setDescription(msg);
const isStaff=m=>m.permissions.has(PermissionFlagsBits.ManageChannels)||m.permissions.has(PermissionFlagsBits.Administrator);
async function createTicket(guild,user){
 const existing=guild.channels.cache.find(c=>c.type===ChannelType.GuildText&&c.topic?.includes("ZOYA_TICKET_OWNER:"+user.id));
 if(existing)return existing;
 let category=guild.channels.cache.find(c=>c.type===ChannelType.GuildCategory&&c.name.toLowerCase()==="tickets");
 if(!category)category=await guild.channels.create({name:"Tickets",type:ChannelType.GuildCategory,reason:"ZOYA ticket system setup"});
 const channel=await guild.channels.create({
  name:("ticket-"+user.username).toLowerCase().replace(/[^a-z0-9-]/g,"").slice(0,80)||"ticket",
  type:ChannelType.GuildText,parent:category.id,
  topic:"ZOYA_TICKET_OWNER:"+user.id,
  permissionOverwrites:[
   {id:guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
   {id:user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.AttachFiles]},
   {id:guild.members.me.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.ManageChannels,PermissionFlagsBits.ManageMessages]}
  ],reason:"Support ticket created by "+user.tag
 });
 const row=new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId("zoya_ticket_claim").setLabel("Claim").setStyle(ButtonStyle.Success),
  new ButtonBuilder().setCustomId("zoya_ticket_close").setLabel("Close Ticket").setStyle(ButtonStyle.Danger)
 );
 await channel.send({content:user.toString(),embeds:[new EmbedBuilder().setColor(color).setTitle("SUPPORT TICKET").setDescription("Hello "+user.toString()+"! Please describe your issue.\n\nA staff member will be with you shortly.").setFooter({text:"ZOYA BOT • Private Support"})],components:[row],allowedMentions:{users:[user.id]}});
 return channel;
}
async function closeTicket(channel,actor){
 if(!channel?.topic?.includes("ZOYA_TICKET_OWNER:"))return false;
 await channel.send({embeds:[new EmbedBuilder().setColor(0xED4245).setDescription("Ticket closed by "+actor.toString()+". This channel will be deleted in 5 seconds.")]});
 setTimeout(()=>channel.delete("ZOYA support ticket closed").catch(()=>{}),5000);
 return true;
}
async function handleButton(i){
 if(!i.isButton()||!i.customId.startsWith("zoya_ticket_"))return false;
 if(i.customId==="zoya_ticket_create"){
  await i.deferReply({ephemeral:true});
  try{const channel=await createTicket(i.guild,i.user);await i.editReply({content:"Your ticket is ready: "+channel.toString()});}
  catch(e){console.error("[ZOYA] Ticket creation failed:",e);await i.editReply({content:"Could not create your ticket. Please check my Manage Channels permission."});}
  return true;
 }
 if(i.customId==="zoya_ticket_claim"){
  if(!isStaff(i.member))return i.reply({content:"Only staff with Manage Channels permission can claim tickets.",ephemeral:true});
  if(!i.channel.topic?.includes("ZOYA_TICKET_OWNER:"))return i.reply({content:"This is not a ZOYA ticket channel.",ephemeral:true});
  await i.reply({embeds:[new EmbedBuilder().setColor(color).setDescription("Ticket claimed by "+i.user.toString()+".")]});
  return true;
 }
 if(i.customId==="zoya_ticket_close"){
  const ownerId=i.channel.topic?.match(/ZOYA_TICKET_OWNER:(\d+)/)?.[1];
  if(i.user.id!==ownerId&&!isStaff(i.member))return i.reply({content:"Only the ticket owner or staff can close this ticket.",ephemeral:true});
  await i.deferReply();
  await closeTicket(i.channel,i.user);
  return true;
 }
 return false;
}
async function run(interaction,sub){
 const ch=interaction.channel;
 if(sub==="setup"||sub==="panel"){
  if(!isStaff(interaction.member))return interaction.reply({content:"You need Manage Channels permission to set up tickets.",ephemeral:true});
  await interaction.reply(makePanel());return;
 }
 if(sub==="claim"){
  if(!isStaff(interaction.member))return interaction.reply({content:"You need Manage Channels permission to claim tickets.",ephemeral:true});
  if(!ch.topic?.includes("ZOYA_TICKET_OWNER:"))return interaction.reply({content:"This is not a ZOYA ticket channel.",ephemeral:true});
  return interaction.reply({embeds:[new EmbedBuilder().setColor(color).setDescription("Ticket claimed by "+interaction.user.toString()+".")]});
 }
 if(sub==="close"){
  const ownerId=ch.topic?.match(/ZOYA_TICKET_OWNER:(\d+)/)?.[1];
  if(!ownerId)return interaction.reply({content:"This is not a ZOYA ticket channel.",ephemeral:true});
  if(interaction.user.id!==ownerId&&!isStaff(interaction.member))return interaction.reply({content:"Only the ticket owner or staff can close this ticket.",ephemeral:true});
  await interaction.deferReply();await closeTicket(ch,interaction.user);
 }
}
async function prefix(message,args){
 const sub=(args.trim().split(/\s+/)[0]||"").toLowerCase();
 if(!isStaff(message.member)&&["setup","panel"].includes(sub))return message.reply({embeds:[error("You need **Manage Channels** permission to set up tickets.")]});
 if(sub==="setup"||sub==="panel")return message.reply(makePanel());
 if(sub==="claim"){
  if(!isStaff(message.member))return message.reply({embeds:[error("You need **Manage Channels** permission to claim tickets.")]});
  if(!message.channel.topic?.includes("ZOYA_TICKET_OWNER:"))return message.reply({embeds:[error("This is not a ZOYA ticket channel.")]});
  return message.reply({embeds:[new EmbedBuilder().setColor(color).setDescription("Ticket claimed by "+message.author.toString()+".")]});
 }
 if(sub==="close"){
  const ownerId=message.channel.topic?.match(/ZOYA_TICKET_OWNER:(\d+)/)?.[1];
  if(!ownerId)return message.reply({embeds:[error("This is not a ZOYA ticket channel.")]});
  if(message.author.id!==ownerId&&!isStaff(message.member))return message.reply({embeds:[error("Only the ticket owner or staff can close this ticket.")]});
  return closeTicket(message.channel,message.author);
 }
 return message.reply({embeds:[error("Usage: `!ticket setup`, `!ticket claim`, or `!ticket close`.")]});
}
module.exports={slash,run,prefix,handleButton};
