import { ApplicationCommandType, type Client, type Guild, type GuildBasedChannel, type Role } from "discord.js";
import fs from "node:fs";
import path from "node:path";
import config from "../settings";
import { getCommands, toApplicationCommandData } from "../handlers/command";
import logger from "./utils/logger";
import { isModuleFile } from "./utils/modules";

class Utils {
    static wait(time: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, time));
    }

    static async paste(data: string, site = "https://paste.kwin.in"): Promise<string> {
        if (!data) throw new Error("No data provided");

        const res = await fetch(`${site}/documents`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: data }),
        });
        if (!res.ok) throw new Error(`Paste site responded with ${res.status}`);

        const body = (await res.json()) as { key?: string };
        if (!body?.key) throw new Error("Invalid response from paste site");
        return `${site}/${body.key}`;
    }

    static getFiles(dir: string, foldersOnly = false): string[] {
        return fs
            .readdirSync(dir, { withFileTypes: true })
            .filter((file) => (foldersOnly ? file.isDirectory() : file.isFile()))
            .map((file) => path.join(dir, file.name));
    }

    static getModuleFiles(dir: string): string[] {
        return Utils.getFiles(dir).filter(isModuleFile);
    }

    static requireCommands(): boolean {
        const chatInputFolders = Utils.getFiles(path.join(__dirname, "../commands/chatInput"), true);
        const contextFolders = Utils.getFiles(path.join(__dirname, "../commands/context"), true);

        for (const folder of [...chatInputFolders, ...contextFolders]) {
            for (const file of Utils.getModuleFiles(folder)) require(file);
        }

        return true;
    }

    /** Overwrite the command list in Discord with the commands that are currently loaded. */
    static async registerCommands(client: Client<true>): Promise<boolean> {
        const { dev_guild, commandRegistration } = config;
        const isDevMode = process.argv.includes("--dev");
        const isReset = !isDevMode && process.argv.includes("--reset-cmds");

        try {
            logger.debug("Attempting to refresh commands");

            const useGuildScope = isDevMode || commandRegistration?.scope === "guild";
            if (useGuildScope && !dev_guild) {
                throw new Error("dev_guild is required with --dev or when command registration scope is guild.");
            }

            const commands = getCommands()
                // Prefix-only commands have nothing to run as a slash command.
                .filter((command) => command.type !== ApplicationCommandType.ChatInput || command.runSlash)
                .map((command) => toApplicationCommandData(command, { isGlobal: !useGuildScope }));
            const body = isReset ? [] : commands;
            const registered = useGuildScope
                ? await client.application.commands.set(body, dev_guild)
                : await client.application.commands.set(body);

            logger.info(`Successfully reloaded ${registered.size} ${useGuildScope ? "guild" : "global"} commands`);
            return true;
        } catch (error) {
            logger.error(`Failed to register commands: ${error}`);
            return false;
        }
    }

    static findChannel(input: string, guild: Guild): GuildBasedChannel | undefined {
        return guild.channels.cache.find((channel) => channel.name === input || channel.id === input);
    }

    static findRole(input: string, guild: Guild): Role | undefined {
        return guild.roles.cache.find((role) => role.name === input || role.id === input);
    }

    static capitalize(string: string, allWords = false): string {
        return allWords
            ? string
                  .split(" ")
                  .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
                  .join(" ")
            : string.charAt(0).toUpperCase() + string.slice(1);
    }

    static splitArray<T>(array: T[], perArray: number): T[][] {
        const arrays: T[][] = [];
        for (let i = 0; i < Math.ceil(array.length / perArray); i++) {
            arrays.push(array.slice(i * perArray, (i + 1) * perArray));
        }
        return arrays;
    }
}

export default Utils;
