# Djs14

A Discord bot template in TypeScript, built on [discord.js](https://discord.js.org) v14.

## Features
- Slash, prefix, user and message commands, with autocomplete and one place for permission checks.
- Short builders for Components V2 layouts, overflow menus, collapsibles and every modal input.
- Addons you can turn on, turn off and reload from Discord.
- Commands that work in servers, in DMs or as a user-installed app.
- SQLite storage.

## Getting started
You need Node.js 24 or newer, and a bot from the [Discord Developer Portal](https://discord.com/developers/applications).

1. Clone the repository and install the dependencies:
```
git clone https://github.com/KevinSiddhpura/djs14.git
cd djs14
npm ci
```
2. Copy `example.env` to `.env` and set `DISCORD_TOKEN`. Never commit or share this file.
3. Copy `src/example.config.ts` to `src/config.ts` and set your own values.
4. In the Developer Portal, under Bot, turn on **Message Content Intent**. If you don't need prefix commands, remove `GuildMessages` and `MessageContent` from `clientIntents` instead.
5. Build and start the bot:
```
npm run build
npm start
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the TypeScript source, restarts on changes and registers commands in `dev_guild` only. |
| `npm run build` | Compiles `src` and `addons` into `dist`. Run it again after every change before `npm start`. |
| `npm run reset-cmds` | Starts the built bot and clears its registered commands. |
| `npm run typecheck` | Checks types, including the templates and tests. |
| `npm test` | Runs the tests against a small local stand-in for Discord. No token needed. |

## Configuration
Set these in `src/config.ts`:

| Setting | Purpose |
| --- | --- |
| `dev_guild` | Server ID for `npm run dev` and for the `guild` scope. |
| `devs` | User IDs that can run dev-only commands and skip `adminOnly`. |
| `clientIntents` | Gateway intents. Keep this list short. |
| `commandRegistration.scope` | `auto` and `global` register commands everywhere, `guild` only in `dev_guild`. |
| `prefixes` | Prefixes for commands that define `runLegacy`. |
| `paginationButtons` | Emoji, style and visibility of the page buttons. |

Set `LOG_LEVEL` in `.env` to `error`, `warn`, `info` or `debug`.

## Included commands
| Command | Who can use it |
| --- | --- |
| `/help`, `/ping`, `/ui`, `/feedback`, User Snapshot, Message Snapshot | Everyone, also in DMs |
| `/server` | Everyone in a server |
| `/addon` | Administrators |
| `/eval` | Users listed in `devs` |
| `/moderation` (moderator addon) | See below |

`/moderation` checks each action separately:

| Action | Permission needed |
| --- | --- |
| `timeout`, `history` | Moderate Members |
| `kick` | Kick Members |
| `ban`, `tempban` | Ban Members |

## Writing commands
Files in `src/commands` load on their own. Start from a file in `templates`.

```ts
import { InteractionContextType, PermissionFlagsBits } from "discord.js";
import Command from "../../../handlers/command";

new Command({
    name: "announce",
    category: "General",
    description: "Post an announcement.",
    contexts: [InteractionContextType.Guild],
    defaultMemberPermissions: PermissionFlagsBits.ManageGuild,
    descriptionLocalizations: { de: "Eine Ankündigung posten." },
    runSlash: async (client, interaction) => {
        await interaction.reply("Hello!");
    },
});
```

- `contexts` sets where a command shows up, and `integrationTypes` sets whether servers, users or both can install it. Spread `USABLE_ANYWHERE` from `src/lib/utils/contexts` for commands that work everywhere. Discord ignores both for commands registered in a single server, so test them with the `global` scope.
- To let users install the app, turn on **User Install** under Installation in the Developer Portal.
- `adminOnly`, `devOnly`, `allowedRoles` and `allowedChannels` are checked by the bot on every use.
- `defaultMemberPermissions` is applied by Discord, and server admins can change it. Prefix commands check it in the bot.
- When a command throws, the error is logged and the user gets a short reply.

### Buttons, menus and forms
Register a handler for a custom ID, or for every ID that starts with a prefix:

```ts
import componentHandler from "../../../handlers/interactions/componentHandler";
import modalHandler from "../../../handlers/interactions/modalHandler";

componentHandler.registerPrefix("poll:vote:", async (client, interaction) => {
    const option = interaction.customId.split(":").at(-1);
    await interaction.reply(`You voted for ${option}.`);
});

modalHandler.register("report", async (client, interaction) => {
    const files = interaction.fields.getUploadedFiles("proof");
    await interaction.reply(`Received ${files?.size ?? 0} files.`);
});
```

## Builders
Import them from `src/lib/builders`.

### Containers (Components V2)
```ts
const container = new CreateContainer({ color: Colors.Blurple })
    .section({
        text: ["## Weekly report", "Everything looks good."],
        accessory: CreateComponents.overflowMenu([
            { items: [{ customId: "report:refresh", label: "Refresh" }, { customId: "report:delete", label: "Delete", danger: true }] },
        ]),
    })
    .separator()
    .collapsible([{ label: "Details", content: "Hidden until opened" }])
    .row([CreateComponents.button({ customId: "report:share", label: "Share" })]);

await new CreateMessage({ components: [container] }).send(interaction);
```

- `CreateMessage` turns on Components V2 when it finds a container or an overflow menu. Discord doesn't allow `content` or `embeds` in those messages.
- Mentions in containers don't ping anyone unless you set `allowedMentions`.
- Limits are 40 components and 4,000 characters of text per message.

### Embeds
```ts
await new CreateMessage({
    content: "Example response",
    embeds: [{ title: "Hello", description: "Plain objects and CreateEmbed both work." }],
    components: [[CreateComponents.button({ customId: "example:click", label: "Click me" })]],
    ephemeral: true,
}).send(interaction);
```

`send()` replies, follows up or sends, depending on the target. Use `build()` to get a payload for `update()` or `editReply()`.

### Modals
```ts
await new CreateModal("report", "Report a problem")
    .radioGroup({
        customId: "kind",
        label: "Kind",
        options: [{ label: "Bug", value: "bug" }, { label: "Spam", value: "spam" }],
    })
    .textInput({ customId: "details", label: "Details", style: TextInputStyle.Paragraph })
    .fileUpload({ customId: "proof", label: "Screenshots", required: false, fileTypes: ["image"] })
    .show(interaction);
```

`text`, `stringMenu`, `userMenu`, `roleMenu`, `channelMenu`, `mentionableMenu`, `checkboxGroup`, `checkbox` and `colorPicker` work the same way. A modal has room for five parts.

### Pagination
```ts
await new Pagination(interaction, [{ content: "Page 1" }, { content: "Page 2" }]).paginate();
```

Pages take the same options as `CreateMessage`.

## Addons
Put `.ts` or `.js` files in `addons`, starting from `templates/addon.ts`. Settings are saved in `data/addons/<name>.config.js`.

Use `/addon` to enable, disable or reload an addon. **Reload all** in its menu also picks up new and deleted files. When you run the built bot, run `npm run build` first.

## Moving from v3
**Setup**
- Use Node.js 24 or newer, and run `npm run build` before `npm start`.
- Rename `src/config.js` to `src/config.ts`, or keep the `.js` file. Both work.
- Your databases and addon settings in `data` keep working.

**Code**
- Internal modules use default exports. In a CommonJS addon, change `const Addon = require("../src/lib/utils/addonBase")` to `const { default: Addon } = require("../src/lib/utils/addonBase")`. The same goes for `Command`, `Database` and `Utils`. The builders are still named exports.
- `src/utils/utils` is gone. Use `src/lib/utils`.
- An addon's `getCommands()` must return `AddonCommand` objects, not plain objects.
- `CreateMessage` objects can't be passed straight to discord.js. Use `.send(target)` or `.build()`.
- `new Pagination(target, pages)` takes the interaction or message to answer, and sends the first page itself.

**Behavior**
- `/moderation` is no longer limited to administrators. See the permissions table above.
- `/addon` has a `name` option instead of the Jump button.
- `/eval` answers are only visible to the developer who ran it.

## Resources
- [discord.js guide](https://discordjs.guide)
- [discord.js documentation](https://discord.js.org/docs/packages/discord.js/14.29.0)
- [Discord component reference](https://docs.discord.com/developers/components/reference)
- [better-sqlite3 documentation](https://github.com/WiseLibs/better-sqlite3/blob/HEAD/docs/api.md)

## Acknowledgments
This project is a continuous effort. I will appreciate your feedbacks.
