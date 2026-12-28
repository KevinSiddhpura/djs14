import "./env";
import { ButtonStyle, GatewayIntentBits } from "discord.js";
import type { PaginationButtonConfig, Settings } from "./types";

const problems: string[] = [];

/** The value of a setting, or undefined when it is missing or empty. */
const read = (name: string): string | undefined => process.env[name]?.trim() || undefined;

/** Comma-separated values. An empty setting is an empty list, a missing one is the default. */
function list(name: string, defaults: string[] = []): string[] {
    const value = process.env[name];
    if (value === undefined) return defaults;
    return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function oneOf<T extends string>(name: string, choices: readonly T[], fallback: T): T {
    const value = read(name);
    if (value === undefined) return fallback;

    const choice = choices.find((item) => item.toLowerCase() === value.toLowerCase());
    if (!choice) problems.push(`${name} must be one of ${choices.join(", ")}.`);
    return choice ?? fallback;
}

const bool = (name: string, fallback: boolean): boolean =>
    oneOf(name, ["true", "false"], fallback ? "true" : "false") === "true";

function wholeNumber(name: string, fallback: number): number {
    const value = read(name);
    if (value === undefined) return fallback;

    const number = Number(value);
    if (Number.isSafeInteger(number) && number >= 1) return number;
    problems.push(`${name} must be a whole number of 1 or more.`);
    return fallback;
}

function intents(name: string, defaults: string[]): GatewayIntentBits[] {
    return list(name, defaults).flatMap((intent) => {
        const bit = GatewayIntentBits[intent as keyof typeof GatewayIntentBits];
        if (typeof bit === "number") return bit;
        problems.push(`${name} has an unknown intent: ${intent}.`);
        return [];
    });
}

const BUTTON_STYLES = ["Primary", "Secondary", "Success", "Danger"] as const;

function pageButton(position: string, emoji: string, style: (typeof BUTTON_STYLES)[number]): PaginationButtonConfig {
    const name = `PAGINATION_${position}`;
    return {
        emoji: read(`${name}_EMOJI`) ?? emoji,
        style: ButtonStyle[oneOf(`${name}_STYLE`, BUTTON_STYLES, style)],
        label: read(`${name}_LABEL`),
        showButton: bool(`${name}_SHOW`, true),
    };
}

/** Everything that can be set in .env. See example.env for what each setting does. */
const settings: Settings = {
    dev_guild: read("DEV_GUILD") ?? "",
    devs: list("DEVS"),
    clientIntents: intents("CLIENT_INTENTS", ["Guilds", "GuildMessages", "MessageContent"]),
    commandRegistration: {
        scope: oneOf("COMMAND_SCOPE", ["auto", "guild", "global"], "auto"),
    },
    prefixes: list("PREFIXES", ["!"]),
    paginationButtons: {
        toFirst: pageButton("FIRST", "⏮️", "Primary"),
        toPrevious: pageButton("PREVIOUS", "⬅️", "Secondary"),
        toNext: pageButton("NEXT", "➡️", "Secondary"),
        toLast: pageButton("LAST", "⏭️", "Primary"),
    },
    backup: {
        automatic: bool("BACKUP_AUTOMATIC", true),
        intervalHours: wholeNumber("BACKUP_INTERVAL_HOURS", 24),
        keep: wholeNumber("BACKUP_KEEP", 7),
        folder: read("BACKUP_FOLDER") ?? "backup",
    },
};

if (problems.length) throw new Error(`Fix these settings in .env:\n- ${problems.join("\n- ")}`);

export default settings;
