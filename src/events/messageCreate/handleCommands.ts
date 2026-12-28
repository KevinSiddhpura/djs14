import type { Client, Message } from "discord.js";
import config from "../../settings";
import { findRestriction } from "../../handlers/access";
import { getCommands } from "../../handlers/command";
import { handleRunError } from "../../lib/utils/errors";
import type { BotEvent } from "../../types";

const event: BotEvent = {
    /** Run prefix commands, such as `!ping`. */
    run: async (client: Client<true>, message: Message) => {
        // Ignore messages from bots or outside guilds
        if (message.author.bot || !message.inGuild()) return;

        const prefix = config.prefixes.find((p) => message.content.startsWith(p));
        if (!prefix) return;

        // Extract the command name and find the command object
        const [commandUsed, ...args] = message.content.slice(prefix.length).trim().split(/ +/);
        const name = commandUsed.toLowerCase();
        const commands = getCommands();
        const command = commands.find((c) => c.name === name) ?? commands.find((c) => c.aliases.includes(name));

        // If the command doesn't exist or doesn't support legacy, return
        if (!command?.runLegacy) return;

        try {
            const restriction = findRestriction(command, {
                user: message.author,
                permissions: message.member?.permissions ?? null,
                guild: message.guild,
                member: message.member,
                channelId: message.channelId,
                checkDefaultPermissions: true,
            });
            if (restriction) {
                await message.reply({ content: restriction });
                return;
            }

            await command.runLegacy(client, message, args);
        } catch (error) {
            await handleRunError(message, error);
        }
    },
};

export default event;
