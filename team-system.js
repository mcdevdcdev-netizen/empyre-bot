const fs = require("fs");
const path = require("path");
const DATA_DIR = process.env.RAILWAY_VOLUME_MOUNT_PATH || "/data";
try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (_) {}
function persistentFile(name) {
  const target = path.join(DATA_DIR, name);
  const legacy = path.join(__dirname, name);
  try {
    if (!fs.existsSync(target) && fs.existsSync(legacy)) fs.copyFileSync(legacy, target);
  } catch (error) {
    console.error("[DATA] Could not migrate " + name + ":", error?.message || error);
  }
  return target;
}

const { ChannelType, PermissionsBitField } = require("discord.js");
const FILE = persistentFile("team-system.json");
const state = { guilds: {} };
const livePointMessages = new Map();
try { const saved = JSON.parse(fs.readFileSync(FILE, "utf8")); if (saved?.guilds) state.guilds = saved.guilds; } catch (_) {}
function save() { fs.writeFileSync(FILE, JSON.stringify(state, null, 2)); }
function dataFor(id) {
 const d = state.guilds[id] ||= { teams: {}, channels: {}, cooldowns: {} };
 d.teams ||= {}; d.channels ||= {}; d.cooldowns ||= {};
 for (const t of Object.values(d.teams)) {
  t.members ||= []; t.pending ||= [];
  t.totalPoints = Number(t.totalPoints || 0);
  t.weeklyPoints = Number(t.weeklyPoints || 0);
  t.dailyPoints = Number(t.dailyPoints || 0);
 }
 return d;
}
function clean(s) { return String(s || "").trim().replace(/\s+/g, " ").slice(0, 24); }
function key(s) { return clean(s).toLowerCase(); }
function dayKey() { return new Date().toISOString().slice(0, 10); }
function weekKey() { const d = new Date(); const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const n = x.getUTCDay() || 7; x.setUTCDate(x.getUTCDate() + 4 - n); const y = new Date(Date.UTC(x.getUTCFullYear(), 0, 1)); return x.getUTCFullYear() + "-W" + String(Math.ceil((((x-y)/86400000)+1)/7)).padStart(2,"0"); }
function roll(team) { if (team.dayKey !== dayKey()) { team.dayKey = dayKey(); team.dailyPoints = 0; } if (team.weekKey !== weekKey()) { team.weekKey = weekKey(); team.weeklyPoints = 0; } }
function find(data, name) { return data.teams[key(name)] || null; }
function byMember(data, id) { return Object.values(data.teams).find(t => t.members.includes(id)) || null; }
function points(team, amount) { roll(team); team.totalPoints = (team.totalPoints || 0) + amount; team.weeklyPoints = (team.weeklyPoints || 0) + amount; team.dailyPoints = (team.dailyPoints || 0) + amount; }
function fmt(n) { return Number(n || 0).toFixed(1).replace(/\.0$/, ""); }
async function reply(m, title, body, embed) { await m.reply({ embeds: [embed(title, body)] }); }
function admin(m) { return m.author.id === m.guild.ownerId || m.member.permissions.has(PermissionsBitField.Flags.Administrator) || m.member.permissions.has(PermissionsBitField.Flags.ManageGuild); }
function summary(t) { roll(t); return "**Team:** " + t.name + "\n**Leader:** <@" + t.leaderId + ">\n**Players:** " + t.members.length + "/4\n" + t.members.map(id => (id === t.leaderId ? "<:1stplace:1581299164925665381> " : "• ") + "<@" + id + ">").join("\n") + "\n\n**Today:** " + fmt(t.dailyPoints) + " pts\n**This week:** " + fmt(t.weeklyPoints) + " pts\n**All-time:** " + fmt(t.totalPoints) + " pts"; }
async function setup(m, embed) {
 if (!admin(m)) return reply(m,"Permission denied","Only the server owner or administrators can run !teamsetup.",embed);
 const d=dataFor(m.guild.id); let cat=m.guild.channels.cache.find(c=>c.type===ChannelType.GuildCategory && c.name==="TEAM CENTER");
 if(!cat) cat=await m.guild.channels.create({name:"TEAM CENTER",type:ChannelType.GuildCategory});
 const defs=[["team-leaderboard","Weekly team rankings"],["team-chat","Eligible team chat activity earns points"],["team-points","Team point updates"],["team-invitations","Team invitation notices"],["weekly-winners","Weekly winning teams"],["team-management","Team management"]];
 const list=[];
 for(const [name,topic] of defs){let ch=m.guild.channels.cache.find(c=>c.parentId===cat.id&&c.name===name);if(!ch)ch=await m.guild.channels.create({name,type:ChannelType.GuildText,parent:cat.id,topic});d.channels[name]=ch.id;list.push(ch.toString());}
 save(); return reply(m,"TEAM CENTER ready","Created or checked these channels:\n"+list.join("\n")+"\nUse !team help for commands.",embed);
}
async function leaderboard(m,d,embed){
 const ts=Object.values(d.teams);ts.forEach(roll);ts.sort((a,b)=>b.weeklyPoints-a.weeklyPoints||a.name.localeCompare(b.name));
 const targets=[150,130,100,80,70,68,66,64,63,65,50,44,35,30,25,20,15,10,5,1];
 const lines=ts.slice(0,20).map((t,i)=>"**#"+(i+1)+" "+t.name+"** — "+fmt(t.weeklyPoints)+" pts (target: "+targets[i]+" pts)");
 return reply(m,"<:1stplace:1581299164925665381> Weekly TEAM leaderboard",lines.length?lines.join("\n"):"No teams created yet.",embed);
}
async function handleTeamCommand(m,embed){
 if(!m.guild||m.author.bot)return false;
 const raw=m.content.trim(), low=raw.toLowerCase(), a=raw.split(/\s+/);
 if(low==="!teamsetup" || (low==="!team" && (a[1]||"").toLowerCase()==="setup")){try{await setup(m,embed);}catch(err){console.error("TEAM setup failed:",err);await reply(m,"TEAM setup failed","I could not create the channels. Please give me **Manage Channels**, **View Channels**, and **Send Messages** permissions, then try `!teamsetup` again. Error: `"+String(err?.message||err).slice(0,250)+"`",embed).catch(()=>{});}return true;}
 if (low === "!leaderboard") { const d = dataFor(m.guild.id); await leaderboard(m, d, embed); save(); return true; }
 if(low !== "!team" && !low.startsWith("!team "))return false;
 const sub=(a[1]||"help").toLowerCase(), d=dataFor(m.guild.id);
 if(sub==="help"){await reply(m,"TEAM commands","!team create [TEAM NAME]\n!team invite @user\n!team accept [TEAM NAME]\n!team leave\n!team info [TEAM NAME]\n!team members\n!team leaderboard\n!team points / daily / weekly\n!team kick @user\n!team rename [NEW NAME]\n!team delete\n!teamsetup (admin)",embed);return true;}
 if(sub==="create"){
  const name=clean(a.slice(2).join(" "));
  if(name.length<2){await reply(m,"Team name required","Use !team create [TEAM NAME].",embed);return true;}
  if(byMember(d,m.author.id)){await reply(m,"Already in a team","Leave your current team first.",embed);return true;}
  if(find(d,name)){await reply(m,"Name unavailable","That team name already exists.",embed);return true;}
  d.teams[key(name)]={name,leaderId:m.author.id,members:[m.author.id],pending:[],totalPoints:0,weeklyPoints:0,dailyPoints:0,dayKey:dayKey(),weekKey:weekKey()};
  save();await reply(m,"<:1stplace:1581299164925665381> Team created","**"+name+"** is ready. Invite up to 3 players with !team invite @user.",embed);return true;
 }
 if(sub==="invite"){
  const t=byMember(d,m.author.id),u=m.mentions.users.first();
  if(!t||t.leaderId!==m.author.id){await reply(m,"Team leader only","Only your team leader can invite players.",embed);return true;}
  if(!u||u.bot||u.id===m.author.id||byMember(d,u.id)){await reply(m,"Invalid player","Mention a player who is not already in a team.",embed);return true;}
  if(t.members.length+t.pending.length>=4){await reply(m,"Team full","Maximum team size is 4, including pending invitations.",embed);return true;}
  if(t.pending.includes(u.id)){await reply(m,"Already invited",u+" already has a pending invitation.",embed);return true;}
  t.pending.push(u.id);save();
  const ch=d.channels["team-invitations"]?await m.guild.channels.fetch(d.channels["team-invitations"]).catch(()=>null):null;
  if(ch?.isTextBased())await ch.send({embeds:[embed("<:contest:1581299396547584001> Team invitation",u+" was invited to **"+t.name+"**. Accept with !team accept "+t.name+".")]});
  await reply(m,"Invitation sent",u+" was invited to **"+t.name+"**. They must use !team accept "+t.name+".",embed);return true;
 }
 if(sub==="accept"){
  const t=find(d,a.slice(2).join(" "));
  if(!t||!t.pending.includes(m.author.id)){await reply(m,"No invitation","No pending invitation for that team.",embed);return true;}
  if(byMember(d,m.author.id)){await reply(m,"Already in a team","Leave your current team before accepting.",embed);return true;}
  if(t.members.length>=4){t.pending=t.pending.filter(x=>x!==m.author.id);save();await reply(m,"Team full","This team already has 4 players.",embed);return true;}
  t.pending=t.pending.filter(x=>x!==m.author.id);t.members.push(m.author.id);t.inviteBonusUsers ||= [];if(!t.inviteBonusUsers.includes(m.author.id)){points(t,5);t.inviteBonusUsers.push(m.author.id);}save();
  await reply(m,"<:green_check:1581300414131867779> Team joined",m.author+" joined **"+t.name+"**. Successful invite bonus: **+5 team points**.\n\n"+summary(t),embed);return true;
 }
 if(sub==="info"||sub==="members"){
  const requested=a.slice(2).join(" ");
  const t=sub==="members"||!requested?byMember(d,m.author.id):find(d,requested);
  if(t) save();
  await reply(m,t?"<a:netherite_sword:1581298321362919566> Team information":"Team not found",t?summary(t):(sub==="members"||!requested?"You are not in a team.":"Use !team info [TEAM NAME]."),embed);return true;
 }
 if(sub==="leaderboard"||sub==="top"){await leaderboard(m,d,embed);return true;}
 if(["points","daily","weekly"].includes(sub)){
  const t=byMember(d,m.author.id);if(!t){await reply(m,"No team","Join a team first.",embed);return true;}roll(t);save();
  const n=sub==="daily"?t.dailyPoints:sub==="weekly"?t.weeklyPoints:t.totalPoints;
  const body = () => "**"+sub+":** "+fmt(sub==="daily"?t.dailyPoints:sub==="weekly"?t.weeklyPoints:t.totalPoints)+" pts\n**Today:** "+fmt(t.dailyPoints)+"\n**This week:** "+fmt(t.weeklyPoints)+"\n**All-time:** "+fmt(t.totalPoints)+"\n\n<:green_check:1581300414131867779> Live score — updates when a team member earns points.";
  const sent = await m.reply({ embeds: [embed("<:crystal:1581299669210767541> "+t.name+" points", body())], fetchReply: true });
  if (sub === "points") livePointMessages.set(m.guild.id+":"+key(t.name), { message: sent, team: t, embed });
  return true;
 }
 if(sub==="leave"){
  const t=byMember(d,m.author.id);if(!t){await reply(m,"Not in a team","You are not in a team.",embed);return true;}
  if(t.leaderId===m.author.id&&t.members.length>1){await reply(m,"Leader cannot leave","Delete the team or remove members before leaving.",embed);return true;}
  t.members=t.members.filter(x=>x!==m.author.id);t.pending=t.pending.filter(x=>x!==m.author.id);if(!t.members.length)delete d.teams[key(t.name)];save();
  await reply(m,"Team left","You left **"+t.name+"**.",embed);return true;
 }
 if(sub==="kick"){
  const t=byMember(d,m.author.id),u=m.mentions.users.first();
  if(!t||t.leaderId!==m.author.id||!u||u.id===t.leaderId||!t.members.includes(u.id)){await reply(m,"Invalid action","Only the team leader can use !team kick @member on a teammate.",embed);return true;}
  t.members=t.members.filter(x=>x!==u.id);save();await reply(m,"Member removed",u+" was removed from **"+t.name+"**.",embed);return true;
 }
 if(sub==="rename"){
  const t=byMember(d,m.author.id),name=clean(a.slice(2).join(" "));
  if(!t||t.leaderId!==m.author.id||name.length<2||(find(d,name)&&find(d,name)!==t)){await reply(m,"Invalid rename","Only the leader can rename the team. Choose a unique name of at least 2 characters.",embed);return true;}
  delete d.teams[key(t.name)];t.name=name;d.teams[key(name)]=t;save();await reply(m,"Team renamed","Your team is now **"+name+"**.",embed);return true;
 }
 if(sub==="delete"){
  const t=byMember(d,m.author.id);if(!t||t.leaderId!==m.author.id){await reply(m,"Team leader only","Only the team leader can delete the team.",embed);return true;}
  delete d.teams[key(t.name)];save();await reply(m,"Team deleted","The team was deleted.",embed);return true;
 }
 if(["addpoints","removepoints","resetweekly"].includes(sub)){
  if(!admin(m)){await reply(m,"Permission denied","Administrator only.",embed);return true;}
  if(sub==="resetweekly"){for(const t of Object.values(d.teams)){t.weekKey="";roll(t);t.weeklyPoints=0;}save();await reply(m,"Weekly scores reset","All weekly team scores were reset.",embed);return true;}
  const amount=Number(a[a.length-1]),name=a.slice(2,-1).join(" "),t=find(d,name);
  if(!t||!Number.isFinite(amount)||amount<=0){await reply(m,"Usage","!team addpoints [TEAM NAME] [POINTS] or !team removepoints [TEAM NAME] [POINTS].",embed);return true;}
  roll(t);
  const delta=sub==="addpoints"?amount:-Math.min(amount,t.weeklyPoints);
  t.weeklyPoints=Math.max(0,t.weeklyPoints+delta);
  t.dailyPoints=Math.max(0,t.dailyPoints+delta);
  t.totalPoints=Math.max(0,t.totalPoints+delta);
  save();await reply(m,"Score updated",t.name+" weekly score: "+fmt(t.weeklyPoints)+" pts.",embed);return true;
 }
 await reply(m,"Unknown TEAM command","Use !team help.",embed);return true;
}
function trackTeamMessage(m,embed){
 if(!m.guild||m.author.bot||m.content.startsWith("!"))return;
 const d=dataFor(m.guild.id),t=byMember(d,m.author.id);if(!t)return;
 const now=Date.now(),last=Number(d.cooldowns[m.author.id]||0);if(now-last<5000)return;
 d.cooldowns[m.author.id]=now;points(t,0.9);save();
 const live = livePointMessages.get(m.guild.id+":"+key(t.name));
 if (live) {
  const body = "**points:** "+fmt(t.totalPoints)+" pts\n**Today:** "+fmt(t.dailyPoints)+"\n**This week:** "+fmt(t.weeklyPoints)+"\n**All-time:** "+fmt(t.totalPoints)+"\n\n<:green_check:1581300414131867779> Live score — updates when a team member earns points.";
  live.message.edit({ embeds: [live.embed("<:crystal:1581299669210767541> "+t.name+" points", body)] }).catch(() => livePointMessages.delete(m.guild.id+":"+key(t.name)));
 }
}
async function handleTeamInteraction(interaction, embed) {
 if (!interaction.guild) return interaction.reply({ content: "Use this command inside a server.", ephemeral: true });
 const isSetup = interaction.commandName === "teamsetup";
 const isLeaderboard = interaction.commandName === "leaderboard";
 const sub = isSetup ? "setup" : isLeaderboard ? "leaderboard" : interaction.options.getSubcommand();
 const name = interaction.options.getString("name") || "";
 const teamName = interaction.options.getString("team") || "";
 const user = interaction.options.getUser("user");
 let content = isSetup ? "!teamsetup" : isLeaderboard ? "!leaderboard" : "!team " + sub;
 if (["create", "accept", "info", "rename"].includes(sub) && name) content += " " + name;
 if (["invite", "kick"].includes(sub) && user) content += " <@" + user.id + ">";
 if (["addpoints", "removepoints"].includes(sub)) content += " " + teamName + " " + interaction.options.getInteger("points", true);
 const fakeMessage = {
  guild: interaction.guild,
  author: interaction.user,
  member: interaction.member,
  channel: interaction.channel,
  content,
  mentions: { users: { first: () => user || null } },
  reply: payload => interaction.replied || interaction.deferred ? interaction.followUp(payload) : interaction.reply(payload)
 };
 return handleTeamCommand(fakeMessage, embed);
}
module.exports={handleTeamCommand,handleTeamInteraction,trackTeamMessage};
