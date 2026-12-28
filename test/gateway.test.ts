import "./setup";
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { Client, GatewayIntentBits, InteractionType, MessageFlags, PermissionFlagsBits, type ClientOptions } from "discord.js";
import config from "../src/settings";
import runEvents from "../src/handlers/runEvents";
import Utils from "../src/lib/utils";
import { APP_ID, CHANNEL_ID, FakeDiscord, GUILD_ID } from "./fakeDiscord";

const discord = new FakeDiscord();
let client: Client;

const ADMIN = "400000000000000001";
const MODERATOR = "400000000000000002";
const MEMBER = "400000000000000003";
const TARGET = "400000000000000004";
const PEER = "400000000000000005";
const STRANGER = "400000000000000006";
const permissions = (...bits: bigint[]) => String(bits.reduce((a, b) => a | b, 0n));

async function waitFor<T>(find: () => T | undefined, what: string): Promise<T> {
    for (let i = 0; i < 300; i++) {
        const found = find();
        if (found) return found;
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`Timed out waiting for ${what}`);
}

/** Everything the bot sent for one interaction, once `count` requests have arrived. */
async function answers(id: string, count = 1) {
    const find = () => discord.requests.filter(({ path, method }) => path.includes(id) && method !== "GET");
    await waitFor(() => (find().length >= count ? true : undefined), `${count} answers`);
    return find().map(({ body }) => body?.data ?? body);
}

interface Sender {
    userId: string;
    /** Missing in DMs. */
    member?: any;
}

const from = (userId: string): Sender => ({ userId, member: discord.members.get(userId) });

function command(name: string, sender: Sender, options: object[] = [], extra: object = {}) {
    return discord.interact(InteractionType.ApplicationCommand, { id: "1", name, type: 1, options, ...extra }, sender);
}

function press(customId: string, sender: Sender, message: any, extra: object = {}) {
    return discord.interact(InteractionType.MessageComponent, { custom_id: customId, component_type: 2, ...extra }, { ...sender, message });
}

const lastCommands = () => discord.find("PUT", /\/commands$/).at(-1)!;
const commandNames = () => lastCommands().body.map(({ name }: any) => name);

test.before(async () => {
    const api = await discord.start();
    discord.addMember(ADMIN, 2, permissions(PermissionFlagsBits.Administrator));
    discord.addMember(MODERATOR, 2, permissions(PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.BanMembers, PermissionFlagsBits.KickMembers));
    discord.addMember(MEMBER, 1);
    discord.addMember(TARGET, 1);
    discord.addMember(PEER, 2);

    config.commandRegistration.scope = "global";
    Utils.requireCommands();
    client = new Client({ intents: [GatewayIntentBits.Guilds], rest: { api } } as ClientOptions);
    runEvents(client);
    await client.login("test.token.value");
    await waitFor(() => discord.find("PUT", /\/commands$/)[0], "command registration");
});

test.after(async () => {
    await client.addonHandler?.unloadAddon("moderator");
    await client.destroy();
    await discord.stop();
});

test.afterEach(() => {
    assert.deepEqual(discord.problems.splice(0), [], "Discord would have refused something");
});

test("the bot logs in and registers its commands", () => {
    assert.equal(lastCommands().path, `/applications/${APP_ID}/commands`);
    assert.equal(commandNames().length, 11);
});

test("simple commands answer in servers and DMs", async () => {
    for (const name of ["ping", "help", "ui"]) {
        for (const sender of [from(MEMBER), { userId: MEMBER } as Sender]) {
            const id = command(name, sender);
            const sent = await answers(id, name === "ping" ? 2 : 1);
            assert.ok(sent.at(-1).flags & MessageFlags.IsComponentsV2, name);
        }
    }
    assert.match(JSON.stringify(await answers(command("server", from(MEMBER)))), /Test server/);
});

test("/help pages with real button presses", async () => {
    const id = command("help", from(ADMIN));
    await answers(id);
    const message = discord.message(id);

    const next = await answers(press("paginate-next", from(ADMIN), message));
    assert.match(JSON.stringify(next), /Page 2 of 2/);
    const refused = await answers(press("paginate-next", from(MEMBER), message));
    assert.match(refused[0].content, /aren't for you/);
});

test("/ui controls and form", async () => {
    const id = command("ui", from(MEMBER));
    await answers(id);
    const message = discord.message(id);

    for (const action of ["reset", "close"]) {
        await answers(press(`ui:${action}:${MEMBER}`, from(MEMBER), message, { component_type: 26 }));
    }
    await answers(press(`ui:theme:${MEMBER}`, from(MEMBER), message, { component_type: 3, values: ["amber"] }));

    const [modal] = await answers(press(`ui:form:${MEMBER}`, from(MEMBER), message));
    const values: Record<string, object> = {
        toppings: { values: ["Cheese", "Olives"] },
        friend: { values: [TARGET] },
        color: { value: 0x00ff00 },
        photo: { values: ["1"] },
    };
    const components = modal.components.map((part: any, index: number) =>
        part.component
            ? { type: 18, id: index, component: { type: part.component.type, id: 50 + index, custom_id: part.component.custom_id, ...values[part.component.custom_id] } }
            : { type: 10, id: index }
    );
    const submit = discord.interact(InteractionType.ModalSubmit, {
        custom_id: modal.custom_id,
        components,
        resolved: {
            users: { [TARGET]: discord.user(TARGET) },
            attachments: { 1: { id: "1", filename: "cat.png", size: 1, url: "https://example.com/cat.png", proxy_url: "https://example.com/cat.png" } },
        },
    }, from(MEMBER));
    const [reply] = await answers(submit);
    const text = JSON.stringify(reply);
    for (const part of ["Cheese, Olives", `<@${TARGET}>`, "#00ff00", "cat.png"]) assert.ok(text.includes(part), part);
});

test("/feedback saves a real form submission", async () => {
    const [modal] = await answers(command("feedback", { userId: MEMBER }));
    const values: Record<string, unknown> = { kind: "bug", topic: "Broken *thing*", details: "It really does not work", contact: true };
    const components = modal.components.map(({ component }: any, index: number) => ({
        type: 18,
        id: index,
        component: { type: component.type, id: 50 + index, custom_id: component.custom_id, value: values[component.custom_id] },
    }));
    const submit = discord.interact(InteractionType.ModalSubmit, { custom_id: modal.custom_id, components }, { userId: MEMBER });
    assert.match(JSON.stringify(await answers(submit)), /Thanks for your feedback/);
});

test("context menu commands", async () => {
    for (const sender of [from(MEMBER), { userId: MEMBER } as Sender]) {
        const user = command("User Snapshot", sender, [], {
            type: 2,
            target_id: TARGET,
            resolved: { users: { [TARGET]: discord.user(TARGET) }, ...(sender.member ? { members: { [TARGET]: discord.members.get(TARGET) } } : {}) },
        });
        const text = JSON.stringify(await answers(user));
        assert.equal(text.includes("Joined server"), Boolean(sender.member));

        const message = command("Message Snapshot", sender, [], {
            type: 3,
            target_id: "5",
            resolved: {
                messages: {
                    5: {
                        id: "5", channel_id: CHANNEL_ID, author: discord.user(TARGET), type: 0, content: "```code``` ".repeat(150), embeds: [], components: [],
                        attachments: [], mentions: [], mention_roles: [], timestamp: "2024-01-01T00:00:00.000Z", edited_timestamp: null, flags: 0,
                    },
                },
            },
        });
        await answers(message);
    }
});

test("/addon turns /moderation off and on in Discord", async () => {
    const denied = await answers(command("addon", from(MEMBER)));
    assert.match(denied[0].content, /administrators/);

    const id = command("addon", from(ADMIN));
    await answers(id);
    assert.ok(discord.message(id).flags & MessageFlags.Ephemeral);

    for (const isListed of [false, true]) {
        const [, panel] = await answers(press("addon:toggle:moderator", from(ADMIN), discord.message(id)), 2);
        assert.match(JSON.stringify(panel), isListed ? /was enabled/ : /was disabled/);
        assert.equal(commandNames().includes("moderation"), isListed);
    }
    const [, reloaded] = await answers(press("addon:reload-all:moderator", from(ADMIN), discord.message(id), { component_type: 26 }), 2);
    assert.match(JSON.stringify(reloaded), /Loaded 1 addon/);

    const autocomplete = discord.interact(InteractionType.ApplicationCommandAutocomplete, {
        id: "1", name: "addon", type: 1, options: [{ type: 3, name: "name", value: "mod", focused: true }],
    }, from(ADMIN));
    assert.deepEqual((await answers(autocomplete))[0].choices, [{ name: "Moderator", value: "moderator" }]);
});

test("/backup saves and restores the databases", async () => {
    config.devs = [ADMIN];
    const id = command("backup", from(ADMIN));
    await answers(id);
    const [, saved] = await answers(press("backup:create:", from(ADMIN), discord.message(id)), 2);
    const name = /backup:restore:([^"]+)/.exec(JSON.stringify(saved))![1];

    const [question] = await answers(press(`backup:restore:${name}`, from(ADMIN), discord.message(id)));
    assert.match(JSON.stringify(question), /every server/);
    const [, restored] = await answers(press(`backup:restore-confirm:${name}`, from(ADMIN), discord.message(id)), 2);
    assert.match(JSON.stringify(restored), /was restored/);
    config.devs = [];
});

function moderate(action: string, sender: string, target: string | null, values: Record<string, string> = {}) {
    const options = [
        ...(target ? [{ type: 6, name: "user", value: target }] : []),
        ...Object.entries(values).map(([name, value]) => ({ type: 3, name, value })),
    ];
    return command("moderation", from(sender), [{ type: 1, name: action, options }], {
        resolved: target ? { users: { [target]: discord.user(target) } } : {},
    });
}

test("moderation actions reach Discord", async () => {
    const reason = "spam";
    await answers(moderate("timeout", MODERATOR, TARGET, { duration: "10m", reason }), 2);
    const [timeout] = discord.find("PATCH", new RegExp(`/members/${TARGET}$`));
    const minutes = (Date.parse(timeout.body.communication_disabled_until) - Date.now()) / 60_000;
    assert.ok(minutes > 9 && minutes <= 10);

    await answers(moderate("kick", MODERATOR, TARGET, { reason }), 2);
    assert.equal(discord.find("DELETE", new RegExp(`/members/${TARGET}$`)).length, 1);

    await answers(moderate("ban", MODERATOR, STRANGER, { reason }), 2);
    assert.equal(discord.find("PUT", new RegExp(`/bans/${STRANGER}$`)).length, 1);

    const [, history] = await answers(moderate("history", MODERATOR, null), 2);
    assert.match(JSON.stringify(history), /BAN.*KICK.*TIMEOUT/);
});

test("moderation refuses what it should", async () => {
    const refusals: [string, string, string, Record<string, string>, RegExp][] = [
        ["ban", MEMBER, TARGET, {}, /do not have permission/],
        ["ban", MODERATOR, PEER, {}, /equal or higher role/],
        ["ban", MODERATOR, MODERATOR, {}, /yourself/],
        ["ban", MODERATOR, APP_ID, {}, /moderate the bot/],
        ["kick", MODERATOR, STRANGER, {}, /not found/],
        ["timeout", MODERATOR, TARGET, { duration: "29d" }, /Invalid duration/],
        ["tempban", MODERATOR, TARGET, { duration: "9999999999999d" }, /Invalid duration/],
    ];
    const before = discord.find("PUT", /\/bans\//).length;
    for (const [action, sender, target, values, expected] of refusals) {
        const sent = await answers(moderate(action, sender, target, values), sender === MEMBER ? 1 : 2);
        assert.match(JSON.stringify(sent), expected, `${action} ${expected}`);
    }
    assert.equal(discord.find("PUT", /\/bans\//).length, before);
});

test("a one-minute temporary ban is lifted", async (t) => {
    await answers(moderate("tempban", MODERATOR, TARGET, { duration: "1m" }), 2);
    const addon = (client.addonHandler as any).addons.get("moderator");
    const lifts = () => discord.find("DELETE", new RegExp(`/bans/${TARGET}$`)).length;

    await addon.sweepExpiredTempBans(client);
    assert.equal(lifts(), 0);
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 61_000 });
    await addon.sweepExpiredTempBans(client);
    assert.equal(lifts(), 1);
});

test("a missing bot permission gives the user a reply", async () => {
    const path = `PUT /guilds/${GUILD_ID}/bans/${STRANGER}`;
    discord.failures.set(path, { status: 403, code: 50013 });
    const sent = await answers(moderate("ban", MODERATOR, STRANGER), 2);
    discord.failures.delete(path);
    assert.match(JSON.stringify(sent.at(-1)), /Something went wrong/);
});

test("settings are kept on disk", () => {
    assert.ok(fs.existsSync("data/addons/moderator.config.js"));
});
