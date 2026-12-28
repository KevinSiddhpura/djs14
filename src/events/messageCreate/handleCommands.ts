import { PermissionFlagsBits, type Client, type Message } from "discord.js";
import config from "../../config";
import type Command from "../../handlers/command";
import { getCommands } from "../../handlers/command";
import Utils from "../../lib/utils";
import logger from "../../lib/utils/logger";
import type { BotEvent } from "../../types";

/** Return the reason the author may not run the command here, or null when they may. */
function findRestriction(command: Command, message: Message<true>): string | null {
    const { author, member, channelId, guild } = message;
    const isDev = config.devs.includes(author.id);

    if (!command.enabled) return "This command is disabled.";
    if (command.devOnly && !isDev) return "This command is only for developers.";

    if (command.adminOnly && !isDev && !member?.permissions.has(PermissionFlagsBits.Administrator)) {
        return "This command is only for administrators.";
    }

    // Prefix commands bypass Discord's own permission check, so apply it here.
    if (command.defaultMemberPermissions && !isDev && !member?.permissions.has(command.defaultMemberPermissions)) {
        return "You do not have permission to use this command.";
    }

    if (command.allowedChannels.length > 0) {
        const isAllowed = command.allowedChannels.some((input) => Utils.findChannel(input, guild)?.id === channelId);
        if (!isAllowed) return "You are not allowed to use this command in this channel.";
    }

    if (command.allowedRoles.length > 0) {
        const isAllowed = command.allowedRoles.some((input) => {
            const role = Utils.findRole(input, guild);
            return role && member?.roles.cache.has(role.id);
        });
        if (!isAllowed) return "You are not allowed to use this command.";
    }

    return null;
}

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
            const restriction = findRestriction(command, message);
            if (restriction) {
                await message.reply({ content: restriction });
                return;
            }

            await command.runLegacy(client, message, args);
        } catch (error) {
            logger.error(error);
        }
    },
};

export default event;
