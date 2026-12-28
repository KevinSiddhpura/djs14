import { PermissionFlagsBits, type Guild, type GuildMember, type PermissionsBitField, type User } from "discord.js";
import config from "../settings";
import Utils from "../lib/utils";
import type Command from "./command";

export interface CommandUse {
    user: User;
    /** Null outside servers. */
    permissions: Readonly<PermissionsBitField> | null;
    guild: Guild | null;
    member: GuildMember | null;
    channelId: string | null;
    /** Prefix commands skip Discord's own check of defaultMemberPermissions. */
    checkDefaultPermissions?: boolean;
}

export const isDeveloper = (userId: string): boolean => config.devs.includes(userId);

/** Return the reason the command can't be used here, or null when it can. */
export function findRestriction(command: Command, use: CommandUse): string | null {
    const { guild, member, permissions, channelId } = use;
    const isDev = isDeveloper(use.user.id);

    if (!command.enabled) return "This command is disabled.";
    if (command.devOnly && !isDev) return "This command is only for developers.";

    if (command.adminOnly && !isDev && !permissions?.has(PermissionFlagsBits.Administrator)) {
        return "This command is only for administrators.";
    }

    if (
        use.checkDefaultPermissions &&
        command.defaultMemberPermissions &&
        !isDev &&
        !permissions?.has(command.defaultMemberPermissions)
    ) {
        return "You do not have permission to use this command.";
    }

    if (command.allowedChannels.length > 0) {
        const isAllowed = guild && command.allowedChannels.some((input) => Utils.findChannel(input, guild)?.id === channelId);
        if (!isAllowed) {
            return `This command can only be used in the following channels: ${command.allowedChannels.join(", ")}`;
        }
    }

    if (command.allowedRoles.length > 0) {
        const isAllowed = guild && command.allowedRoles.some((input) => {
            const role = Utils.findRole(input, guild);
            return role && member?.roles.cache.has(role.id);
        });
        if (!isAllowed) {
            return `This command can only be used by the following roles: ${command.allowedRoles.join(", ")}`;
        }
    }

    return null;
}
