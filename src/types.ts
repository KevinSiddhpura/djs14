import type { ButtonStyle, Client, GatewayIntentBits } from "discord.js";
import type AddonHandler from "./handlers/addon";

declare module "discord.js" {
    interface Client<Ready extends boolean = boolean> {
        /** Set once the client is ready. */
        addonHandler?: AddonHandler;
    }
}

export interface PaginationButtonConfig {
    emoji: string;
    style: Exclude<ButtonStyle, ButtonStyle.Link | ButtonStyle.Premium>;
    label?: string;
    showButton: boolean;
}

export interface BotConfig {
    /** Guild ID used for guild-scoped command registration. */
    dev_guild: string;
    /** User IDs allowed to run dev-only commands. */
    devs: string[];
    clientIntents: GatewayIntentBits[];
    commandRegistration: {
        scope: "auto" | "guild" | "global";
    };
    prefixes: string[];
    paginationButtons: Record<"toFirst" | "toPrevious" | "toNext" | "toLast", PaginationButtonConfig>;
}

/** Everything read from .env, except the token and the log settings. */
export interface Settings extends BotConfig {
    backup: {
        automatic: boolean;
        intervalHours: number;
        /** How many automatic backups to keep. */
        keep: number;
        folder: string;
    };
}

/** Shape of the default export of every file in src/events/<eventName>/. */
export interface BotEvent {
    once?: boolean;
    run: (client: Client<true>, ...args: any[]) => unknown;
}
