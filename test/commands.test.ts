import "./setup";
import assert from "node:assert/strict";
import test from "node:test";
import { ApplicationCommandOptionType, ApplicationCommandType, ChannelType, MessageFlags, PermissionFlagsBits } from "discord.js";
import interactionEvent from "../src/events/interactionCreate/handleCommands";
import Command, { getCollection } from "../src/handlers/command";
import Utils from "../src/lib/utils";
import { createClient, createInteraction } from "./helpers";

const { client, requests } = createClient();

async function register(): Promise<any[]> {
    assert.equal(await Utils.registerCommands(client), true);
    return requests.at(-1)!.body;
}

test("every built-in command loads and registers", async () => {
    Utils.requireCommands();
    const names = (await register()).map((command) => command.name).sort();
    assert.deepEqual(names, [
        "Message Snapshot", "User Snapshot", "addon", "eval", "feedback", "help", "ping", "server", "ui",
    ].sort());
});

test("option filters, limits and permissions reach Discord", async () => {
    new Command({
        name: "limits",
        category: "Test",
        description: "Test",
        defaultMemberPermissions: PermissionFlagsBits.ManageGuild,
        options: [
            { type: ApplicationCommandOptionType.Channel, name: "channel", description: "c", channelTypes: [ChannelType.GuildText] },
            { type: ApplicationCommandOptionType.Integer, name: "count", description: "n", minValue: 1, maxValue: 5 },
            { type: ApplicationCommandOptionType.String, name: "text", description: "t", minLength: 2, maxLength: 9 },
        ],
        runSlash: () => {},
    });

    const command = (await register()).find(({ name }) => name === "limits");
    const [channel, count, text] = command.options;
    assert.equal(command.default_member_permissions, String(PermissionFlagsBits.ManageGuild));
    assert.deepEqual(channel.channel_types, [ChannelType.GuildText]);
    assert.deepEqual([count.min_value, count.max_value], [1, 5]);
    assert.deepEqual([text.min_length, text.max_length], [2, 9]);
    assert.equal("category" in command, false);
});

test("context menu commands register without description or options", async () => {
    const command = (await register()).find(({ name }) => name === "User Snapshot");
    assert.deepEqual(command, { name: "User Snapshot", type: ApplicationCommandType.User });
});

test("invalid and duplicate commands are skipped", () => {
    const size = getCollection().size;
    const ping = getCollection().get("ping");
    new Command({ name: "ping", category: "Test", description: "Test", runSlash: () => {} });
    new Command({ name: "no-handler", category: "Test", description: "Test" });
    assert.equal(getCollection().size, size);
    assert.equal(getCollection().get("ping"), ping);
});

test("adminOnly commands refuse everyone but administrators", async () => {
    let runs = 0;
    new Command({ name: "admin", category: "Test", description: "Test", adminOnly: true, runSlash: () => runs++ });

    const member = createInteraction(["isChatInputCommand"], "ManageGuild", { commandName: "admin" });
    await interactionEvent.run(client, member.interaction);
    assert.equal(runs, 0);
    assert.equal(member.replies[0].flags, MessageFlags.Ephemeral);

    const admin = createInteraction(["isChatInputCommand"], "Administrator", { commandName: "admin" });
    await interactionEvent.run(client, admin.interaction);
    assert.equal(runs, 1);
});

test("autocomplete without a handler gets an empty list", async () => {
    let choices: unknown;
    const { interaction } = createInteraction(["isAutocomplete"], [], {
        commandName: "missing",
        respond: async (value: unknown) => { choices = value; },
    });
    await interactionEvent.run(client, interaction);
    assert.deepEqual(choices, []);
});
