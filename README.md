# Djs14

## Prerequisites
- Node.js v24+
## Features
- Written in TypeScript.
- Efficient command and event handling tailored for Discord.js v14.
- **Addon System**: Load, enable, disable, and manage plugins dynamically
- **Admin Management**: Addon manager command for admin control
## Included Commands
- Slash: `/help`, `/ping`, `/server`, `/ui`, `/feedback`, `/eval` (dev only)
- Admin: `/addon` (manage addons)
## Builder API
Use the built-in builders from `src/lib/builders`:

```js
import { CreateMessage, CreateEmbed, CreateComponents, CreateModal } from "../src/lib/builders";

const embed = new CreateEmbed()
	.title("Hello")
	.description("Fluent message API")
	.timestamp()
	.build();

await new CreateMessage({
	content: "Example response",
	embeds: [
		embed,
		{ title: "Or plain object embeds", description: "Fast and IDE friendly" }
	],
	components: [[
		CreateComponents.button({ customId: "example:click", label: "Click Me" })
	]],
}).send(interaction);
```

`CreateMessage` supports content, embeds, components, files, allowed mentions, and context-aware sending (`reply`, `followUp`, or `send`).
`CreateComponents` supports button + all select menu builders, and `CreateModal` supports modal creation with Discord's label-component model.

Constructor payload style is fully supported:

```js
new CreateMessage({
	content: "Xyz",
	embeds: [{ title: "Sample" }],
	components: [[CreateComponents.button({ customId: "demo", label: "Demo" })]],
	files: [],
	ephemeral: true,
});
```

Modal example:

```js
const modal = new CreateModal(`feedback:submit:${interaction.user.id}`, "Feedback")
	.textInput({
		customId: "topic",
		label: "Topic",
		style: TextInputStyle.Short,
		minLength: 3,
		maxLength: 80,
	})
	.textInput({
		customId: "details",
		label: "Details",
		style: TextInputStyle.Paragraph,
		minLength: 10,
		maxLength: 1000,
	});

await modal.show(interaction);
```

## Getting Started
1. Clone the repository:
```
git clone https://github.com/KevinSiddhpura/djs14.git
```
2. Navigate to the bot directory and install dependencies:
```
npm ci
```
3. Copy `example.env` to `.env` and set `DISCORD_TOKEN`.
4. Copy `src/example.config.ts` to `src/config.ts` and update values.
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
| `npm test` | Runs the tests. They don't connect to Discord. |

## Configuration
- Store the bot token in a `.env` file.
- Configure bot settings in `src/config.ts`:
- `dev_guild`: guild ID for dev command registration.
- `devs`: developer user IDs for dev-only commands.
- `clientIntents`: keep minimal intents by default.
- `commandRegistration.scope`: `auto`, `guild`, or `global`.

## Addons
Put addons in the `addons` folder as `.ts` or `.js` files. `templates/addon.ts` is a starting point. Use `/addon` to enable, disable or reload them. When running the built bot, run `npm run build` before you reload an addon.

### Moving from v3
- Rename `src/config.js` to `src/config.ts`, or keep the `.js` file. Both work.
- Internal modules now use default exports. In a CommonJS addon, change `const Addon = require("../src/lib/utils/addonBase")` to `const { default: Addon } = require("../src/lib/utils/addonBase")`. The same applies to `Command`, `Database` and `Utils`. The builders are still named exports.
- `src/utils/utils` is gone. Use `src/lib/utils`.
- An addon's `getCommands()` must return `AddonCommand` objects, not plain objects.
- `CreateMessage` objects can no longer be passed straight to discord.js. Use `.send(target)` or `.build()`.

## Resources
- [Discord.js Guide](https://discordjs.guide/#before-you-begin)
- [Discord.js Documentation](https://discord.js.org/docs/packages/discord.js/main)
- [Better-Sqlite3 Documentation](https://github.com/WiseLibs/better-sqlite3/blob/HEAD/docs/api.md)

## Acknowledgments
This project is a continuous effort. I will appreciate your feedbacks.
