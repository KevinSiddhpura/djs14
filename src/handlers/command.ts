import {
    ApplicationCommandType,
    Collection,
    type ApplicationCommandDataResolvable,
    type ApplicationCommandOptionData,
    type AutocompleteInteraction,
    type ChatInputCommandInteraction,
    type Client,
    type Message,
    type MessageContextMenuCommandInteraction,
    type PermissionResolvable,
    type UserContextMenuCommandInteraction,
} from "discord.js";
import logger from "../lib/utils/logger";

type CommandType = ApplicationCommandType.ChatInput | ApplicationCommandType.User | ApplicationCommandType.Message;

export interface CommandOptions {
    name: string;
    category: string;
    /** Required for chat input commands. */
    description?: string;
    enabled?: boolean;
    type?: CommandType;
    aliases?: string[];
    devOnly?: boolean;
    adminOnly?: boolean;
    /** Role names or IDs. */
    allowedRoles?: string[];
    /** Channel names or IDs. */
    allowedChannels?: string[];
    /**
     * Permissions a member needs to see and use the command in Discord.
     * Server admins can override this in Server Settings > Integrations.
     */
    defaultMemberPermissions?: PermissionResolvable | null;
    options?: ApplicationCommandOptionData[];

    runSlash?: (client: Client<true>, interaction: ChatInputCommandInteraction) => unknown;
    runAutocomplete?: (client: Client<true>, interaction: AutocompleteInteraction) => unknown;
    runLegacy?: (client: Client<true>, message: Message<true>, args: string[]) => unknown;
    runContextMessage?: (client: Client<true>, interaction: MessageContextMenuCommandInteraction) => unknown;
    runContextUser?: (client: Client<true>, interaction: UserContextMenuCommandInteraction) => unknown;
}

const commands = new Collection<string, Command>();

function findProblem(options: CommandOptions, type: CommandType): string | null {
    const { name, category, description } = options;

    if (!name) return "Missing command name.";
    if (commands.has(name)) return `Duplicate command name: ${name}`;
    if (!category) return `Missing command category for ${name}`;

    if (type === ApplicationCommandType.ChatInput) {
        if (!description) return `Missing description for chat input command: ${name}`;
        if (!options.runSlash && !options.runLegacy) return `Missing run function for chat input command: ${name}`;
    }

    if (type === ApplicationCommandType.Message && !options.runContextMessage) {
        return `Missing run function for message context command: ${name}`;
    }

    if (type === ApplicationCommandType.User && !options.runContextUser) {
        return `Missing run function for user context command: ${name}`;
    }

    return null;
}

/** Creating a command registers it. Invalid commands are logged and skipped. */
class Command {
    readonly name: string;
    readonly category: string;
    readonly description?: string;
    readonly enabled: boolean;
    readonly type: CommandType;
    readonly aliases: string[];
    readonly devOnly: boolean;
    readonly adminOnly: boolean;
    readonly allowedRoles: string[];
    readonly allowedChannels: string[];
    readonly defaultMemberPermissions?: PermissionResolvable | null;
    readonly options: ApplicationCommandOptionData[];

    readonly runSlash?: CommandOptions["runSlash"];
    readonly runAutocomplete?: CommandOptions["runAutocomplete"];
    readonly runLegacy?: CommandOptions["runLegacy"];
    readonly runContextMessage?: CommandOptions["runContextMessage"];
    readonly runContextUser?: CommandOptions["runContextUser"];

    /** Name of the addon that owns this command, if any. */
    addon?: string;

    constructor(options: CommandOptions) {
        const type = options.type ?? ApplicationCommandType.ChatInput;

        this.name = options.name;
        this.category = options.category;
        this.description = options.description;
        this.enabled = options.enabled ?? true;
        this.type = type;
        this.aliases = options.aliases ?? [];
        this.devOnly = options.devOnly ?? false;
        this.adminOnly = options.adminOnly ?? false;
        this.allowedRoles = options.allowedRoles ?? [];
        this.allowedChannels = options.allowedChannels ?? [];
        this.defaultMemberPermissions = options.defaultMemberPermissions;
        this.options = options.options ?? [];

        if (type === ApplicationCommandType.ChatInput) {
            this.runSlash = options.runSlash;
            this.runLegacy = options.runLegacy;
            this.runAutocomplete = options.runAutocomplete;
        } else if (type === ApplicationCommandType.Message) {
            this.runContextMessage = options.runContextMessage;
        } else {
            this.runContextUser = options.runContextUser;
        }

        const problem = findProblem(options, type);
        if (problem) {
            logger.error(problem);
            return;
        }

        commands.set(this.name, this);
    }
}

/** Only the fields Discord knows about, in the shape discord.js expects. */
export function toApplicationCommandData(command: Command): ApplicationCommandDataResolvable {
    const { name, defaultMemberPermissions } = command;
    const permissions = defaultMemberPermissions === undefined ? {} : { defaultMemberPermissions };

    if (command.type !== ApplicationCommandType.ChatInput) {
        return { name, type: command.type, ...permissions };
    }

    return {
        name,
        type: command.type,
        description: command.description ?? "",
        options: command.options,
        ...permissions,
    };
}

export const getCommands = (): Command[] => [...commands.values()];
export const getCollection = (): Collection<string, Command> => commands;

export default Command;
