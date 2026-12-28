import { ButtonStyle, GatewayIntentBits } from "discord.js";
import type { BotConfig } from "./types";

const config: BotConfig = {
    dev_guild: "",
    devs: [""],

    // Keep intents minimal by default. Add privileged intents only if needed.
    clientIntents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
    ],

    // Command registration mode: "auto" | "guild" | "global"
    commandRegistration: {
        scope: "auto",
    },

    prefixes: ["!"],

    paginationButtons: {
        toFirst: {
            emoji: "⏮️",
            style: ButtonStyle.Primary,
            showButton: true
        },
        toPrevious: {
            emoji: "⬅️",
            style: ButtonStyle.Secondary,
            showButton: true
        },
        toNext: {
            emoji: "➡️",
            style: ButtonStyle.Secondary,
            showButton: true
        },
        toLast: {
            emoji: "⏭️",
            style: ButtonStyle.Primary,
            showButton: true
        }
    },
};

export default config;
