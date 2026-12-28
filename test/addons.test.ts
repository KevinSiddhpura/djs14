import "./setup";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import interactionEvent from "../src/events/interactionCreate/handleCommands";
import AddonHandler from "../src/handlers/addon";
import { getCollection } from "../src/handlers/command";
import Utils from "../src/lib/utils";
import { createClient, createInteraction } from "./helpers";

const { client, requests } = createClient();
const addonHandler = new AddonHandler(client);
client.addonHandler = addonHandler;

test.before(async () => {
    Utils.requireCommands();
    await addonHandler.initialize();
    await addonHandler.loadAddons();
    assert.equal(await addonHandler.enableAddon("moderator"), true);
});

test.after(() => addonHandler.unloadAddon("moderator"));

function pressToggle() {
    const button = createInteraction(["isMessageComponent"], "Administrator", { customId: "addon:btn:toggle:moderator" });
    return interactionEvent.run(client, button.interaction) as Promise<void>;
}

test("toggling an addon updates the command list in Discord", async () => {
    const listed = () => requests.at(-1)!.body.some(({ name }) => name === "moderation");

    await pressToggle();
    assert.equal(requests.length, 1);
    assert.equal(listed(), false);

    await pressToggle();
    assert.equal(requests.length, 2);
    assert.equal(listed(), true);
});

test("/moderation is hidden from members without Moderate Members", async () => {
    await Utils.registerCommands(client);
    const command = requests.at(-1)!.body.find(({ name }) => name === "moderation");
    assert.equal(command.default_member_permissions, String(1n << 40n));
});

async function moderate(subcommand: string, permissions: any) {
    let bans = 0;
    const { interaction, replies } = createInteraction(["isChatInputCommand"], permissions, {
        commandName: "moderation",
        guildId: "300000000000000000",
        guild: { members: { fetch: async () => { throw new Error("Unknown Member"); }, ban: async () => { bans++; } } },
        options: {
            getSubcommand: () => subcommand,
            getUser: () => ({ id: "400000000000000000", tag: "target", toString: () => "target" }),
            getString: () => null,
            getInteger: () => null,
        },
    });
    await interactionEvent.run(client, interaction);
    return { bans, replies };
}

test("moderation actions need the matching permission", async () => {
    const denied = await moderate("ban", "ModerateMembers");
    assert.equal(denied.bans, 0);
    assert.match(denied.replies[0].content, /do not have permission/);

    const allowed = await moderate("ban", "BanMembers");
    assert.equal(allowed.bans, 1);

    const history = await moderate("history", "ModerateMembers");
    assert.match(JSON.stringify(history.replies[0].embeds), /BAN/);
});

test("reloading picks up changes to the addon file", async () => {
    const dir = fs.mkdtempSync(path.join(process.cwd(), "addons-"));
    const base = JSON.stringify(path.join(__dirname, "../src/lib/utils/addonBase"));
    const write = (version: string) => fs.writeFileSync(path.join(dir, "sample.js"), `
        const { default: Addon } = require(${base});
        module.exports = class extends Addon {
            constructor() { super({ name: "Sample", developer: "Test", version: "${version}" }); }
        };`);

    const handler = new AddonHandler(client, dir);
    await handler.initialize();
    write("1.0.0");
    await handler.loadAddons();
    assert.equal(handler.getAddonMetadata("sample")?.version, "1.0.0");

    write("2.0.0");
    assert.equal(await handler.reloadAddon("sample"), true);
    assert.equal(handler.getAddonMetadata("sample")?.version, "2.0.0");
});

test("edited addon configs survive a reload, even when they are broken", async () => {
    const file = path.join(process.cwd(), "data/addons/moderator.config.js");
    fs.writeFileSync(file, fs.readFileSync(file, "utf-8").replace("historyDefaultLimit: 10", "historyDefaultLimit: 7"));
    assert.equal(await addonHandler.reloadAddon("moderator"), true);
    assert.match(fs.readFileSync(file, "utf-8"), /historyDefaultLimit: 7/);

    const valid = fs.readFileSync(file, "utf-8");
    fs.writeFileSync(file, `${valid}\n}`);
    assert.equal(await addonHandler.reloadAddon("moderator"), false);
    assert.equal(fs.readFileSync(file, "utf-8"), `${valid}\n}`);

    fs.writeFileSync(file, valid);
    assert.equal(await addonHandler.loadAddon("moderator"), true);
});

test("an addon cannot replace an existing command", async () => {
    const dir = fs.mkdtempSync(path.join(process.cwd(), "addons-"));
    const base = JSON.stringify(path.join(__dirname, "../src/lib/utils/addonBase"));
    fs.writeFileSync(path.join(dir, "clash.js"), `
        const { default: Addon, AddonCommand } = require(${base});
        module.exports = class extends Addon {
            constructor() { super({ name: "Clash", developer: "Test" }); }
            getCommands() {
                return ["extra", "ping"].map((name) => new AddonCommand({ name, description: "Test", runSlash: () => {} }));
            }
        };`);

    const ping = getCollection().get("ping");
    const handler = new AddonHandler(client, dir);
    await handler.initialize();
    await handler.loadAddons();
    assert.equal(await handler.enableAddon("clash"), false);
    assert.equal(getCollection().get("ping"), ping);
    assert.equal(getCollection().has("extra"), false);
});
