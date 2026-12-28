import type { Client } from "discord.js";
import path from "node:path";
import Utils from "../lib/utils";
import { loadModule } from "../lib/utils/modules";
import type { BotEvent } from "../types";

export default function runEvents(client: Client): void {
    const eventFolders = Utils.getFiles(path.join(__dirname, "../events"), true);

    for (const folder of eventFolders) {
        const folderEventName = path.basename(folder);
        const eventName = folderEventName === "ready" ? "clientReady" : folderEventName;

        const files = Utils.getModuleFiles(folder).sort((a, b) => a.localeCompare(b));

        for (const file of files) {
            const event = loadModule<BotEvent>(file);
            const listener = (...args: unknown[]) => event.run(client as Client<true>, ...args);

            if (event.once) client.once(eventName, listener);
            else client.on(eventName, listener);
        }
    }
}
