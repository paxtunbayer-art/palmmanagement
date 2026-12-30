const fs = require('fs');
const path = require('path');
const {
  ContainerBuilder, TextDisplayBuilder, FileBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, LabelBuilder, TextInputBuilder, TextInputStyle, StringSelectMenuBuilder,
  FileUploadBuilder, MessageFlags,
} = require('discord.js');

const CAREER_CHANNEL = '1587943121629487265';
const REVIEW_CHANNEL = '1587968974480740422';
const RESULTS_CHANNEL = '1587943226378166322';
const FIELDS = ['Liveries', 'Clothing', 'Logo', 'GFX', 'Bot Development'];
const V2 = MessageFlags.IsComponentsV2;

const box = (t) => new ContainerBuilder().setAccentColor(0xc9ad76)
  .addTextDisplayComponents(new TextDisplayBuilder().setContent(t));
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const btn = (id, label, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);

module.exports = ({ db, save, newId, isManager, page }) => {
  db.apps ||= {};
  const pendingFor = (user) => Object.values(db.apps).some(a => a.user === user && a.status === 'pending');

  const DEFAULT_TEXT = 'Welcome to **Palm Customs** careers. We are looking for talented people to join our **Creative Department**. Every application is reviewed carefully, so take your time.\n\n' +
    '### Requirements:\n- Past experience in designing or development.\n- Professionalism and activity.\n- 13 years of age minimum.';
  db.career = { open: true, text: DEFAULT_TEXT, messageId: null, ...db.career };
  const CLOSED = 'Applications are currently closed. Please check back later.';

  const panelMessage = () => {
    // Uses assets/application.png if you add one, otherwise the dashboard banner.
    const banner = fs.existsSync(path.join(__dirname, 'assets', 'application.png')) ? 'application.png' : 'dashboard.png';
    const { open, text } = db.career;
    return {
      ...page(banner, [`## Careers\n${text}\n\n**Status:** ${open ? '🟢 Open' : '🔴 Closed'}\n${open ? 'Select the button below to open the application.' : CLOSED}`],
        [row(btn('app:start', 'Designer Application', ButtonStyle.Secondary).setDisabled(!open))]),
      flags: V2,
    };
  };

  const current = async (client) => {
    const channel = await client.channels.fetch(CAREER_CHANNEL);
    const msg = db.career.messageId ? await channel.messages.fetch(db.career.messageId).catch(() => null) : null;
    return { channel, msg };
  };

  // Posts a new panel.
  async function post(client) {
    const { channel } = await current(client);
    db.career.messageId = (await channel.send(panelMessage())).id;
    save();
  }

  // Updates the existing panel. Returns false if there is none.
  async function refresh(client) {
    save();
    const { msg } = await current(client);
    if (msg) await msg.edit({ ...panelMessage(), attachments: [] });
    return Boolean(msg);
  }

  const editForm = () => new ModalBuilder().setCustomId('app:edit').setTitle('Edit Careers Panel').addLabelComponents(
    new LabelBuilder().setLabel('Panel text').setTextInputComponent(new TextInputBuilder()
      .setCustomId('text').setStyle(TextInputStyle.Paragraph).setMaxLength(3000).setValue(db.career.text)));

  const form = () => {
    const label = (text) => new LabelBuilder().setLabel(text);
    const input = (id, style, max, required = true) =>
      new TextInputBuilder().setCustomId(id).setStyle(style).setMaxLength(max).setRequired(required);
    return new ModalBuilder().setCustomId('app:submit').setTitle('Designer Application').addLabelComponents(
      label('What fields would you like to apply for?').setStringSelectMenuComponent(
        new StringSelectMenuBuilder().setCustomId('fields').setPlaceholder('Select your fields')
          .setMinValues(1).setMaxValues(FIELDS.length).addOptions(FIELDS.map(f => ({ label: f, value: f })))),
      label('What is your past experience?').setTextInputComponent(input('experience', TextInputStyle.Paragraph, 1400)),
      label('Why do you want to work at Palm Customs?').setTextInputComponent(input('why', TextInputStyle.Paragraph, 1400)),
      label('Portfolio Link (optional)').setTextInputComponent(input('link', TextInputStyle.Short, 300, false)),
      label('Portfolio Files (optional)').setFileUploadComponent(
        new FileUploadBuilder().setCustomId('files').setRequired(false).setMinValues(0).setMaxValues(10)));
  };

  async function submit(i) {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const reply = (t) => i.editReply({ components: [box(t)], flags: V2 });
    if (!db.career.open) return reply(CLOSED);
    if (pendingFor(i.user.id)) return reply('You already have an application under review.');
    const id = newId();
    const get = (n) => i.fields.getTextInputValue(n);
    const app = { user: i.user.id, status: 'pending' };
    db.apps[id] = app;
    save();
    const uploads = [...(i.fields.getUploadedFiles('files')?.values() || [])];
    let review, sent;
    try {
      review = await i.client.channels.fetch(REVIEW_CHANNEL);
      sent = await review.send({
        components: [box(`## Designer Application #${id}\nApplicant: <@${i.user.id}>\n\n` +
          `**Fields:** ${i.fields.getStringSelectValues('fields').join(', ')}\n\n` +
          `**What is your past experience?**\n${get('experience')}\n\n` +
          `**Why do you want to work at Palm Customs?**\n${get('why')}\n\n` +
          `**Portfolio Link:** ${get('link') || 'None'}\n**Portfolio Files:** ${uploads.length || 'None'}`)
          .addActionRowComponents(row(btn(`app:accept:${id}`, 'Accept', ButtonStyle.Success), btn(`app:deny:${id}`, 'Deny', ButtonStyle.Danger)))],
        flags: V2,
      });
    } catch (e) {
      delete db.apps[id];
      save();
      console.error(e);
      return reply('Your application could not be sent. Please contact support.');
    }
    // Each file is sent on its own so one large file doesn't block the rest.
    for (const [n, file] of uploads.entries()) {
      const name = `app${id}_${n + 1}${path.extname(file.name).replace(/[^.\w]/g, '')}`;
      try {
        await sent.reply({ components: [new FileBuilder().setURL(`attachment://${name}`)], files: [{ attachment: file.url, name }], flags: V2 });
      } catch {
        await sent.reply({ components: [new TextDisplayBuilder().setContent(`File too large to copy, open it soon: ${file.url}`)], flags: V2 }).catch(console.error);
      }
    }
    return reply('Your application has been submitted. Results are posted once it has been reviewed.');
  }

  async function handle(i) {
    const [, action, id] = i.customId.split(':');
    if (action === 'start') {
      if (!db.career.open) return i.reply({ components: [box(CLOSED)], flags: V2 | MessageFlags.Ephemeral });
      if (pendingFor(i.user.id)) return i.reply({ components: [box('You already have an application under review.')], flags: V2 | MessageFlags.Ephemeral });
      return i.showModal(form());
    }
    if (action === 'submit') return submit(i);

    const hidden = (t) => ({ components: [box(t)], flags: V2 | MessageFlags.Ephemeral });
    if (!isManager(i.member)) return i.reply(hidden('Managers only.'));
    if (action === 'edit') {
      db.career.text = i.fields.getTextInputValue('text');
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const found = await refresh(i.client);
      return i.editReply({ components: [box(found ? 'Careers panel updated.' : 'Saved. Run /careers post to show it.')], flags: V2 });
    }
    const app = db.apps[id];
    if (!app || app.status !== 'pending') return i.reply(hidden('This application was already handled.'));
    const yes = action === 'accept';
    app.status = yes ? 'accepted' : 'denied';
    await i.deferUpdate();
    try {
      const body = yes
        ? `## Application Accepted\nCongratulations <@${app.user}>! Your designer application has been **accepted**. Welcome to the Palm Customs Creative Department. A member of our team will reach out with your next steps.`
        : `## Application Denied\nHello <@${app.user}>, thank you for your interest in Palm Customs. After review, your designer application has been **denied**. You are welcome to build up your portfolio and apply again in the future.`;
      await (await i.client.channels.fetch(RESULTS_CHANNEL)).send({
        ...page(yes ? 'accepted.png' : 'denied.png', [body]),
        flags: V2,
        allowedMentions: { users: [app.user] },
      });
    } catch (e) {
      app.status = 'pending';
      console.error(e);
      return i.followUp(hidden('I could not post in the results channel. Check my permissions and try again.'));
    }
    save();
    const answers = i.message.components[0].components[0].content;
    return i.editReply({ components: [box(`${answers}\n\n**${yes ? 'Accepted' : 'Denied'}** by <@${i.user.id}>`)], flags: V2 });
  }

  return { post, refresh, editForm, handle };
};
