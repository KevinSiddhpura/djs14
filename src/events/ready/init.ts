import type { Client } from "discord.js";
import AddonHandler from "../../handlers/addon";
import { startAutomaticBackups } from "../../handlers/backup";
import Utils from "../../lib/utils";
import logger from "../../lib/utils/logger";
import type { BotEvent } from "../../types";

const event: BotEvent = {
    once: true,

    run: async (client: Client<true>) => {
        logger.info(`Logged in as ${client.user.username}!`);

        // Initialize addon system once the client is ready.
        if (!client.addonHandler) {
            const addonHandler = new AddonHandler(client);
            client.addonHandler = addonHandler;

            if (await addonHandler.initialize()) {
                await addonHandler.loadAddons();

                // Enable addons that are marked enabled in persisted config.
                for (const [name, metadata] of addonHandler.getAllAddons()) {
                    if (metadata.enabled) await addonHandler.enableAddon(name);
                }
            } else {
                logger.error("Addon system failed to initialize.");
            }
        }

        // After the addons, so that the first backup includes their databases.
        startAutomaticBackups();

        const didRegister = await Utils.registerCommands(client);
        if (!didRegister) {
            logger.error("Command registration failed. Review logs above for details.");
        }
    },
};

export default event;
