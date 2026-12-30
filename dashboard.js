const path = require('path');
const {
  ContainerBuilder, TextDisplayBuilder, MediaGalleryBuilder, SeparatorBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle,
  ChannelType, PermissionFlagsBits: P, MessageFlags,
} = require('discord.js');

const PRICING = 'https://discord.com/channels/1587936517823791264/1587941885362839765';
const STORE = 'https://discord.com/channels/1587936517823791264/1587942401740116129';
const V2 = MessageFlags.IsComponentsV2;
const TICKET_PING = '1587938675583361247'; // role (or user) pinged on new tickets
const HIDDEN = V2 | MessageFlags.Ephemeral;

const text = (t) => new TextDisplayBuilder().setContent(t);
const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const link = (label, url) => new ButtonBuilder().setLabel(label).setURL(url).setStyle(ButtonStyle.Link);
const row = (...c) => new ActionRowBuilder().addComponents(...c);

// Builds a banner + body message. Images are sent from the assets folder.
function page(banner, body, rows = [], footer = true) {
  const names = [banner, footer && 'footer.png'].filter(Boolean);
  const gallery = (n) => new MediaGalleryBuilder().addItems({ media: { url: `attachment://${n}` } });
  const c = new ContainerBuilder().setAccentColor(0xc9ad76)
    .addMediaGalleryComponents(gallery(banner))
    .addSeparatorComponents(new SeparatorBuilder());
  body.forEach((t, n) => {
    if (n) c.addSeparatorComponents(new SeparatorBuilder());
    c.addTextDisplayComponents(text(t));
  });
  if (rows.length) c.addActionRowComponents(...rows);
  if (footer) c.addSeparatorComponents(new SeparatorBuilder()).addMediaGalleryComponents(gallery('footer.png'));
  return { components: [c], files: names.map(n => ({ attachment: path.join(__dirname, 'assets', n), name: n })) };
}

const dashboard = () => page('dashboard.png', [
  '## Dashboard\nWelcome to **Palm Customs**, where your ideas are crafted just for you. Our goal is to deliver quality, affordable creations to every client. Alongside orders, we host events and giveaways for the whole community!',
], [
  row(btn('dash:support', 'Contact Support', ButtonStyle.Primary), link('Store', STORE), link('Pricing', PRICING)),
  row(new StringSelectMenuBuilder().setCustomId('dash:index').setPlaceholder('Information Index').addOptions(
    { label: 'Common Questions', value: 'faq' },
    { label: 'Store & Pricing', value: 'store' },
    { label: 'About Us', value: 'about' })),
]);

const FAQ = [
  '## Common Questions\n**Q:** How does the paid advertisement queue work, and how do I claim a spot?\n**A:** Our marketplace channel covers the queue, claiming and estimated dates. Please check there instead of opening a ticket.',
  '**Q:** My designer hasn’t replied. Should I keep pinging them?\n**A:** Please don’t spam ping, as it can get your order closed without a refund. Open a ticket and our team will step in.',
  '**Q:** I can’t claim my package or marketplace item. What now?\n**A:** Make sure your account is verified with Dock, then try again.',
  '**Q:** Can I report someone who should be blacklisted?\n**A:** We only handle reports about things outside our server when Palm Customs is directly involved or a staff member has broken the Terms of Service.',
  '**Q:** Are you hiring designers or support staff?\n**A:** Designer applications are welcome. Apply in <#1587943121629487265>.',
];

module.exports = ({ db, save, newId, env, isStaff, isManager, logTo }) => {
  db.support ||= {};
  const creating = new Set();

  const ticketPage = (t) => ({
    ...page('assistance.png', [
      `## Support Ticket\n${t.ping ? t.ping + '\n' : ''}<@${t.user}> has opened a ticket. Share every detail that will help our team assist you quickly. Please be patient, avoid pinging, and stay respectful.\n\n**Inquiry:** ${t.inquiry}` +
      (t.claimed ? `\n**Claimed by:** <@${t.claimed}>` : '') + (t.escalated ? '\n**Status:** Escalated to management' : ''),
    ], [row(
      btn('dash:claim', t.claimed ? 'Unclaim' : 'Claim').setEmoji({ id: '1587964929300889740' }),
      btn('dash:close', 'Close', ButtonStyle.Danger).setEmoji({ id: '1587965732052930660' }),
      btn('dash:escalate', 'Escalate').setEmoji({ id: '1587965652071620649' }).setDisabled(Boolean(t.escalated)))]),
    flags: V2,
  });

  const note = (i, t) => i.reply({ components: [new ContainerBuilder().addTextDisplayComponents(text(t))], flags: HIDDEN });

  async function open(i) {
    if (creating.has(i.user.id)) return note(i, 'Your ticket is already being created.');
    creating.add(i.user.id);
    try {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const reply = (t) => i.editReply({ components: [new ContainerBuilder().addTextDisplayComponents(text(t))], flags: V2 });
      for (const [id, t] of Object.entries(db.support)) {
        if (t.user !== i.user.id) continue;
        if (await i.guild.channels.fetch(id).catch(() => null)) return await reply(`You already have an open ticket: <#${id}>`);
        delete db.support[id];
      }
      const allow = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles];
      const isRole = i.guild.roles.cache.has(TICKET_PING);
      const pinged = isRole || await i.guild.members.fetch(TICKET_PING).then(() => true, () => false);
      const channel = await i.guild.channels.create({
        name: `ticket-${newId()}`,
        type: ChannelType.GuildText,
        parent: env.TICKET_CATEGORY_ID || null,
        permissionOverwrites: [
          { id: i.guild.roles.everyone.id, deny: [P.ViewChannel] },
          ...[i.user.id, i.client.user.id, env.STAFF_ROLE_ID, env.MANAGER_ROLE_ID, pinged && TICKET_PING].filter(Boolean).map(id => ({ id, allow })),
        ],
      });
      const t = { user: i.user.id, inquiry: i.fields.getTextInputValue('inquiry') };
      if (pinged) t.ping = `<@${isRole ? '&' : ''}${TICKET_PING}>`;
      db.support[channel.id] = t;
      save();
      await channel.send({
        ...ticketPage(t),
        allowedMentions: { users: isRole ? [t.user] : [t.user, TICKET_PING], roles: isRole ? [TICKET_PING] : [] },
      });
      return await reply(`Your ticket is ready: <#${channel.id}>`);
    } finally { creating.delete(i.user.id); }
  }

  async function handle(i) {
    const action = i.customId.split(':')[1];
    if (action === 'support') return i.reply({
      ...page('assistance.png', FAQ, [row(btn('dash:ask', 'I still need help.', ButtonStyle.Danger), btn('dash:cancel', 'Cancel Request'))], false),
      flags: HIDDEN,
    });
    if (action === 'index') {
      const v = i.values[0];
      if (v === 'faq') return i.reply({ ...page('assistance.png', FAQ, [], false), flags: HIDDEN });
      if (v === 'store') return i.reply({
        components: [new ContainerBuilder().addTextDisplayComponents(text('## Store & Pricing')).addActionRowComponents(row(link('Store', STORE), link('Pricing', PRICING)))],
        flags: HIDDEN,
      });
      return note(i, [
        '## About Palm Customs',
        'Palm Customs is a creative studio built around one promise: **Crafted Just For You**. Every project starts with your idea, and our job is to turn it into something that looks and feels like your own.',
        '### What We Create\n- **Liveries** that give your vehicles and teams a recognisable identity.\n- **Clothing** for groups, staff uniforms and personal style.\n- **Logos** that help your community stand out.\n- **GFX** for thumbnails, banners, adverts and showcases.\n- **Bot Development** to help your server run smoothly.',
        '### What We Stand For\n**Quality:** we care about the details, from the first draft to the final delivery.\n**Affordability:** great work should be within reach for communities of every size.\n**Communication:** we want you to feel informed and heard while your order is in progress.\n**Respect:** clients and staff deserve to be treated well.',
        '### More Than Orders\nWe are also a community. Join our events and giveaways, share your ideas and get to know the people behind the designs.',
        '### Get Started\nBrowse the Store and Pricing channels, or press **Contact Support** if you have a question. Think you have what it takes to create with us? Visit <#1587943121629487265>.',
      ].join('\n\n'));
    }
    if (action === 'cancel') return i.update({ components: [new ContainerBuilder().addTextDisplayComponents(text('Support request cancelled.'))], attachments: [], flags: V2 });
    if (action === 'ask') return i.showModal(new ModalBuilder().setCustomId('dash:open').setTitle('Contact Support')
      .addComponents(row(new TextInputBuilder().setCustomId('inquiry').setLabel('What do you need help with?')
        .setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setRequired(true))));
    if (action === 'open') return open(i);

    const t = db.support[i.channelId];
    if (!t) return note(i, 'This ticket is no longer open.');
    const staff = isStaff(i.member) || i.user.id === TICKET_PING || i.member.roles.cache.has(TICKET_PING);

    if (action === 'close' || action === 'confirm') {
      if (!staff && i.user.id !== t.user) return note(i, 'You can’t close this ticket.');
      if (action === 'close') return i.reply({
        components: [new ContainerBuilder().addTextDisplayComponents(text('Close and delete this ticket?'))
          .addActionRowComponents(row(btn('dash:confirm', 'Yes, close it', ButtonStyle.Danger)))],
        flags: HIDDEN,
      });
      delete db.support[i.channelId];
      save();
      await logTo(env.LOG_CHANNEL_ID, {
        components: [new ContainerBuilder().addTextDisplayComponents(text(`## Ticket closed\n**${i.channel.name}**\nOpened by <@${t.user}>\nClosed by <@${i.user.id}>\nInquiry: ${t.inquiry}`))],
        flags: V2,
      });
      await note(i, 'Closing ticket.');
      return i.channel.delete();
    }
    if (!staff) return note(i, 'Staff only.');
    if (action === 'claim') {
      if (t.claimed && t.claimed !== i.user.id && !isManager(i.member)) return note(i, 'Someone else has claimed this ticket.');
      t.claimed = t.claimed ? null : i.user.id;
    } else if (action === 'escalate') {
      if (t.escalated) return note(i, 'Already escalated.');
      t.escalated = true;
      t.claimed = null;
    }
    save();
    await i.update({ ...ticketPage(t), attachments: [] });
    if (action === 'escalate' && env.MANAGER_ROLE_ID) await i.channel.send({
      components: [text(`<@&${env.MANAGER_ROLE_ID}> this ticket needs your attention.`)],
      flags: V2, allowedMentions: { roles: [env.MANAGER_ROLE_ID] },
    });
  }

  return { handle, page, post: () => ({ ...dashboard(), flags: V2 }) };
};
