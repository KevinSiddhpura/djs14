import "./setup";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import SQLite from "better-sqlite3";
import { DiscordAPIError } from "discord.js";
import interactionEvent from "../src/events/interactionCreate/handleCommands";
import AddonHandler from "../src/handlers/addon";
import { createBackup, restoreBackup } from "../src/handlers/backup";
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
    const button = createInteraction(["isMessageComponent"], "Administrator", { customId: "addon:toggle:moderator" });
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

const unknownMember = new DiscordAPIError({ code: 10007, message: "Unknown Member" }, 10007, 404, "GET", "", {});

async function moderate(subcommand: string, permissions: any, { duration = null as string | null, member = null as any } = {}) {
    let bans = 0;
    const { interaction, replies } = createInteraction(["isChatInputCommand"], permissions, {
        commandName: "moderation",
        client: { user: { id: "1" } },
        guildId: "300000000000000000",
        member: { roles: { highest: { comparePositionTo: (other: number) => 5 - other } } },
        guild: {
            members: {
                fetch: async () => { if (member) return member; throw unknownMember; },
                ban: async () => { bans++; },
            },
        },
        options: {
            getSubcommand: () => subcommand,
            getUser: () => ({ id: "400000000000000000", tag: "target", toString: () => "target" }),
            getString: (name: string) => (name === "duration" ? duration : null),
            getInteger: () => null,
        },
        editReply: async (payload: any) => { replies.push(payload); return { createMessageComponentCollector: () => ({ on() {} }) }; },
    });
    await interactionEvent.run(client, interaction);
    return { bans, text: JSON.stringify(replies) };
}

test("moderation actions need the matching permission", async () => {
    const denied = await moderate("ban", "ModerateMembers");
    assert.equal(denied.bans, 0);
    assert.match(denied.text, /do not have permission/);

    assert.equal((await moderate("ban", "BanMembers")).bans, 1);
    assert.match((await moderate("history", "ModerateMembers")).text, /BAN/);
});

test("moderators can't act on members with an equal or higher role", async () => {
    const equal = await moderate("ban", "BanMembers", { member: { roles: { highest: 5 }, bannable: true } });
    assert.equal(equal.bans, 0);
    assert.match(equal.text, /equal or higher role/);
    assert.equal((await moderate("ban", "BanMembers", { member: { roles: { highest: 4 }, bannable: true } })).bans, 1);
});

test("temporary bans are lifted once, retried on errors and replaced by newer bans", async () => {
    const addon = (addonHandler as any).addons.get("moderator");
    const lifted: string[] = [];
    let failure: Error | null = null;
    const guild = { bans: { remove: async (userId: string) => { if (failure) throw failure; lifted.push(userId); } } };
    const sweepLater = async (t: any) => {
        t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 2 * 60 * 60 * 1000 });
        await addon.sweepExpiredTempBans({ guilds: { cache: new Map([["300000000000000000", guild]]) } });
        t.mock.timers.reset();
    };

    await test("lifting", async (t) => {
        await moderate("tempban", "BanMembers", { duration: "1h" });
        failure = new Error("expected test error");
        await sweepLater(t);
        assert.equal(lifted.length, 0);
        failure = null;
        await sweepLater(t);
        await sweepLater(t);
        assert.equal(lifted.length, 1);
    });

    await test("replacing", async (t) => {
        await moderate("tempban", "BanMembers", { duration: "1h" });
        await moderate("ban", "BanMembers");
        await sweepLater(t);
        assert.equal(lifted.length, 1);
    });
});

test("restoring a backup keeps the temporary bans that are active now", async () => {
    const db = new SQLite("data/moderation.db");
    const add = db.prepare(
        `INSERT INTO mod_history (guildId, action, targetId, moderatorId, resolved, createdAt, expiresAt)
         VALUES ('1', 'TEMPBAN', ?, '2', 0, ?, 5)`
    );
    db.exec("DELETE FROM mod_history");
    add.run("replaced", 1);
    add.run("still banned", 2);
    const backup = await createBackup("manual");
    db.exec("UPDATE mod_history SET resolved = 1 WHERE targetId = 'replaced'");
    add.run("newer", 3);

    await restoreBackup(backup.name);
    const active = db.prepare("SELECT targetId FROM mod_history WHERE resolved = 0 ORDER BY createdAt").pluck().all();
    db.close();
    assert.deepEqual(active, ["still banned", "newer"]);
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

    fs.renameSync(path.join(dir, "sample.js"), path.join(dir, "renamed.js"));
    assert.deepEqual(await handler.reloadAll(), { loaded: ["renamed"], failed: [] });
    assert.deepEqual([...handler.getAllAddons().keys()], ["renamed"]);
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
