# Palm Customs Bot

1. Install Node.js 18 or newer.
2. In the Discord Developer Portal, create an application, add a bot, and copy its token.
3. Invite it with the `bot` and `applications.commands` scopes and these permissions: View Channels, Send Messages, Embed Links, Read Message History, Manage Roles, Manage Channels, Attach Files.
4. In the Developer Portal, under Bot, turn on **Server Members Intent**. Then fill in `.env`. Turn on Developer Mode in Discord to copy IDs.
5. Run `npm install`, then `npm start`.

Keep the bot's role above any role it gives out. Keep the log and QC channels private to managers.
Data is saved in `data.json`, so back it up and use a host with permanent storage.
Never share your `.env` file or token.

Run `/dashboard` in the channel where the dashboard should appear. Never upload `.env` or `data.json` to GitHub.

Run `/dashboard` first (the welcome button links to it), then `/careers`. Add `assets/application.png` for your own careers banner.
