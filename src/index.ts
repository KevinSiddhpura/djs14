import "./env";
import { Client, GatewayIntentBits } from "discord.js";
import fs from "node:fs";
import botConfig from "./settings";
import Database from "./handlers/database";
import runEvents from "./handlers/runEvents";
import logger from "./lib/utils/logger";
import Utils from "./lib/utils";

if (["src/config.ts", "src/config.js"].some((file) => fs.existsSync(file))) {
    logger.warn("src/config is no longer used. Move its settings to .env, as shown in example.env, then delete it.");
}

Database.initialize();
Utils.requireCommands();

const token = process.env.DISCORD_TOKEN;
if (!token || token === "YOUR_BOT_TOKEN") {
    logger.error("Missing DISCORD_TOKEN. Set a valid token in .env before starting the bot.");
    process.exit(1);
}

const configuredIntents = Array.isArray(botConfig.clientIntents) && botConfig.clientIntents.length
    ? botConfig.clientIntents
    : [GatewayIntentBits.Guilds];

const client = new Client({
    intents: configuredIntents,
});

runEvents(client);

client.login(token).catch((err) => {
    logger.error(err);
    process.exit(1);
});

process.on("unhandledRejection", (err) => {
    logger.error(err);
});

process.on("uncaughtException", (err) => {
    logger.error(err);
});

export default client;
