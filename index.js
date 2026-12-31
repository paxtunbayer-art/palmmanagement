require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder: Cmd,
  ContainerBuilder, TextDisplayBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits, MessageFlags,
} = require('discord.js');

const env = process.env;
const DAY = 86400000;
const COLOR = 0x1fa37a;
const AD_INTERVAL = Number(env.AD_INTERVAL_DAYS || 2) * DAY;

// ---------- storage ----------
const FILE = path.join(__dirname, 'data.json');
const db = {
  nextId: 1, ads: {}, adSchedule: { next: Date.now() + AD_INTERVAL, pushed: 0 },
  giveaways: {}, infractions: {}, loas: {}, packages: {}, tickets: {}, reviews: [],
  ...(fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {}),
};
const save = () => {
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(db, null, 2));
  fs.renameSync(FILE + '.tmp', FILE);
};
const newId = () => String(db.nextId++);

// ---------- helpers ----------
const V2 = MessageFlags.IsComponentsV2;
// Every bot message except /say is a Components V2 container.
const panel = (title, text, row) => {
  const c = new ContainerBuilder().setAccentColor(COLOR);
  const body = [title && `## ${title.slice(0, 250)}`, text && text.slice(0, 3600)].filter(Boolean).join('\n');
  c.addTextDisplayComponents(new TextDisplayBuilder().setContent(body || '\u200b'));
  if (row) c.addActionRowComponents(row);
  c.addTextDisplayComponents(new TextDisplayBuilder().setContent('-# Palm Customs'));
  return c;
};
const v2 = (title, text, row) => ({ components: [panel(title, text, row)], flags: V2 });
const say = (i, title, text, hidden = true) =>
  i.reply({ components: [panel(title, text)], flags: hidden ? V2 | MessageFlags.Ephemeral : V2 });
const isAdmin = (m) => m.permissions.has(PermissionFlagsBits.Administrator);
const isManager = (m) => isAdmin(m) || m.roles.cache.has(env.MANAGER_ROLE_ID);
const isStaff = (m) => isManager(m) || m.roles.cache.has(env.STAFF_ROLE_ID);
const channel = (id) => client.channels.fetch(id);
const logTo = async (id, payload) => {
  if (!id) return;
  try { await (await channel(id)).send(payload); } catch (e) { console.error('Log failed:', e.message); }
};

const dash = require('./dashboard')({ db, save, newId, env, isStaff, isManager, logTo });

const careers = require('./careers')({ db, save, newId, isManager, page: dash.page });
const WELCOME_CHANNEL = '1587943620391211109';

// ---------- command definitions ----------
const idOpt = (o) => o.setName('id').setDescription('ID').setRequired(true);
const userOpt = (name, desc, req = true) => (o) => o.setName(name).setDescription(desc).setRequired(req);
const textOpt = (name, desc, req = true, max = 1000) => (o) =>
  o.setName(name).setDescription(desc).setRequired(req).setMaxLength(max);

const commands = [
  new Cmd().setName('ads').setDescription('Advertisements')
    .addSubcommand(s => s.setName('new').setDescription('Submit a new ad')
      .addStringOption(textOpt('title', 'Ad title', true, 200))
      .addStringOption(textOpt('text', 'Ad text')))
    .addSubcommand(s => s.setName('manage').setDescription('Manage a specific ad')
      .addStringOption(idOpt)
      .addStringOption(o => o.setName('action').setDescription('What to do').setRequired(true)
        .addChoices(...['view', 'approve', 'deny', 'delete'].map(v => ({ name: v, value: v }))))),
  new Cmd().setName('adschedule').setDescription('Ad posting schedule')
    .addSubcommand(s => s.setName('pushback').setDescription('Push the next ad back')
      .addIntegerOption(o => o.setName('days').setDescription('Days').setRequired(true).setMinValue(1).setMaxValue(60)))
    .addSubcommand(s => s.setName('reset').setDescription('Undo any push back')),
  new Cmd().setName('designer').setDescription('Designers')
    .addSubcommand(s => s.setName('stats').setDescription('View designer statistics')
      .addUserOption(userOpt('user', 'Designer', false))),
  new Cmd().setName('embed').setDescription('Send a message from JSON')
    .addStringOption(textOpt('json', 'e.g. {"title":"Hi","description":"Text"}', true, 4000)),
  new Cmd().setName('say').setDescription('Send a plain message as the bot')
    .addStringOption(textOpt('message', 'Message (type \\n for a new line)', true, 2000)),
  new Cmd().setName('dashboard').setDescription('Post the dashboard in this channel'),
  new Cmd().setName('careers').setDescription('Manage the careers panel')
    .addSubcommand(s => s.setName('post').setDescription('Post a new careers panel'))
    .addSubcommand(s => s.setName('open').setDescription('Let people apply'))
    .addSubcommand(s => s.setName('close').setDescription('Stop applications'))
    .addSubcommand(s => s.setName('edit').setDescription('Edit the panel text')),
  new Cmd().setName('giveaway').setDescription('Giveaways')
    .addSubcommand(s => s.setName('start').setDescription('Start a new giveaway')
      .addStringOption(textOpt('prize', 'Prize', true, 200))
      .addIntegerOption(o => o.setName('minutes').setDescription('Length in minutes').setRequired(true).setMinValue(1).setMaxValue(43200))
      .addIntegerOption(o => o.setName('winners').setDescription('Number of winners').setMinValue(1).setMaxValue(20)))
    .addSubcommand(s => s.setName('end').setDescription('End a giveaway early').addStringOption(idOpt))
    .addSubcommand(s => s.setName('reroll').setDescription('Reroll winners').addStringOption(idOpt)),
  new Cmd().setName('infraction').setDescription('Staff infractions')
    .addSubcommand(s => s.setName('issue').setDescription('Issue an infraction')
      .addUserOption(userOpt('user', 'Staff member'))
      .addStringOption(o => o.setName('type').setDescription('Type').setRequired(true)
        .addChoices(...['Notice', 'Warning', 'Strike', 'Suspension', 'Termination'].map(v => ({ name: v, value: v }))))
      .addStringOption(textOpt('reason', 'Reason')))
    .addSubcommand(s => s.setName('view').setDescription('View a staff member history')
      .addUserOption(userOpt('user', 'Staff member')))
    .addSubcommand(s => s.setName('void').setDescription('Void an infraction')
      .addStringOption(idOpt).addStringOption(textOpt('reason', 'Reason'))),
  new Cmd().setName('loa').setDescription('Leave of absence')
    .addSubcommand(s => s.setName('request').setDescription('Request a leave of absence')
      .addIntegerOption(o => o.setName('days').setDescription('Days').setRequired(true).setMinValue(1).setMaxValue(60))
      .addStringOption(textOpt('reason', 'Reason')))
    .addSubcommand(s => s.setName('end').setDescription('End your leave early')),
  new Cmd().setName('managepackage').setDescription('Manage packages')
    .addStringOption(o => o.setName('action').setDescription('Action').setRequired(true)
      .addChoices(...['add', 'remove', 'list'].map(v => ({ name: v, value: v }))))
    .addStringOption(textOpt('name', 'Package name', false, 100))
    .addStringOption(textOpt('details', 'What is included', false)),
  new Cmd().setName('ping').setDescription("Check the bot's latency"),
  new Cmd().setName('promote').setDescription('Promote a staff member')
    .addUserOption(userOpt('user', 'Staff member'))
    .addRoleOption(userOpt('role', 'New role'))
    .addRoleOption(userOpt('remove', 'Old role to remove', false))
    .addStringOption(textOpt('reason', 'Reason', false)),
  new Cmd().setName('quality-control').setDescription('Submit work for quality control')
    .addStringOption(textOpt('order', 'Order name or number', true, 100))
    .addStringOption(textOpt('notes', 'Describe the work')),
  new Cmd().setName('review').setDescription('Reviews')
    .addSubcommand(s => s.setName('order').setDescription('Review an order')
      .addUserOption(userOpt('designer', 'Who did your order'))
      .addIntegerOption(o => o.setName('rating').setDescription('1 to 5').setRequired(true).setMinValue(1).setMaxValue(5))
      .addStringOption(textOpt('comment', 'Your feedback'))),
].map(c => c.setDMPermission(false).toJSON());

// ---------- giveaways ----------
const pick = (list, n) => {
  const pool = [...list], out = [];
  while (pool.length && out.length < n) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return out;
};
async function drawGiveaway(id, reroll = false) {
  const g = db.giveaways[id];
  g.ended = true;
  save();
  const winners = pick(g.entries, g.winners);
  const ch = await channel(g.channelId);
  const mentions = winners.map(w => `<@${w}>`).join(', ');
  await ch.send({
    ...v2(reroll ? 'Giveaway reroll' : 'Giveaway results',
      winners.length ? `Congratulations ${mentions}! You won **${g.prize}**.` : `No entries for **${g.prize}**.`),
    allowedMentions: { users: winners },
  });
  const msg = await ch.messages.fetch(g.messageId).catch(() => null);
  if (msg) await msg.edit(v2(`Giveaway ended: ${g.prize}`, `Entries: ${g.entries.length}\nID: ${id}`));
}

// ---------- handlers ----------
const staffOnly = ['designer', 'loa', 'quality-control'];
const managerOnly = ['adschedule', 'embed', 'giveaway', 'managepackage', 'promote', 'say', 'dashboard', 'careers'];

const handlers = {
  async ping(i) { await say(i, 'Pong', `${Math.max(0, Math.round(client.ws.ping))} ms`); },

  async ads(i) {
    if (i.options.getSubcommand() === 'new') {
      const id = newId();
      db.ads[id] = { author: i.user.id, title: i.options.getString('title'), text: i.options.getString('text'), status: 'pending' };
      save();
      await logTo(env.LOG_CHANNEL_ID, v2(`New ad #${id}`, `From <@${i.user.id}>\n**${db.ads[id].title}**\n${db.ads[id].text}`));
      return say(i, 'Ad submitted', `Your ad ID is **${id}**. A manager will review it.`);
    }
    const id = i.options.getString('id'), action = i.options.getString('action'), ad = db.ads[id];
    if (!ad) return say(i, 'Not found', 'No ad with that ID.');
    const own = ad.author === i.user.id;
    if (!isManager(i.member) && !(own && ['view', 'delete'].includes(action))) return say(i, 'No permission', 'Managers only.');
    if (action === 'view') return say(i, `Ad #${id} (${ad.status})`, `**${ad.title}**\n${ad.text}`);
    if (action === 'delete') delete db.ads[id];
    else ad.status = action === 'approve' ? 'approved' : 'denied';
    save();
    return say(i, 'Done', `Ad #${id}: ${action}.`);
  },

  async adschedule(i) {
    const s = db.adSchedule;
    if (i.options.getSubcommand() === 'pushback') {
      const ms = i.options.getInteger('days') * DAY;
      s.next += ms; s.pushed += ms;
    } else {
      s.next = Math.max(Date.now(), s.next - s.pushed); s.pushed = 0;
    }
    save();
    return say(i, 'Schedule updated', `Next ad: <t:${Math.floor(s.next / 1000)}:F>`);
  },

  async designer(i) {
    const u = i.options.getUser('user') || i.user;
    const reviews = db.reviews.filter(r => r.designer === u.id);
    const passed = Object.values(db.tickets).filter(t => t.author === u.id && t.status === 'approved').length;
    const avg = reviews.length ? (reviews.reduce((a, r) => a + r.rating, 0) / reviews.length).toFixed(1) : 'n/a';
    return say(i, `Stats for ${u.username}`, `Passed quality control: **${passed}**\nReviews: **${reviews.length}**\nAverage rating: **${avg}**`);
  },

  async embed(i) {
    let data;
    try { data = JSON.parse(i.options.getString('json')); } catch { return say(i, 'Invalid JSON', 'Check quotes and commas.'); }
    try {
      const fields = (data.fields || []).map(f => `**${f.name}**\n${f.value}`);
      const text = [data.description, ...fields, data.footer && `-# ${data.footer}`].filter(Boolean).join('\n\n');
      await i.channel.send(v2(String(data.title || ''), text));
    } catch { return say(i, 'Could not send', 'Use title, description, footer (text) or fields [{name, value}], and check my channel permissions.'); }
    return say(i, 'Sent', 'Message posted.');
  },

  async say(i) {
    const content = i.options.getString('message').replaceAll('\\n', '\n');
    try { await i.channel.send({ content }); }
    catch { return say(i, 'Could not send', 'Check my permissions in this channel.'); }
    return say(i, 'Sent', 'Message posted.');
  },

  async dashboard(i) {
    try { db.dashboardUrl = (await i.channel.send(dash.post())).url; save(); }
    catch (e) { console.error(e); return say(i, 'Could not post', 'I need View Channel, Send Messages and Attach Files here.'); }
    return say(i, 'Posted', 'The dashboard is live.');
  },

  async careers(i) {
    const sub = i.options.getSubcommand();
    if (sub === 'edit') return i.showModal(careers.editForm());
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      if (sub === 'post') {
        await careers.post(client);
        return await i.editReply(v2('Posted', 'The careers panel is live.'));
      }
      db.career.open = sub === 'open';
      const found = await careers.refresh(client);
      return await i.editReply(v2(sub === 'open' ? 'Applications opened' : 'Applications closed', found ? 'The panel is updated.' : 'Run /careers post to show the panel.'));
    } catch (e) {
      console.error(e);
      return i.editReply(v2('Failed', 'Check my permissions in the career channel.'));
    }
  },

  async giveaway(i) {
    const sub = i.options.getSubcommand();
    if (sub === 'start') {
      const id = newId();
      const prize = i.options.getString('prize');
      const ends = Date.now() + i.options.getInteger('minutes') * 60000;
      const winners = i.options.getInteger('winners') || 1;
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`enter:${id}`).setLabel('Enter').setStyle(ButtonStyle.Success));
      const msg = await i.channel.send(v2(`Giveaway: ${prize}`,
        `Ends <t:${Math.floor(ends / 1000)}:R>\nWinners: ${winners}\nID: ${id}`, row));
      db.giveaways[id] = { prize, ends, winners, entries: [], channelId: i.channelId, messageId: msg.id, ended: false };
      save();
      return say(i, 'Giveaway started', `ID: ${id}`);
    }
    const id = i.options.getString('id'), g = db.giveaways[id];
    if (!g) return say(i, 'Not found', 'No giveaway with that ID.');
    if (sub === 'end' && g.ended) return say(i, 'Already ended', 'Use reroll instead.');
    if (sub === 'reroll' && !g.ended) return say(i, 'Still running', 'End it first.');
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    await drawGiveaway(id, sub === 'reroll');
    return i.editReply(v2('Done'));
  },

  async infraction(i) {
    const sub = i.options.getSubcommand();
    if (sub === 'view') {
      const u = i.options.getUser('user');
      if (u.id !== i.user.id && !isManager(i.member)) return say(i, 'No permission', 'You can only view your own history.');
      const list = (db.infractions[u.id] || []).slice(-20).map(x =>
        `**#${x.id} ${x.type}** ${x.voided ? '(voided)' : ''}\n${x.reason.slice(0, 150)}`);
      return say(i, `History for ${u.username}`, list.join('\n\n') || 'Clean record.');
    }
    if (!isManager(i.member)) return say(i, 'No permission', 'Managers only.');
    const reason = i.options.getString('reason');
    if (sub === 'issue') {
      const u = i.options.getUser('user'), type = i.options.getString('type'), id = newId();
      (db.infractions[u.id] ||= []).push({ id, type, reason, by: i.user.id, at: Date.now() });
      save();
      const e = v2(`${type} #${id}`, `Member: <@${u.id}>\nIssued by: <@${i.user.id}>\nReason: ${reason}`);
      await logTo(env.LOG_CHANNEL_ID, e);
      await u.send(e).catch(() => {});
      return say(i, 'Infraction issued', `#${id}`);
    }
    const id = i.options.getString('id');
    const found = Object.values(db.infractions).flat().find(x => x.id === id);
    if (!found) return say(i, 'Not found', 'No infraction with that ID.');
    found.voided = { by: i.user.id, reason };
    save();
    await logTo(env.LOG_CHANNEL_ID, v2(`Infraction #${id} voided`, `By <@${i.user.id}>\n${reason}`));
    return say(i, 'Voided', `#${id}`);
  },

  async loa(i) {
    const uid = i.user.id;
    if (i.options.getSubcommand() === 'end') {
      if (!db.loas[uid]) return say(i, 'No active leave', 'You have nothing to end.');
      await endLoa(uid);
      return say(i, 'Welcome back', 'Your leave has ended.');
    }
    if (db.loas[uid]) return say(i, 'Already requested', 'End your current leave first.');
    const days = i.options.getInteger('days'), reason = i.options.getString('reason');
    db.loas[uid] = { guildId: i.guildId, days, reason, approved: false };
    save();
    await logTo(env.LOG_CHANNEL_ID, v2('LOA request', `<@${uid}> for ${days} day(s)\n${reason}`, buttons(`loa:${uid}`)));
    return say(i, 'Request sent', 'A manager will review it.');
  },

  async managepackage(i) {
    const action = i.options.getString('action'), name = i.options.getString('name');
    if (action === 'list') {
      const list = Object.entries(db.packages).map(([n, d]) => `**${n}**\n${d}`);
      return say(i, 'Packages', list.join('\n\n') || 'No packages yet.');
    }
    if (!name) return say(i, 'Missing name', 'Give the package name.');
    if (action === 'add') db.packages[name] = i.options.getString('details') || 'No details.';
    else delete db.packages[name];
    save();
    return say(i, 'Done', `${action}: ${name}`);
  },

  async promote(i) {
    const member = i.options.getMember('user'), role = i.options.getRole('role'), old = i.options.getRole('remove');
    if (!member) return say(i, 'Not found', 'That user is not in the server.');
    const tooHigh = [role, old].some(r => r && r.position >= i.member.roles.highest.position);
    if (tooHigh && i.guild.ownerId !== i.user.id) return say(i, 'No permission', 'You can only manage roles below your own.');
    try {
      await member.roles.add(role);
      if (old) await member.roles.remove(old);
    } catch { return say(i, 'Failed', 'My role needs Manage Roles and must sit above that role.'); }
    const e = v2('Promotion', `<@${member.id}> is now <@&${role.id}>\n${i.options.getString('reason') || ''}`);
    await logTo(env.LOG_CHANNEL_ID, e);
    return say(i, 'Promoted', `<@${member.id}> received <@&${role.id}>.`);
  },

  async 'quality-control'(i) {
    if (!env.QC_CHANNEL_ID) return say(i, 'Not set up', 'QC_CHANNEL_ID is missing.');
    const id = newId(), order = i.options.getString('order'), notes = i.options.getString('notes');
    await (await channel(env.QC_CHANNEL_ID)).send(
      v2(`QC #${id}: ${order}`, `Designer: <@${i.user.id}>\n${notes}`, buttons(`qc:${id}`)));
    db.tickets[id] = { author: i.user.id, order, status: 'pending' };
    save();
    return say(i, 'Submitted', `Ticket #${id} is waiting for review.`);
  },

  async review(i) {
    const designer = i.options.getUser('designer'), rating = i.options.getInteger('rating');
    if (designer.id === i.user.id) return say(i, 'Nice try', 'You cannot review yourself.');
    if (!isStaff(i.options.getMember('designer') || { permissions: { has: () => false }, roles: { cache: new Map() } }))
      return say(i, 'Not staff', 'Pick a Palm Customs staff member.');
    const comment = i.options.getString('comment');
    db.reviews.push({ designer: designer.id, by: i.user.id, rating, comment, at: Date.now() });
    save();
    await logTo(env.REVIEW_CHANNEL_ID, v2('New review', `Designer: <@${designer.id}>\nBy: <@${i.user.id}>\nRating: ${'★'.repeat(rating)}${'☆'.repeat(5 - rating)}\n${comment}`));
    return say(i, 'Thank you', 'Your review was recorded.');
  },
};

// ---------- buttons ----------
function buttons(prefix) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`${prefix}:yes`).setLabel('Approve').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`${prefix}:no`).setLabel('Deny').setStyle(ButtonStyle.Danger));
}

async function onButton(i) {
  const [kind, id, choice] = i.customId.split(':');
  if (kind === 'enter') {
    const g = db.giveaways[id];
    if (!g || g.ended) return say(i, 'Closed', 'This giveaway has ended.');
    if (g.entries.includes(i.user.id)) return say(i, 'Already entered', 'Good luck!');
    g.entries.push(i.user.id); save();
    return say(i, 'Entered', 'Good luck!');
  }
  if (!isManager(i.member)) return say(i, 'No permission', 'Managers only.');
  const yes = choice === 'yes';
  const item = kind === 'qc' ? db.tickets[id] : db.loas[id];
  if (!item || (kind === 'qc' ? item.status !== 'pending' : item.approved)) return say(i, 'Closed', 'Already handled.');
  const userId = kind === 'qc' ? item.author : id;
  if (kind === 'qc') item.status = yes ? 'approved' : 'denied';
  else if (yes) {
    item.approved = true;
    item.ends = Date.now() + item.days * DAY;
    if (env.LOA_ROLE_ID) await (await i.guild.members.fetch(id)).roles.add(env.LOA_ROLE_ID).catch(console.error);
  } else delete db.loas[id];
  save();
  const label = `${kind === 'qc' ? `QC ticket #${id}` : 'Your leave request'} was ${yes ? 'approved' : 'denied'}`;
  const original = i.message.components[0].components[0].content;
  await i.update(v2('', `${original}\n\n**${yes ? 'Approved' : 'Denied'}** by <@${i.user.id}>`));
  const user = await client.users.fetch(userId).catch(() => null);
  await user?.send(v2('Update', `${label}.`)).catch(() => {});
}

// ---------- timers ----------
async function endLoa(uid) {
  const loa = db.loas[uid];
  delete db.loas[uid]; save();
  if (env.LOA_ROLE_ID) {
    const guild = await client.guilds.fetch(loa.guildId);
    await (await guild.members.fetch(uid)).roles.remove(env.LOA_ROLE_ID).catch(console.error);
  }
  await logTo(env.LOG_CHANNEL_ID, v2('LOA ended', `<@${uid}>`));
}

let ticking = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const now = Date.now();
    for (const [id, g] of Object.entries(db.giveaways))
      if (!g.ended && g.ends <= now) await drawGiveaway(id).catch(console.error);
    for (const [uid, l] of Object.entries(db.loas))
      if (l.approved && l.ends <= now) await endLoa(uid).catch(console.error);
    if (db.adSchedule.next <= now && env.AD_CHANNEL_ID) {
      const ad = Object.values(db.ads).find(a => a.status === 'approved');
      if (ad) {
        await (await channel(env.AD_CHANNEL_ID)).send(v2(ad.title, ad.text));
        ad.status = 'posted';
        db.adSchedule = { next: now + AD_INTERVAL, pushed: 0 };
        save();
      }
    }
  } catch (e) { console.error(e); }
  ticking = false;
}

// ---------- startup ----------
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers], allowedMentions: { parse: [] } });

client.once('clientReady', async () => {
  try {
    await new REST().setToken(env.DISCORD_TOKEN)
      .put(Routes.applicationGuildCommands(client.user.id, env.GUILD_ID), { body: commands });
    console.log(`Registered ${commands.length} slash commands.`);
  } catch (e) {
    console.error('COMMANDS NOT REGISTERED. Check GUILD_ID and that the bot was invited with the applications.commands scope.', e.message);
  }
  console.log(`Palm Customs bot online as ${client.user.tag}`);
  setInterval(tick, 30000);
});

client.on('guildMemberAdd', async (member) => {
  if (member.guild.id !== env.GUILD_ID || member.user.bot) return;
  const buttonsRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('members').setLabel(String(member.guild.memberCount))
      .setEmoji({ id: '1587968637933715496' }).setStyle(ButtonStyle.Secondary).setDisabled(true));
  if (db.dashboardUrl) buttonsRow.addComponents(
    new ButtonBuilder().setLabel('Dashboard').setStyle(ButtonStyle.Link).setURL(db.dashboardUrl));
  buttonsRow.addComponents(new ButtonBuilder().setLabel('Portal').setStyle(ButtonStyle.Link)
    .setURL('https://discord.com/channels/1587936517823791264/1587942433122033798'));
  await logTo(WELCOME_CHANNEL, {
    components: [
      new TextDisplayBuilder().setContent(`> **Hey <@${member.id}>, welcome to Palm Customs! Let us know if you need any help getting started. Crafted Just For You.**`),
      buttonsRow,
    ],
    flags: V2,
    allowedMentions: { users: [member.id] },
  });
});

client.on('interactionCreate', async (i) => {
  try {
    if (!i.inCachedGuild() || i.guildId !== env.GUILD_ID) return;
    if (i.customId?.startsWith('dash:')) return await dash.handle(i);
    if (i.customId?.startsWith('app:')) return await careers.handle(i);
    if (i.isButton()) return await onButton(i);
    if (!i.isChatInputCommand()) return;
    const name = i.commandName;
    if (managerOnly.includes(name) && !isManager(i.member)) return await say(i, 'No permission', 'Managers only.');
    if (staffOnly.includes(name) && !isStaff(i.member)) return await say(i, 'No permission', 'Staff only.');
    await handlers[name](i);
  } catch (e) {
    console.error(e);
    const msg = { components: [panel('Error', 'Something went wrong. Check the bot console.')], flags: V2 | MessageFlags.Ephemeral };
    if (i.isRepliable()) await (i.deferred || i.replied ? i.followUp(msg) : i.reply(msg)).catch(() => {});
  }
});

const missing = ['DISCORD_TOKEN', 'GUILD_ID'].filter(k => !env[k]);
if (missing.length) {
  console.error(`Fill in these values in .env: ${missing.join(', ')}`);
  process.exit(1);
}
client.login(env.DISCORD_TOKEN).catch((e) => {
  console.error('LOGIN FAILED:', e.message);
  if (/disallowed intents/i.test(e.message)) console.error('Turn on Server Members Intent in the Developer Portal under Bot.');
  process.exit(1);
});
