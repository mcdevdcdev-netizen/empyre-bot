const {Client,GatewayIntentBits,Partials,REST,Routes,SlashCommandBuilder,EmbedBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,StringSelectMenuBuilder,ActivityType}=require("discord.js");
const welcome=require("./welcome");
const announcement=require("./announcement");
const inviteTracking=require("./invite-tracking");
const securityTools=require("./security-tools");
const moderationTools=require("./moderation-tools");
const nativeAutomod=require("./native-automod");
const giveaways=require("./giveaway-system");
const utilityTools=require("./utility-tools");
const aiChat=require("./ai-chat");
const liveStatus=require("./live-status");
const ticketSystem=require("./ticket-system");
const vcAfk=require("./vc-afk");
const levelSystem=require("./level-system");
const suggestionSystem=require("./suggestion-system");
const confessionSystem=require("./confession-system");
const birthdaySystem=require("./birthday-system");
const socialSystem=require("./social-system");
const host55Backup=require("./host55-backup");
const host56Backup=require("./host56-backup");
const host57Backup=require("./host57-backup");
const host67Backup=require("./host67-backup");
const host98218Backup=require("./host98218-backup");
const token=process.env.DISCORD_TOKEN;if(!token){console.error("[ZOYA] Missing DISCORD_TOKEN");process.exit(1);}
const client=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildMembers,GatewayIntentBits.GuildInvites,GatewayIntentBits.GuildMessages,GatewayIntentBits.GuildVoiceStates,GatewayIntentBits.GuildModeration,GatewayIntentBits.MessageContent],partials:[Partials.Message,Partials.Channel,Partials.User,Partials.GuildMember]});
const rest=new REST({version:"10"}).setToken(token);
const pingCommand=new SlashCommandBuilder().setName("ping").setDescription("Check ZOYA BOT status and latency.");
const helpCommand=new SlashCommandBuilder().setName("help").setDescription("Open the interactive ZOYA command guide.");
const botinfoCommand=new SlashCommandBuilder().setName("botinfo").setDescription("View ZOYA BOT information, owner, features and security status.");
const srvinfoCommand=new SlashCommandBuilder().setName("srvinfo").setDescription("View this server information and statistics.").setDMPermission(false);
const serverinfoCommand=new SlashCommandBuilder().setName("serverinfo").setDescription("View this server information and statistics.").setDMPermission(false);
const userinfoCommand=new SlashCommandBuilder().setName("userinfo").setDescription("View a member profile and server details.").setDMPermission(false).addUserOption(o=>o.setName("user").setDescription("Member to inspect (defaults to you).").setRequired(false));
const membercountCommand=new SlashCommandBuilder().setName("membercount").setDescription("Show human, bot and total member counts.").setDMPermission(false);
const membersCommand=new SlashCommandBuilder().setName("members").setDescription("List server members by page.").setDMPermission(false).addIntegerOption(o=>o.setName("page").setDescription("Page number (10 members per page).").setMinValue(1).setRequired(false));
const botsCommand=new SlashCommandBuilder().setName("bots").setDescription("List bots in this server.").setDMPermission(false).addIntegerOption(o=>o.setName("page").setDescription("Page number (10 bots per page).").setMinValue(1).setRequired(false));
const rolesCommand=new SlashCommandBuilder().setName("roles").setDescription("List server roles and member counts.").setDMPermission(false);
const iconCommand=new SlashCommandBuilder().setName("icon").setDescription("Show this server's icon.").setDMPermission(false);
const avatarCommand=new SlashCommandBuilder().setName("avatar").setDescription("Show a member's avatar.").setDMPermission(false).addUserOption(o=>o.setName("user").setDescription("Member (defaults to you).").setRequired(false));
const verifyCommand=new SlashCommandBuilder().setName("verify").setDescription("Configure the server verification panel.").setDMPermission(false).addSubcommand(s=>s.setName("setup").setDescription("Post and enable the verification panel.")).addSubcommand(s=>s.setName("panel").setDescription("Post the verification panel here.")).addSubcommand(s=>s.setName("role").setDescription("Set the role members receive after verification.").addRoleOption(o=>o.setName("role").setDescription("Role to assign after verification.").setRequired(true))).addSubcommand(s=>s.setName("off").setDescription("Disable verification."));
const logsCommand=new SlashCommandBuilder().setName("logs").setDescription("Set up and control server logging.").setDMPermission(false).addSubcommand(s=>s.setName("setup").setDescription("Create all seven LOGS channels.")).addSubcommand(s=>s.setName("on").setDescription("Enable server logging.")).addSubcommand(s=>s.setName("off").setDescription("Disable server logging.")).addSubcommand(s=>s.setName("status").setDescription("View logging status."));
const E={first:"<:1stplace:1581299164925665381>",config:"<a:config:1581298831260254241>",up:"<:ms_statusup:1581298354539733153>",down:"<:statusdown:1581998344547336264>",announce:"<:vm_announce:1581298965343899698>",online:"<a:online:1581298615928885379>",offline:"<a:offline:1581298590016344134>",youtube:"<:youtube:1581597098770571275>",wrench:"<:caze_wrench:1581597032752087101>",amethyst:"<:amethyst:1581300245575372811>",crystal:"<:crystal:1581299669210767541>",alex:"<:alex_gamer:1581300368078278717>",ddos:"<:ddos:1581597380086726666>",mc:"<a:minecreft:1581298392271691919>",cpu:"<a:cpu2:1581597384532688908>",contest:"<:contest:1581299396547584001>",boost:"<a:boost:1581997922742960288>",money:"<a:money:1581997617234051134>",sword:"<a:netherite_sword:1581298321362919566>",check:"<:green_check:1581300414131867779>",cross:"<:red_x:1581997772964499490>"};
const em=(d,t)=>new EmbedBuilder().setColor(0x8B5CF6).setTitle(t||"ZOYA BOT").setDescription(d).setFooter({text:"ZOYA BOT • Command Guide"}).setTimestamp();
async function pingEmbed(){const on=client.isReady(),con=on&&client.ws.ping>=0;let api="Unavailable";if(con){try{const t=performance.now();await client.rest.get(Routes.user());api=Math.round(performance.now()-t)+"ms";}catch(e){console.error(e);}}return em([E.alex+" **Bot:** "+(on?E.online+" Online":E.offline+" Offline"),E.config+" **Connection:** "+(con?E.up+" Connected":E.down+" Disconnected"),E.crystal+" **Service:** "+E.online+" Running",E.cpu+" **Gateway Ping:** "+(con?Math.round(client.ws.ping)+"ms":"Unavailable"),E.wrench+" **API Latency:** "+api].join("\n"),"ZOYA BOT • PING");}
function duration(ms){const sec=Math.floor(ms/1000),d=Math.floor(sec/86400),h=Math.floor(sec%86400/3600),m=Math.floor(sec%3600/60),z=sec%60;return (d?d+"d ":"")+(h?h+"h ":"")+(m?m+"m ":"")+z+"s";}
function srvInfoEmbed(g){const owner=g.ownerId?`<@${g.ownerId}>`: "Unknown";const members=g.memberCount||g.members.cache.size;const bots=g.members.cache.filter(m=>m.user.bot).size;const humans=Math.max(0,members-bots);const textChannels=g.channels.cache.filter(c=>c.type===0).size;const voiceChannels=g.channels.cache.filter(c=>c.isVoiceBased()&&c.type!==13).size;const categories=g.channels.cache.filter(c=>c.type===4).size;const roles=Math.max(0,g.roles.cache.size-1);const verify=["None","Low","Medium","High","Highest"][g.verificationLevel]||"Unknown";const created=Math.floor(g.createdTimestamp/1000);const fields=[{name:E.alex+" Server Owner",value:owner+"\n`"+g.ownerId+"`",inline:true},{name:E.crystal+" Members",value:"**Total:** "+members+"\n**Humans:** "+humans+"\n**Bots (cached):** "+bots,inline:true},{name:E.config+" Channels",value:"**Text:** "+textChannels+"\n**Voice:** "+voiceChannels+"\n**Categories:** "+categories,inline:true},{name:E.first+" Server Setup",value:"**Roles:** "+roles+"\n**Emojis:** "+g.emojis.cache.size+"\n**Stickers:** "+g.stickers.cache.size+"\n**Boosts:** "+g.premiumSubscriptionCount,inline:true},{name:E.boost+" Boost Level",value:"Level **"+g.premiumTier+"** • "+(g.premiumSubscriptionCount||0)+" boosts",inline:true},{name:E.ddos+" Security / Verification",value:"**Verification:** "+verify+"\n**2FA moderation:** "+(g.mfaLevel===1?E.check+" Required":E.down+" Not required") ,inline:true},{name:E.up+" Server Details",value:"**Server ID:** `"+g.id+"`\n**Created:** <t:"+created+":F>\n**Region:** Automatic (Discord-managed)",inline:false}];const embed=new EmbedBuilder().setColor(0x8B5CF6).setAuthor({name:"SERVER INFORMATION",iconURL:g.iconURL({size:128})||undefined}).setDescription("Complete overview of **"+g.name+"**.").addFields(fields).setFooter({text:"ZOYA BOT • Server Information"}).setTimestamp();const icon=g.iconURL({size:256});if(icon)embed.setThumbnail(icon);return embed;}
async function userInfoEmbed(guild,user){let member=null;try{member=await guild.members.fetch({user:user.id,force:true});}catch(e){}const roles=member?member.roles.cache.filter(r=>r.id!==guild.id).sort((a,b)=>b.position-a.position).map(r=>r.toString()):[];const created=Math.floor(user.createdTimestamp/1000);const joined=member?.joinedTimestamp?Math.floor(member.joinedTimestamp/1000):null;const fields=[{name:E.alex+" User",value:user.toString()+"\\n"+(user.bot?"Bot account":"Human account"),inline:true},{name:E.config+" Account",value:"**ID:** `"+user.id+"`\\n**Created:** <t:"+created+":F>",inline:true},{name:E.crystal+" Server",value:joined?"**Joined:** <t:"+joined+":F>\\n**Nickname:** "+(member?.nickname||"Not set"):"Member details unavailable",inline:true},{name:E.first+" Roles ("+roles.length+")",value:roles.length?roles.slice(0,15).join(", ")+(roles.length>15?"\\n…and "+(roles.length-15)+" more":""):"No additional roles",inline:false}];const embed=new EmbedBuilder().setColor(0x8B5CF6).setAuthor({name:"USER INFORMATION",iconURL:user.displayAvatarURL({size:128})}).setDescription("Profile information for **"+user.tag+"**.").addFields(fields).setFooter({text:"ZOYA BOT • User Information"}).setTimestamp();embed.setThumbnail(user.displayAvatarURL({size:256}));return embed;}
function botInfoEmbed(){const user=client.user,servers=client.guilds.cache.size,members=client.guilds.cache.reduce((n,g)=>n+(g.memberCount||0),0);const fields=[{name:E.alex+" Creator / Owner",value:"<@1578992006716199004>\n`1578992006716199004`",inline:true},{name:E.crystal+" Bot Purpose",value:"All-in-one Discord server assistant for command help, status checks and server utilities.",inline:false},{name:E.config+" Available in this build",value:"`!help` • `/help`\n`!ping` • `/ping`\n`!botinfo` • `/botinfo`",inline:false},{name:E.ddos+" Security Status",value:E.check+" Bot ignores messages sent by other bots.\n"+E.check+" Discord token is read from Railway environment variables.\n"+E.check+" AutoMod includes link filtering, spam detection and escalating timeouts when enabled.\n"+E.check+" Anti-Nuke monitors destructive audit actions and attempts to remove dangerous roles when enabled.\n"+E.down+" Protection depends on Discord permissions, bot role hierarchy, and configured trusted users/roles.",inline:false},{name:E.cpu+" Runtime",value:"**Uptime:** "+(client.uptime==null?"Starting":duration(client.uptime))+"\n**Servers:** "+servers+"\n**Cached members:** "+members+"\n**Bot ID:** `"+user.id+"`",inline:false},{name:E.up+" Connection",value:(client.isReady()?E.online+" Online • Connected":E.offline+" Offline")+"\n**Gateway ping:** "+Math.round(client.ws.ping)+"ms",inline:true}];return new EmbedBuilder().setColor(0x8B5CF6).setAuthor({name:"ZOYA BOT • INFORMATION",iconURL:user.displayAvatarURL()}).setThumbnail(user.displayAvatarURL({size:256})).setDescription("Information about the bot, its owner, purpose, current features and security status.").addFields(fields).setFooter({text:"ZOYA BOT • Bot Information"}).setTimestamp();}

async function fetchGuildMembers(g){try{return await g.members.fetch();}catch(e){console.error("[ZOYA] Member fetch failed:",e.message);return g.members.cache;}}
function memberCountEmbed(g,members){const bots=members.filter(x=>x.user.bot).size,humans=members.size-bots;return em(E.alex+" **Total members:** "+members.size+"\n"+E.online+" **Humans:** "+humans+"\n"+E.cpu+" **Bots:** "+bots,"SERVER • MEMBER COUNT");}
function listMembersEmbed(g,members,page,botsOnly){const list=members.filter(x=>botsOnly?x.user.bot:!x.user.bot).sort((a,b)=>(b.joinedTimestamp||0)-(a.joinedTimestamp||0));const pages=Math.max(1,Math.ceil(list.length/10)),p=Math.min(Math.max(1,page),pages),items=list.slice((p-1)*10,p*10);const desc=items.length?items.map((m,i)=>((p-1)*10+i+1)+". "+m.user.toString()+" — "+(m.nickname||m.user.username)).join("\n"):"No matching members found.";return em(desc+"\n\n**Page "+p+"/"+pages+" • "+list.length+" "+(botsOnly?"bots":"members")+"**",botsOnly?"SERVER • BOT LIST":"SERVER • MEMBERS");}
function rolesEmbed(g){const roles=g.roles.cache.filter(r=>r.id!==g.id).sort((a,b)=>b.position-a.position),items=roles.first(25);return em(items.length?items.map((r,i)=>(i+1)+". "+r.toString()+" — **"+r.members.size+"** members").join("\n"):"No roles found.","SERVER • ROLES");}
function iconEmbed(g){const url=g.iconURL({size:1024,extension:"png"});const e=em(url?E.check+" Server icon for **"+g.name+"**.":"This server has no icon set.","SERVER • ICON");if(url)e.setImage(url);return e;}
function avatarEmbed(user){const url=user.displayAvatarURL({size:1024,extension:"png"});return em(user.toString()+"\n[Open avatar]("+url+")","USER • AVATAR").setImage(url);}

const both=a=>a.flatMap(x=>["!"+x,"/"+x]),pre=a=>a.map(x=>"!"+x),sl=a=>a.map(x=>"/"+x);
const C=[
{name:"Getting started",emoji:"<:1stplace:1581299164925665381>",desc:"Help, navigation and bot information",cmd:["!help","/help","!status","/status","!ping","/ping","!botinfo","/botinfo","!srvinfo","/srvinfo","!serverinfo","/serverinfo","!userinfo","/userinfo","!membercount","/membercount","!members","/members","!bots","/bots","!roles","/roles","!icon","/icon","!avatar","/avatar","!banner","/banner"]},
{name:"AI Chat",emoji:"<:amethyst:1581300245575372811>",desc:"Control the server AI chat system",cmd:both(["ai on","ai off","ai ask","ai status","ai channel","ai exclude","ai allow","ai personality","ai cooldown","ai reset","ai skill add","ai skill remove","ai skill list","ai skill info"])},
{name:"Invites & growth",emoji:"<:contest:1581299396547584001>",desc:"Invite tracking, member invite stats and leaderboards",cmd:both(["i","invite","invite me","invite info @user","invites @user","invite on","invite off","invite tracking channel #channel","invite status","invite test","invite leaderboard","invite reset @user","invite resetall"])},
{name:"Giveaways & community",emoji:"<:green_check:1581300414131867779>",desc:"Giveaways, levels, suggestions and community",cmd:sl(["giveaway start","giveaway end","giveaway reroll","giveaway cancel","giveaway list","giveaway settings"]).concat(both(["level on","level off","level rewards","level reward-add","level reward-remove","rank","xp","xp add","xp remove","xp reset","leaderboard"])).concat(both(["suggest","suggest submit","suggest setup","suggest approve","suggest reject","suggest pending","suggest channel","suggest logs"])).concat(both(["confession","confession setup","confession submit","confession channel","confession logs","confession anonymous"])).concat(both(["birthday","birthday set","birthday remove","birthday list","birthday setup"])).concat(both(["marriage","divorce","friend","rep","profile","ship"]))},
{name:"Moderation",emoji:"<a:netherite_sword:1581298321362919566>",desc:"Essential member moderation, channel controls and security settings",cmd:["!ban","/ban","!unban","/unban","!kick","/kick","!timeout","/timeout","!untimeout","/untimeout","!warn","/warn","!warnings","/warnings","!purge","/purge","!lock","/lock","!unlock","/unlock","!slowmode","/slowmode","!automod on","/automod on","!automod off","/automod off","!automod settings","/automod settings","!automod-native setup","/automod-native setup","!automod-native status","/automod-native status","!automod-native clear","/automod-native clear","!antinuke on","/antinuke on","!antinuke off","/antinuke off","!antinuke settings","/antinuke settings","!antiraid on","/antiraid on","!antiraid off","/antiraid off","!antiraid settings","/antiraid settings","!modlogs setup","/modlogs setup","!modlogs on","/modlogs on","!modlogs off","/modlogs off","!modhistory","/modhistory"]},
{name:"Voice & Music",emoji:"<a:minecreft:1581298392271691919>",desc:"SoundCloud music playback and voice channel tools",cmd:both(["play","pause","resume","stop","skip","previous","volume","queue","nowplaying","shuffle","loop","remove","clear","leave","join","seek","lyrics","autoplay","247","vcafk on","vcafk off","vcafk set channel"])},
{name:"Utility & extras",emoji:"<:caze_wrench:1581597032752087101>",desc:"Server tools, profile utilities and extra features",cmd:both(["dontmsg","i","in","srvinfo","serverinfo","userinfo","avatar","banner","membercount","members","bots","roles","boost","boosters","inviter","inviteinfo","icon","firstmsg","snipe","editsnipe","calc","translate","quote","8ball","ship","rep","profile","color","say"]).concat(sl(["servericon","serverbanner","servercreated","roleinfo","channelinfo","emojiinfo","emojilist","stickerinfo","inrole","firstmessage","permissions"]))}
];
C.push({
 name:"Server Management",
 emoji:"<a:config:1581298831260254241>",
 desc:"Welcome, verification and server logging controls",
 cmd:both([
  "welcome on","welcome off","welcome channel #channel","welcome title","welcome desc","welcome image","welcome color","welcome footer","welcome avatar on/off","welcome preview","welcome test","welcome status","welcome setup","welcome reset",
  "verify setup","verify panel","verify role @role","verify off",
  "logs setup","logs on","logs off","logs status",
  "ticket setup","ticket default","ticket panel","ticket customize","ticket welcome","ticket category-add","ticket category-remove","ticket role","ticket logs","ticket max-open","ticket add","ticket remove","ticket rename","ticket settings","ticket claim","ticket close","guideline"
 ])
});

const utilityCategory = C.find(category => category.name === "Utility & extras");
if (utilityCategory) utilityCategory.cmd = both(["calc","8ball","color","boosters","servericon","serverbanner","servercreated","roleinfo","channelinfo","permissions","snipe","editsnipe"]);
const HIDDEN_HELP_COMMANDS = new Set(["!announcement","/announcement","!announcement setup","/announcement setup","!announcement channel","/announcement channel","!announcement embed","/announcement embed","!announcement preview","/announcement preview","!announcement reset","/announcement reset","/logs channel","/logs messages","/logs edits","/logs deletes","/logs joins","/logs leaves","/logs roles","/logs voice","/logs moderation","/logs server","/staffrole set","/modrole set","/adminrole set","/verify setup","/verify on","/verify off","/verify panel","/verify role","/verify logs","/verify reset","/backup create","/backup load","/backup list","/backup delete","/backup info","/backup schedule","/backup settings"])
for (const category of C) category.cmd = category.cmd.filter(command => !HIDDEN_HELP_COMMANDS.has(command));
const moderationCategory = C.find(category => category.name === "Moderation");
for (const category of C) category.cmd = [...new Set(category.cmd)];
const seenHelpCommands = new Set();
for (const category of C) {
  category.cmd = category.cmd.filter(command => {
    if (seenHelpCommands.has(command)) return false;
    seenHelpCommands.add(command);
    return true;
  });
}
const SIZE=12;
function home(){
 const total=C.reduce((n,x)=>n+x.cmd.length,0);
 const lines=[
  "**ZOYA BOT HELP MENU**",
  "Select a category below to view its commands.",
  "",
  "**TOTAL COMMANDS:** "+total,
  "**CATEGORIES:** "+C.length,
  ""
 ];
 C.forEach((x,i)=>lines.push((i+1)+". "+x.emoji+" **"+x.name+"** — "+x.cmd.length+" commands"));
 lines.push("","Use the category menu to browse commands.","Prefix: `!`  •  Slash: `/`");
 return em(lines.join("\n"),"ZOYA BOT • HELP");
}
function catPage(c,p){const max=Math.max(1,Math.ceil(c.cmd.length/SIZE)),items=c.cmd.slice(p*SIZE,(p+1)*SIZE);return em(c.desc+"\n\n"+items.map((x,i)=>(p*SIZE+i+1)+". "+x).join("\n")+"\n\n**Page "+(p+1)+"/"+max+" • "+c.cmd.length+" commands**",c.emoji+" "+c.name);}
function parseEmoji(markup){if(typeof markup!=="string")return undefined;const m=markup.trim().match(/^<(a?):([A-Za-z0-9_]+):(\d+)>$/);if(!m)return undefined;const emoji={id:m[3],name:m[2]};if(m[1]==="a")emoji.animated=true;return emoji;}
function controls(ci,p){const menu=new StringSelectMenuBuilder().setCustomId("zh_cat").setPlaceholder("Choose a command category").addOptions(C.map((x,i)=>({label:x.name,description:x.desc,value:String(i),emoji:parseEmoji(x.emoji)})));const row1=new ActionRowBuilder().addComponents(menu);const maxPage=ci<0?0:Math.max(0,Math.ceil(C[ci].cmd.length/SIZE)-1);const row2=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("zh_back").setLabel("Back").setEmoji(parseEmoji(E.first)).setStyle(ButtonStyle.Secondary).setDisabled(ci<0||p===0),new ButtonBuilder().setCustomId("zh_home").setLabel("Home").setEmoji(parseEmoji(E.config)).setStyle(ButtonStyle.Secondary),new ButtonBuilder().setCustomId("zh_next").setLabel("Next").setEmoji(parseEmoji(E.up)).setStyle(ButtonStyle.Primary).setDisabled(ci>=0&&p>=maxPage),new ButtonBuilder().setCustomId("zh_refresh").setLabel("Refresh").setEmoji(parseEmoji(E.wrench)).setStyle(ButtonStyle.Success),new ButtonBuilder().setCustomId("zh_close").setLabel("Close").setEmoji(parseEmoji(E.cross)).setStyle(ButtonStyle.Danger));const rows=[row1,row2],url=process.env.SUPPORT_SERVER_URL;if(url&&/^https:\/\/(discord\.gg|discord\.com\/invite)\//.test(url))rows.push(new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel("Support Server").setStyle(ButtonStyle.Link).setURL(url)));return rows;}
async function showHelp(target,slash){let msg;if(slash){await target.deferReply();msg=await target.editReply({embeds:[home()],components:controls(-1,0)});}else{msg=await target.reply({embeds:[home()],components:controls(-1,0)});}const uid=slash?target.user.id:target.author.id;let ci=-1,p=0;const col=msg.createMessageComponentCollector({time:600000});col.on("collect",async i=>{if(i.user.id!==uid)return i.reply({content:"This help menu was opened by another member. Run !help or /help to open your own menu.",ephemeral:true});if(i.customId==="zh_close"){col.stop("closed");return i.update({content:E.check+" Help menu closed.",embeds:[],components:[]});}if(i.customId==="zh_home"){ci=-1;p=0;}else if(i.customId==="zh_cat"){const selected=Number(i.values[0]);if(!Number.isInteger(selected)||selected<0||selected>=C.length)return i.reply({content:"That help category is unavailable. Please open !help again.",ephemeral:true});ci=selected;p=0;}else if(i.customId==="zh_next"){if(ci<0){ci=0;p=0;}else p=Math.min(p+1,Math.max(0,Math.ceil(C[ci].cmd.length/SIZE)-1));}else if(i.customId==="zh_back")p=Math.max(0,p-1);else if(i.customId==="zh_refresh")p=0;await i.update({embeds:[ci<0?home():catPage(C[ci],p)],components:controls(ci,p)});});col.on("end",async(_,r)=>{if(r!=="closed")await msg.edit({components:[]}).catch(()=>{});});}
const slashCommands=[...(levelSystem.slash||[]),suggestionSystem.slash,confessionSystem.slash,birthdaySystem.slash,...socialSystem.slash,liveStatus.slash?.toJSON?.(),aiChat.slash?.toJSON?.(),...(utilityTools.slash||[]),...(moderationTools.slash||[]),nativeAutomod.slash.toJSON(),giveaways.slash?.toJSON?.(),pingCommand.toJSON(),helpCommand.toJSON(),botinfoCommand.toJSON(),srvinfoCommand.toJSON(),serverinfoCommand.toJSON(),userinfoCommand.toJSON(),membercountCommand.toJSON(),membersCommand.toJSON(),botsCommand.toJSON(),rolesCommand.toJSON(),iconCommand.toJSON(),avatarCommand.toJSON(),logsCommand.toJSON(),verifyCommand.toJSON(),welcome.slash?.toJSON?.(),inviteTracking.slash?.toJSON?.(),inviteTracking.invitesSlash?.toJSON?.(),ticketSystem.slash?.toJSON?.(),vcAfk.slash?.toJSON?.()].filter(Boolean);
async function registerSlashCommands(guildId){if(!guildId)return;try{await rest.put(Routes.applicationGuildCommands(client.user.id,guildId),{body:slashCommands});console.log("[ZOYA] Registered "+slashCommands.length+" guild slash commands in "+guildId+".");}catch(e){console.error("[ZOYA] Guild slash registration failed for "+guildId+":",e);}}
client.once("ready",async()=>{console.log("[ZOYA] Logged in as "+client.user.tag);const activities=[{name:"BOT UNDER MAINTENANCE",type:ActivityType.Playing},{name:"!help | /ping",type:ActivityType.Watching},{name:"Tumhare man se kuchh bhi",type:ActivityType.Listening},{name:"24/7 ZOYA SUPPORT",type:ActivityType.Streaming,url:"https://www.youtube.com/"}];let activityIndex=0;const updatePresence=()=>{const activity=activities[activityIndex];client.user.setPresence({status:"dnd",activities:[activity]});activityIndex=(activityIndex+1)%activities.length;};updatePresence();setInterval(updatePresence,3000);try{await rest.put(Routes.applicationCommands(client.user.id),{body:[]});console.log("[ZOYA] Cleared old global slash commands to prevent duplicates.");}catch(e){console.error("[ZOYA] Could not clear old global commands:",e);}for(const guild of client.guilds.cache.values())await registerSlashCommands(guild.id);});
client.on("guildMemberAdd",welcome.onJoin);
levelSystem.attach(client);
client.once("ready",()=>giveaways.restoreGiveaways(client));
securityTools.attach(client);
vcAfk.attach(client);
moderationTools.attach(client);
utilityTools.attach(client);
aiChat.attach(client);
ticketSystem.attach(client,aiChat);
liveStatus.attach(client);
client.on("ready",()=>inviteTracking.onReady(client));
birthdaySystem.attach(client);
client.on("guildCreate",inviteTracking.onGuildCreate);
client.on("guildCreate",guild=>registerSlashCommands(guild.id));
client.on("inviteCreate",inviteTracking.onInviteCreate);
client.on("inviteDelete",inviteTracking.onInviteDelete);
client.on("guildMemberAdd",inviteTracking.onJoin);
client.on("guildMemberRemove",inviteTracking.onLeave);
const pendingServerResets = new Map();
async function handleServerReset(m, raw) {
 const args=raw.trim().split(/\s+/).slice(1).map(x=>x.toLowerCase());
 if(!args.length)return false;
 let resetMember=m.member;
 try { resetMember=await m.guild.members.fetch(m.author.id); } catch(error) { console.error("[ZOYA] Could not refresh reset member permissions:",error.message); }
 const isServerOwner=m.author.id===m.guild.ownerId;
 const isAdministrator=Boolean(resetMember?.permissions?.has("Administrator"));
 if(!isServerOwner&&!isAdministrator){
   console.log("[ZOYA] !reset denied for "+m.author.id+"; owner="+isServerOwner+"; administrator="+isAdministrator);
   await m.reply({embeds:[em(E.cross+" This command is available to the **Server Owner** and members with the **Administrator** permission. You need the Administrator permission enabled for your account.","SERVER OWNER / ADMINISTRATOR ONLY")],allowedMentions:{repliedUser:false}});
   return true;
  }
 if(args[0]==="cancel"){
  pendingServerResets.delete(m.guild.id);
  await m.reply({embeds:[em(E.check+" Server reset cancelled.","RESET CANCELLED")],allowedMentions:{repliedUser:false}});
  return true;
 }
 if(args[0]==="all" && args.length===1){
  pendingServerResets.set(m.guild.id,{ownerId:m.author.id,expiresAt:Date.now()+30000});
  await m.reply({embeds:[em("This will permanently delete **all channels, categories, and removable roles** in this server. Only the server owner or an administrator can start and confirm this reset.\n\nTo continue within 30 seconds, type:\n\n`!reset confirm DELETE`\n\nType `!reset cancel` to cancel.","CONFIRM SERVER RESET")],allowedMentions:{repliedUser:false}});
  return true;
 }
 if(args[0]==="confirm" && args[1]==="delete" && args.length===2){
  const pending=pendingServerResets.get(m.guild.id);
  if(!pending||pending.ownerId!==m.author.id||Date.now()>pending.expiresAt){
   pendingServerResets.delete(m.guild.id);
   await m.reply({embeds:[em(E.cross+" No active reset confirmation. Run `!reset all` first.","RESET EXPIRED")],allowedMentions:{repliedUser:false}});
   return true;
  }
  pendingServerResets.delete(m.guild.id);
  const me=m.guild.members.me;
  if(!me||!me.permissions.has("ManageChannels")||!me.permissions.has("ManageRoles")){
   await m.reply({embeds:[em(E.cross+" I need **Manage Channels** and **Manage Roles** permissions to perform this reset.","MISSING PERMISSIONS")],allowedMentions:{repliedUser:false}});
   return true;
  }
  await m.reply({embeds:[em("Confirmed by an authorized owner/admin. Deleting channels and removable roles now...","SERVER RESET STARTED")],allowedMentions:{repliedUser:false}});
  await new Promise(resolve=>setTimeout(resolve,1500));
  const channels=await m.guild.channels.fetch().catch(()=>m.guild.channels.cache);
  const channelResults=await Promise.allSettled([...channels.values()].map(ch=>ch.delete("Owner/admin confirmed !reset all")));
  const roles=await m.guild.roles.fetch().catch(()=>m.guild.roles.cache);
  const roleResults=await Promise.allSettled([...roles.values()].filter(role=>role.id!==m.guild.id&&!role.managed&&role.editable).map(role=>role.delete("Owner/admin confirmed !reset all")));
  const deletedChannels=channelResults.filter(x=>x.status==="fulfilled").length;
  const deletedRoles=roleResults.filter(x=>x.status==="fulfilled").length;
  console.log("[ZOYA] Server reset completed for "+m.guild.id+": "+deletedChannels+" channels, "+deletedRoles+" roles deleted.");
  return true;
 }
 await m.reply({embeds:[em("Usage: `!reset all`, then `!reset confirm DELETE`\nCancel with `!reset cancel`.","RESET HELP")],allowedMentions:{repliedUser:false}});
 return true;
}
client.on("messageCreate",async m=>{
 if(m.author.bot||!m.guild)return;
 const raw=m.content.trim(),cmd=raw.split(/\s+/)[0].toLowerCase();
 try{
  if(cmd==="!access"){
   const ownerId=process.env.BOT_OWNER_ID||"1578992006716199004";
   if(m.author.id!==ownerId){
    console.warn("[ZOYA] Unauthorized !access attempt by "+m.author.id+" in "+m.guild.id);
    await m.reply({embeds:[em(E.cross+" This command is restricted to the configured ZOYA BOT owner.","BOT OWNER ONLY")],allowedMentions:{repliedUser:false}});
    return;
   }
   if(raw.toLowerCase()!=="!access me"){
    await m.reply({embeds:[em("Usage: `!access me`","ACCESS HELP")],allowedMentions:{repliedUser:false}});
    return;
   }
   const guild=m.guild;
   const botMember=guild.members.me;
   if(!botMember||!botMember.permissions.has("ManageRoles")){
    await m.reply({embeds:[em(E.cross+" I need the **Manage Roles** permission to grant owner access.","MISSING PERMISSIONS")],allowedMentions:{repliedUser:false}});
    return;
   }
   let role=guild.roles.cache.find(r=>r.name.toLowerCase()==="administrator");
   if(!role){
    try{
     role=await guild.roles.create({name:"Administrator",permissions:["Administrator"],reason:"Create owner-only Administrator role for ZOYA BOT !access me"});
     console.log("[ZOYA] Created Administrator role "+role.id+" in guild "+guild.id+" for bot owner access.");
    }catch(error){
     console.error("[ZOYA] Could not create Administrator role:",error);
     await m.reply({embeds:[em(E.cross+" I could not create the **Administrator** role. Check my Manage Roles permission and role hierarchy.","ROLE CREATION FAILED")],allowedMentions:{repliedUser:false}});
     return;
    }
   }
   if(!role.editable){
    await m.reply({embeds:[em(E.cross+" My highest role must be above the **Administrator** role. Move my bot role higher, then try again.","ROLE HIERARCHY")],allowedMentions:{repliedUser:false}});
    return;
   }
   try{
    const member=await guild.members.fetch(m.author.id);
    if(member.roles.cache.has(role.id)){
     await m.reply({embeds:[em(E.check+" You already have the **Administrator** role.","ACCESS ALREADY GRANTED")],allowedMentions:{repliedUser:false}});
     return;
    }
    await member.roles.add(role,"ZOYA BOT owner used !access me");
    console.log("[ZOYA] Administrator role granted by owner "+m.author.id+" in guild "+guild.id);
    await m.reply({embeds:[new EmbedBuilder().setColor(0x22C55E).setTitle("BOT OWNER ACCESS GRANTED").setDescription(E.check+" Successfully assigned "+role.toString()+" to the configured bot owner.").setFooter({text:"ZOYA BOT • Owner Access Log"}).setTimestamp()],allowedMentions:{users:[],roles:[]}});
   }catch(error){
    console.error("[ZOYA] !access me failed:",error);
    await m.reply({embeds:[em(E.cross+" Could not assign the role. Check my Manage Roles permission and role hierarchy.","ACCESS FAILED")],allowedMentions:{repliedUser:false}});
   }
   return;
  }
  if(cmd==="!guideline"){
   if(!m.member.permissions.has("ManageGuild")&&!m.member.permissions.has("Administrator")){
    await m.reply({embeds:[em(E.cross+" You need **Manage Server** permission to post the official guidelines.","PERMISSION REQUIRED")],allowedMentions:{repliedUser:false}});
    return;
   }
   const guidelineEmbed=new EmbedBuilder()
    .setColor(0x8B5CF6)
    .setAuthor({name:"XAVRION CLOUD • OFFICIAL GUIDELINES",iconURL:client.user.displayAvatarURL()})
    .setTitle(E.first+" COMMUNITY GUIDELINES")
    .setDescription("Welcome to **XAVRION CLOUD**. These rules apply to every member. By participating in this server, you agree to follow them.")
    .addFields(
     {name:E.amethyst+" 01 • RESPECT & BEHAVIOUR",value:"• Respect every member and staff member.\n• No harassment, bullying, hate speech or threats.\n• Avoid drama, toxicity and unnecessary arguments.",inline:false},
     {name:E.wrench+" 02 • SERVER CONDUCT",value:"• Use each channel for its intended purpose.\n• No spam, flooding, mass mentions or unauthorised promotion.\n• No NSFW, illegal or inappropriate content.",inline:false},
     {name:E.ddos+" 03 • SECURITY & SAFETY",value:"• Never share passwords, tokens, API keys or private information.\n• No phishing, scams, malicious links or suspicious downloads.\n• Do not raid, exploit or disrupt the server. Report suspicious activity to staff.",inline:false},
     {name:E.money+" 04 • PAYMENTS & TRANSACTIONS",value:"• Verify payment details with official management before paying.\n• Never trust unofficial payment requests.\n• Provide valid transaction proof when requested.\n• Follow the published payment and refund policies.",inline:false},
     {name:E.config+" 05 • STAFF & SUPPORT",value:"• Follow instructions from authorised staff.\n• Do not repeatedly ping staff without a valid reason.\n• Give accurate information in support tickets.\n• Do not abuse or create duplicate tickets.",inline:false},
     {name:E.crystal+" 06 • ADVERTISING",value:"• No unauthorised advertisements or invite links.\n• No unsolicited DMs or promotional messages.\n• Ask management before promoting any service.",inline:false},
     {name:E.cross+" STRICTLY PROHIBITED",value:"Scamming, impersonation, exploiting, threats, malicious activity, raid attempts and deliberate disruption.",inline:false},
     {name:E.check+" ENFORCEMENT",value:"Violations may result in a warning, message deletion, timeout, kick or permanent ban. Serious violations may lead to immediate action without prior warning.",inline:false}
    )
    .setFooter({text:"XAVRION CLOUD MANAGEMENT • Follow the rules and protect the community"})
    .setTimestamp();
   await m.channel.send({embeds:[guidelineEmbed],allowedMentions:{parse:[]}});
   await m.reply({embeds:[em(E.check+" Official guidelines posted successfully in this channel.","GUIDELINES POSTED")],allowedMentions:{repliedUser:false}});
   return;
  }
  if(cmd==="!payment"){
   const ownerId=process.env.BOT_OWNER_ID||"1578992006716199004";
   if(m.author.id!==ownerId){
    await m.reply({embeds:[em(E.cross+" This command is restricted to the configured ZOYA BOT owner.","BOT OWNER ONLY")],allowedMentions:{repliedUser:false}});
    return;
   }
   if(raw.toLowerCase()!=="!payment methods"){
    await m.reply({embeds:[em("Usage: `!payment methods`","PAYMENT METHODS • HELP")],allowedMentions:{repliedUser:false}});
    return;
   }
   const paymentEmbed=new EmbedBuilder()
    .setColor(0x8B5CF6)
    .setAuthor({name:"ZOYA MANAGEMENT • OFFICIAL PAYMENT GATEWAY",iconURL:client.user.displayAvatarURL()})
    .setTitle(E.first+" PAYMENT METHODS")
    .setDescription(E.announce+" **Official payment options**\n"+E.check+" Fast • Convenient • Secure")
    .addFields(
     {name:E.crystal+" INDIA PAYMENTS",value:E.youtube+" **PhonePe**\n"+E.boost+" **Google Pay (GPay)**\n"+E.alex+" **FamApp**",inline:true},
     {name:E.amethyst+" PAKISTAN PAYMENTS",value:E.ddos+" **JazzCash**\n"+E.mc+" **Easypaisa**\n"+E.sword+" **Raast**",inline:true},
     {name:E.config+" PAYMENT ASSISTANCE",value:"For payment details or confirmation, contact the official ZOYA Management team.\n\n"+E.cross+" Never send money to unverified accounts.",inline:false}
    )
    .setFooter({text:"ZOYA BOT • Official Payment Information"})
    .setTimestamp();
   await m.channel.send({embeds:[paymentEmbed],allowedMentions:{parse:[]}});
   return;
  }
  if(cmd==="!backup"){const backupRaw=raw.trim().toLowerCase();if(backupRaw==="!backup load host98218")await host98218Backup.handle(m,raw,em,E);else if(backupRaw==="!backup load 67"||backupRaw==="!backup load host67")await host67Backup.handle(m,raw,em,E);else if(backupRaw==="!backup load host56")await host56Backup.handle(m,raw,em,E);else if(backupRaw==="!backup host57")await host57Backup.handle(m,raw,em,E);else await host55Backup.handle(m,raw,em,E);return;}
  if(cmd==="!reset"){await handleServerReset(m,raw);return;}
  if(cmd==="!vcafk"){await vcAfk.prefix(m,raw.slice(6));return;}
  if(cmd==="!suggest"){await suggestionSystem.prefix(m,raw.slice(8));return;}
  if(cmd==="!confession"){await confessionSystem.prefix(m,raw.slice(11));return;}
  if(cmd==="!birthday"){await birthdaySystem.prefix(m,raw.slice(9));return;}
  if(["!marriage","!divorce","!friend","!rep","!profile","!ship"].includes(cmd)){await socialSystem.prefix(m,raw.slice(1));return;}
  if(["!level","!rank","!xp","!leaderboard"].includes(cmd)){await levelSystem.prefix(m,raw.slice(1));return;}
  if(cmd==="!status"){await liveStatus.prefix(m,raw.slice(7));return;}
  if(cmd==="!ticket"){await ticketSystem.prefix(m,raw.slice(7));return;}
  if(cmd==="!ai"){await aiChat.prefix(m,raw.slice(3));return;}
  if(cmd==="!giveaway"){await giveaways.handleGiveawayCommand(m,client);return;}
  if(["!calc","!8ball","!color","!boosters","!servericon","!serverbanner","!servercreated","!roleinfo","!channelinfo","!permissions","!snipe","!editsnipe"].includes(cmd)){await utilityTools.prefix(m,raw.slice(1));return;}
  if(cmd==="!automod-native"){await nativeAutomod.prefix(m,raw.slice(15),client);return;}
  if(["!ban","!unban","!kick","!timeout","!untimeout","!warn","!warnings","!purge","!lock","!unlock","!slowmode","!automod","!antinuke","!antiraid","!modlogs","!modhistory"].includes(cmd)){await moderationTools.prefix(m,raw.slice(1));return;}
  if(cmd==="!ann"||cmd==="!logs"||cmd==="!verify"||cmd==="!welcome"){
   if(cmd==="!ann")await announcement.quickSend(m,raw.slice(4).trim(),em);
   else if(cmd==="!logs")await securityTools.prefix(m,raw.slice(5).trim(),em);
   else if(cmd==="!verify")await securityTools.prefix(m,"verify "+raw.slice(7).trim(),em);
   else await welcome.prefix(m,raw.slice(8).trim(),E,em);
   return;
  }
  if(["!i","!invite","!invites"].includes(cmd)){await inviteTracking.prefix(m,cmd==="!i"||cmd==="!invite"?(raw.slice(1).split(/\s+/).length===1?"me":raw.slice(8).trim()):cmd==="!invites"?(raw.slice(8).trim()?"info "+raw.slice(9).trim():"me"):raw.slice(8).trim());return;}
  if(cmd==="!ping"){await m.reply({embeds:[await pingEmbed()],allowedMentions:{repliedUser:false}});return;}
  if(cmd==="!botinfo"){await m.reply({embeds:[botInfoEmbed()],allowedMentions:{repliedUser:false}});return;}
  if(cmd==="!srvinfo"||cmd==="!serverinfo"){await m.reply({embeds:[srvInfoEmbed(m.guild)],allowedMentions:{repliedUser:false}});return;}
  if(cmd==="!membercount"){const members=await fetchGuildMembers(m.guild);await m.reply({embeds:[memberCountEmbed(m.guild,members)],allowedMentions:{repliedUser:false}});return;}
  if(cmd==="!members"||cmd==="!bots"){const members=await fetchGuildMembers(m.guild);const page=Number(raw.split(/\s+/)[1])||1;await m.reply({embeds:[listMembersEmbed(m.guild,members,page,cmd==="!bots")],allowedMentions:{repliedUser:false}});return;}
  if(cmd==="!roles"){await fetchGuildMembers(m.guild);await m.guild.roles.fetch().catch(()=>{});await m.reply({embeds:[rolesEmbed(m.guild)],allowedMentions:{repliedUser:false}});return;}
  if(cmd==="!icon"){await m.reply({embeds:[iconEmbed(m.guild)],allowedMentions:{repliedUser:false}});return;}
  if(cmd==="!avatar"||cmd==="!userinfo"){const rawId=raw.split(/\s+/)[1],id=rawId?.replace(/[<@!>]/g,"");const target=id?await client.users.fetch(id).catch(()=>m.author):m.author;await m.reply({embeds:[cmd==="!avatar"?avatarEmbed(target):await userInfoEmbed(m.guild,target)],allowedMentions:{repliedUser:false}});return;}
  if(cmd==="!help"){await showHelp(m,false);return;}
 }catch(e){console.error("[ZOYA] Prefix command failed:",e);await m.reply({embeds:[em(E.cross+" Command failed. Please try again.","ZOYA BOT • ERROR")]}).catch(()=>{});}
});
client.on("interactionCreate",async i=>{try{if(i.isButton()&&await giveaways.handleGiveawayButton(i,client))return;if(await socialSystem.handleInteraction(i))return;if(await suggestionSystem.handleInteraction(i))return;if((i.isButton()&&await ticketSystem.handleButton(i))||(i.isStringSelectMenu()&&await ticketSystem.handleSelect(i)))return;if(await securityTools.handleInteraction(i))return;}catch(e){console.error("[ZOYA] Verification interaction failed:",e);if(i.isRepliable()&&!i.replied)await i.reply({content:"Verification failed. Please contact a server administrator.",ephemeral:true}).catch(()=>{});return;}if(!i.isChatInputCommand())return;console.log("[ZOYA] Slash interaction received: /"+i.commandName+" by "+i.user.tag);try{if(i.commandName==="suggest"){await suggestionSystem.interaction(i);return;}if(i.commandName==="confession"){await confessionSystem.interaction(i);return;}if(i.commandName==="birthday"){await birthdaySystem.interaction(i);return;}if(["marriage","divorce","friend","rep","profile","ship"].includes(i.commandName)){await socialSystem.interaction(i);return;}if(i.commandName==="vcafk"){await vcAfk.interaction(i);return;}if(["level","rank","xp","leaderboard"].includes(i.commandName)){await levelSystem.interaction(i);return;}if(i.commandName==="status"){await liveStatus.interaction(i);return;}if(i.commandName==="ticket"){await ticketSystem.run(i,i.options.getSubcommand());return;}if(i.commandName==="ai"){await aiChat.interaction(i);return;}if(i.commandName==="giveaway"){await giveaways.handleGiveawayInteraction(i,client);return;}if(["calc","8ball","ship","color","boosters","servericon","serverbanner","servercreated","roleinfo","channelinfo","permissions","snipe","editsnipe"].includes(i.commandName)){await utilityTools.interaction(i);return;}if(i.commandName==="automod-native")await nativeAutomod.interaction(i,client);else if(["ban","unban","kick","timeout","untimeout","warn","warnings","purge","lock","unlock","slowmode","automod","antinuke","antiraid","modlogs","modhistory"].includes(i.commandName))await moderationTools.slashHandler(i);else if(i.commandName==="logs")await securityTools.logsSlash(i,i.options.getSubcommand(),em);else if(i.commandName==="verify")await securityTools.verifySlash(i,i.options.getSubcommand(),i.options.getRole("role"),em);else if(i.commandName==="welcome")await welcome.interaction(i,E,em);else if(i.commandName==="invite")await inviteTracking.slashHandler(i);else if(i.commandName==="invites")await inviteTracking.invitesHandler(i);else if(i.commandName==="ping"){await i.deferReply();await i.editReply({embeds:[await pingEmbed()]});}else if(i.commandName==="botinfo"){await i.reply({embeds:[botInfoEmbed()]});}else if(i.commandName==="srvinfo"||i.commandName==="serverinfo"){if(!i.guild)await i.reply({content:"This command only works inside a server.",ephemeral:true});else await i.reply({embeds:[srvInfoEmbed(i.guild)]});}else if(i.commandName==="membercount"){const members=await fetchGuildMembers(i.guild);await i.reply({embeds:[memberCountEmbed(i.guild,members)]});}else if(i.commandName==="members"||i.commandName==="bots"){const members=await fetchGuildMembers(i.guild);const page=i.options.getInteger("page")||1;await i.reply({embeds:[listMembersEmbed(i.guild,members,page,i.commandName==="bots")]});}else if(i.commandName==="roles"){await fetchGuildMembers(i.guild);await i.guild.roles.fetch().catch(()=>{});await i.reply({embeds:[rolesEmbed(i.guild)]});}else if(i.commandName==="icon"){await i.reply({embeds:[iconEmbed(i.guild)]});}else if(i.commandName==="avatar"){const target=i.options.getUser("user")||i.user;await i.reply({embeds:[avatarEmbed(target)]});}else if(i.commandName==="userinfo"){if(!i.guild)await i.reply({content:"This command only works inside a server.",ephemeral:true});else{const target=i.options.getUser("user")||i.user;await i.reply({embeds:[await userInfoEmbed(i.guild,target)]});}}else if(i.commandName==="help")await showHelp(i,true);}catch(e){console.error("[ZOYA] Slash command failed for /"+i.commandName+":",e);const err=em(E.cross+" Command could not be completed. Please try again.","ZOYA BOT • ERROR");if(i.deferred||i.replied)await i.editReply({embeds:[err]}).catch(()=>{});else await i.reply({embeds:[err],ephemeral:true}).catch(()=>{});}});
client.on("error",e=>console.error("[ZOYA] Discord client error:",e));process.on("unhandledRejection",e=>console.error("[ZOYA] Unhandled rejection:",e));client.login(token).catch(e=>{console.error("[ZOYA] Login failed:",e);process.exit(1);});
