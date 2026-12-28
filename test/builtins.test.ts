import "./setup";
import assert from "node:assert/strict";
import test from "node:test";
import { ComponentType, MessageFlags, PermissionsBitField } from "discord.js";
import config from "../src/settings";
import interactionEvent from "../src/events/interactionCreate/handleCommands";
import AddonHandler from "../src/handlers/addon";
import Database from "../src/handlers/database";
import Utils from "../src/lib/utils";
import { createClient, createInteraction } from "./helpers";

const { client } = createClient();
Object.defineProperty(client.ws, "ping", { value: -1 });

const ownerId = "200000000000000000";
const user = {
    id: ownerId,
    tag: "tester",
    username: "tester",
    createdAt: new Date(0),
    displayAvatarURL: () => "https://example.com/avatar.png",
    toString: () => `<@${ownerId}>`,
};

// A database from v3, created before the feedback command loads.
new Database("feedback.db").createTable(
    "feedback_entries",
    "id INTEGER PRIMARY KEY AUTOINCREMENT, guildId TEXT, channelId TEXT, userId TEXT NOT NULL, username TEXT NOT NULL, topic TEXT NOT NULL, details TEXT NOT NULL, createdAt INTEGER NOT NULL"
);

test.before(async () => {
    Utils.requireCommands();
    client.addonHandler = new AddonHandler(client);
    await client.addonHandler.initialize();
    await client.addonHandler.loadAddons();
});

/** Run an interaction and return everything it sent, as the JSON Discord would get. */
async function run(is: string[], extra: object, permissions: any = []) {
    const sent: any[] = [];
    const record = async (payload: any) => {
        sent.push(JSON.parse(JSON.stringify(payload)));
        return { resource: { message: { createMessageComponentCollector: () => ({ on() {} }) } } };
    };
    const { interaction } = createInteraction(is, permissions, {
        user,
        reply: record,
        followUp: record,
        editReply: record,
        update: record,
        showModal: record,
        ...extra,
    });
    await interactionEvent.run(client, interaction);
    assert.ok(sent.length, "nothing was sent");
    assert.doesNotMatch(JSON.stringify(sent), /Something went wrong/);
    return sent;
}

const slash = (commandName: string, extra: object = {}, permissions?: any) =>
    run(["isChatInputCommand"], { commandName, options: { getString: () => null }, ...extra }, permissions);

const guild = {
    id: "3",
    name: "Server",
    memberCount: 3,
    createdAt: new Date(0),
    channels: { cache: new Map() },
    roles: { cache: new Map() },
};

test("slash commands answer with Components V2", async () => {
    const answers = [
        await slash("ping"),
        await slash("help"),
        await slash("ui"),
        await slash("server", { guild: { ...guild, iconURL: () => null } }),
        await slash("server", { guild: { ...guild, iconURL: () => "https://example.com/icon.png" } }),
        await slash("addon", {}, "Administrator"),
    ];
    for (const [answer] of answers) {
        assert.ok(answer.flags & MessageFlags.IsComponentsV2);
        assert.equal(answer.components[0].type, ComponentType.Container);
    }
});

test("/help hides admin and developer commands from other users", async () => {
    const list = async (permissions: any) => JSON.stringify(await slash("help", { memberPermissions: new PermissionsBitField(permissions) }));
    assert.doesNotMatch(await list([]), /\/addon|\/eval/);
    assert.match(await list("Administrator"), /\/addon/);
});

test("context menu commands work outside servers", async () => {
    const outside = { inCachedGuild: () => false };
    await run(["isContextMenuCommand", "isUserContextMenuCommand"], { ...outside, commandName: "User Snapshot", targetUser: user });

    const [reply] = await run(["isContextMenuCommand", "isMessageContextMenuCommand"], {
        ...outside,
        commandName: "Message Snapshot",
        targetMessage: {
            id: "5",
            channelId: "6",
            url: "https://discord.com/channels/@me/6/5",
            content: "```js\ncode\n``` @everyone",
            author: user,
            createdAt: new Date(0),
            embeds: [],
            attachments: new Map(),
            reactions: { cache: new Map() },
        },
    });
    assert.deepEqual(reply.allowedMentions, { parse: [] });
});

test("every /ui control responds, and only to its owner", async () => {
    const press = (action: string, extra: object = {}) =>
        run(["isMessageComponent"], { customId: `ui:${action}:${ownerId}`, ...extra });

    for (const action of ["reset", "close", "hello"]) await press(action);
    const [themed] = await press("theme", { values: ["emerald"] });
    assert.notEqual(themed.components[0].accent_color, (await press("reset"))[0].components[0].accent_color);
    assert.equal((await press("form"))[0].components.length, 5);

    const [refusal] = await press("close", { user: { id: "9" } });
    assert.match(refusal.content, /Only the person/);
});

test("the /ui form handles empty answers", async () => {
    const none = () => null;
    const [reply] = await run(["isModalSubmit"], {
        customId: "ui-form",
        fields: { getCheckboxGroup: () => [], getSelectedUsers: none, getPickedColor: none, getUploadedFiles: none },
    });
    assert.match(JSON.stringify(reply), /Nobody/);
});

test("feedback is saved, also in a database from v3", async () => {
    assert.equal((await slash("feedback"))[0].components.length, 4);
    await run(["isModalSubmit"], {
        customId: "feedback:submit",
        guildId: null,
        channelId: "6",
        fields: {
            getRadioGroup: () => "bug",
            getTextInputValue: (name: string) => `the ${name}`,
            getCheckbox: () => true,
        },
    });
    const [entry] = new Database("feedback.db").select("feedback_entries") as any[];
    assert.deepEqual([entry.kind, entry.topic, entry.canContact], ["bug", "the topic", 1]);
});

test("the addon panel works without any addons", async () => {
    await client.addonHandler!.unloadAddon("moderator");
    const [panel] = await slash("addon", {}, "Administrator");
    assert.match(JSON.stringify(panel), /No addons are loaded/);
});

test("/eval shows results and errors, and fits long ones", async () => {
    const { devs } = config;
    config.devs = [ownerId];
    const evaluate = async (code: string) =>
        JSON.stringify(await slash("eval", { options: { getString: () => code } }));
    assert.match(await evaluate("1 + 1"), /Result.*2/);
    assert.match(await evaluate("nope()"), /Error.*nope is not defined/);
    assert.match(await evaluate("'x'.repeat(9000)"), /xxx\.\.\./);
    config.devs = devs;
});
