const {SlashCommandBuilder,EmbedBuilder}=require("discord.js");
const E={ok:"<:green_check:1581300414131867779>",no:"<:red_x:1581997772964499490>"};
const cache=new Map();
const em=(s,t)=>new EmbedBuilder().setColor(0x8B5CF6).setTitle(t||"ZOYA BOT • UTILITY").setDescription(String(s).slice(0,3900)).setFooter({text:"ZOYA BOT"}).setTimestamp();
const slash=[
new SlashCommandBuilder().setName("calc").setDescription("Calculate an expression").addStringOption(o=>o.setName("expression").setDescription("Example: (10+5)*2").setRequired(true)),
new SlashCommandBuilder().setName("8ball").setDescription("Ask the magic 8-ball").addStringOption(o=>o.setName("question").setDescription("Your question").setRequired(true)),
new SlashCommandBuilder().setName("ship").setDescription("Check member compatibility").addUserOption(o=>o.setName("user1").setDescription("First member").setRequired(true)).addUserOption(o=>o.setName("user2").setDescription("Second member").setRequired(true)),
new SlashCommandBuilder().setName("color").setDescription("Preview a HEX colour").addStringOption(o=>o.setName("hex").setDescription("#8B5CF6").setRequired(true)),
new SlashCommandBuilder().setName("boosters").setDescription("List server boosters"),
new SlashCommandBuilder().setName("servericon").setDescription("Show server icon"),
new SlashCommandBuilder().setName("serverbanner").setDescription("Show server banner"),
new SlashCommandBuilder().setName("servercreated").setDescription("Show server creation date"),
new SlashCommandBuilder().setName("roleinfo").setDescription("Show role information").addRoleOption(o=>o.setName("role").setDescription("Role").setRequired(true)),
new SlashCommandBuilder().setName("channelinfo").setDescription("Show channel information"),
new SlashCommandBuilder().setName("permissions").setDescription("Show your permissions"),
new SlashCommandBuilder().setName("snipe").setDescription("Show last deleted message"),
new SlashCommandBuilder().setName("editsnipe").setDescription("Show last edited message")
].map(x=>x.toJSON());
function calc(s){if(!/^[0-9+*/%(). -]+$/.test(s)||s.length>100)throw Error("Use numbers and + - * / % ( ) only.");const n=Function("return ("+s+")")();if(!Number.isFinite(n))throw Error("Invalid calculation.");return Number(n.toPrecision(12));}
async function run(i,c,a,reply){switch(c){
case "calc":try{return reply("Result: "+calc(a.expression));}catch(e){return reply(E.no+" "+e.message);}
case "8ball":{const x=["Yes.","No.","Definitely.","Not likely.","Ask again later.","The signs say yes."];let h=0;for(const z of a.question)h=(h*31+z.charCodeAt(0))>>>0;return reply("Question: "+a.question+"\nAnswer: "+x[h%x.length]);}
case "ship":{let h=0;for(const z of [a.user1.id,a.user2.id].sort().join(""))h=(h*31+z.charCodeAt(0))>>>0;return reply(a.user1.username+" + "+a.user2.username+"\nCompatibility: "+(h%101)+"%");}
case "color":{const x=a.hex.replace(/^#/,"");if(!/^[0-9a-f]{6}$/i.test(x))return reply("Enter a valid HEX colour, e.g. #8B5CF6.");return reply(new EmbedBuilder().setColor(parseInt(x,16)).setTitle("COLOUR PREVIEW").setDescription("HEX: #"+x.toUpperCase()));}
case "boosters":{const m=await i.guild.members.fetch().catch(()=>i.guild.members.cache),b=m.filter(x=>x.premiumSinceTimestamp);return reply(b.size?b.map(x=>x.user.toString()).slice(0,40).join("\n"):"No current boosters.");}
case "servericon":{const u=i.guild.iconURL({size:1024});const e=em(u?"[Open server icon]("+u+")":"No server icon.","SERVER ICON");if(u)e.setImage(u);return reply(e);}
case "serverbanner":{const u=i.guild.bannerURL({size:1024});const e=em(u?"[Open server banner]("+u+")":"No server banner.","SERVER BANNER");if(u)e.setImage(u);return reply(e);}
case "servercreated":return reply(i.guild.name+" created <t:"+Math.floor(i.guild.createdTimestamp/1000)+":F>.");
case "roleinfo":{const r=a.role;return reply(r.name+"\nID: "+r.id+"\nColour: "+r.hexColor+"\nMembers: "+r.members.size+"\nPosition: "+r.position);}
case "channelinfo":{const x=i.channel;return reply(x.name+"\nID: "+x.id+"\nType: "+x.type+"\nCategory: "+(x.parent?.name||"None"));}
case "permissions":{const m=await i.guild.members.fetch(i.user.id);return reply("Your permissions:\n"+m.permissions.toArray().map(x=>"`"+x+"`").join(", "));}
case "snipe":case "editsnipe":{const x=cache.get(i.channel.id)?.[c];return reply(x?x:"Nothing saved in this channel.");}
default:return reply("Unknown utility command.");}}
async function prefix(m,raw){const p=raw.trim().split(/\s+/),c=p.shift().toLowerCase(),a={};if(c==="calc")a.expression=p.join(" ");if(c==="8ball")a.question=p.join(" ");if(c==="ship"){a.user1=m.mentions.users.first();a.user2=m.mentions.users.at(1);if(!a.user1||!a.user2)return m.reply("Usage: !ship @user1 @user2");}if(c==="color")a.hex=p[0]||"";if(c==="roleinfo"){a.role=m.mentions.roles.first()||m.guild.roles.cache.get(p[0]);if(!a.role)return m.reply("Mention a role or provide its ID.");}const reply=async x=>m.reply({embeds:[x instanceof EmbedBuilder?x:em(x)],allowedMentions:{repliedUser:false}});return run(m,c,a,reply);}
async function interaction(i){const c=i.commandName,a={};if(c==="calc")a.expression=i.options.getString("expression");if(c==="8ball")a.question=i.options.getString("question");if(c==="ship"){a.user1=i.options.getUser("user1");a.user2=i.options.getUser("user2");}if(c==="color")a.hex=i.options.getString("hex");if(c==="roleinfo")a.role=i.options.getRole("role");await i.deferReply({ephemeral:true});return run(i,c,a,x=>i.editReply({embeds:[x instanceof EmbedBuilder?x:em(x)]}));}
function attach(client){client.on("messageDelete",m=>{if(!m.guild||m.author?.bot)return;const x=cache.get(m.channelId)||{};x.snipe=(m.author?.tag||"Unknown")+": "+(m.content||"[No text]");cache.set(m.channelId,x);});client.on("messageUpdate",(o,m)=>{if(!m.guild||m.author?.bot||o.content===m.content)return;const x=cache.get(m.channelId)||{};x.editsnipe=(m.author?.tag||"Unknown")+"\nBefore: "+(o.content||"[empty]")+"\nAfter: "+(m.content||"[empty]");cache.set(m.channelId,x);});}
module.exports={slash,prefix,interaction,attach};