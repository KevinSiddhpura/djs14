import "./setup";
import assert from "node:assert/strict";
import test from "node:test";
import {
    ApplicationCommandOptionType,
    ApplicationCommandType,
    ApplicationIntegrationType,
    ChannelType,
    InteractionContextType,
    MessageFlags,
    PermissionFlagsBits,
    PermissionsBitField,
} from "discord.js";
import config from "../src/settings";
import interactionEvent from "../src/events/interactionCreate/handleCommands";
import messageEvent from "../src/events/messageCreate/handleCommands";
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
        "Message Snapshot", "User Snapshot", "addon", "backup", "eval", "feedback", "help", "ping", "server", "ui",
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
    const everywhere = { contexts: [0, 1, 2], integration_types: [0, 1] };
    const command = (await register()).find(({ name }) => name === "User Snapshot");
    assert.deepEqual(command, { name: "User Snapshot", type: ApplicationCommandType.User, nsfw: false, ...everywhere });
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

test("install settings and localizations reach Discord, but only for global commands", async () => {
    new Command({
        name: "anywhere",
        category: "Test",
        description: "Test",
        contexts: [InteractionContextType.BotDM, InteractionContextType.PrivateChannel],
        integrationTypes: [ApplicationIntegrationType.UserInstall],
        nameLocalizations: { de: "ueberall" },
        descriptionLocalizations: { de: "Beispiel" },
        runSlash: () => {},
    });
    const find = (body: any[]) => body.find(({ name }) => name === "anywhere");

    const command = find(await register());
    assert.deepEqual(command.contexts, [1, 2]);
    assert.deepEqual(command.integration_types, [1]);
    assert.equal(command.name_localizations.de, "ueberall");
    assert.equal(command.description_localizations.de, "Beispiel");

    const { scope } = config.commandRegistration;
    const { dev_guild } = config;
    config.commandRegistration.scope = "guild";
    config.dev_guild = "500000000000000000";
    const guildCommand = find(await register());
    config.commandRegistration.scope = scope;
    config.dev_guild = dev_guild;
    assert.match(requests.at(-1)!.route, /guilds\/500000000000000000/);
    assert.equal("contexts" in guildCommand, false);
    assert.equal("integration_types" in guildCommand, false);
});

test("commands with server-only checks are not offered in DMs", async () => {
    const command = (await register()).find(({ name }) => name === "addon");
    assert.deepEqual(command.contexts, [InteractionContextType.Guild]);
});

test("users get a reply when a command fails", async () => {
    new Command({ name: "broken", category: "Test", description: "Test", runSlash: () => { throw new Error("expected test error"); } });
    const { interaction, replies } = createInteraction(["isChatInputCommand"], [], { commandName: "broken" });
    await interactionEvent.run(client, interaction);
    assert.match(replies[0].content, /Something went wrong/);
    assert.equal(replies[0].flags, MessageFlags.Ephemeral);
});

test("prefix commands check defaultMemberPermissions themselves", async () => {
    let runs = 0;
    new Command({
        name: "legacy",
        category: "Test",
        description: "Test",
        aliases: ["old"],
        defaultMemberPermissions: PermissionFlagsBits.ManageGuild,
        runLegacy: () => runs++,
    });

    const send = async (permissions: bigint) => {
        const replies: any[] = [];
        await messageEvent.run(client, {
            author: { id: "200000000000000000", bot: false },
            member: { permissions: new PermissionsBitField(permissions) },
            content: `${config.prefixes[0]}old`,
            inGuild: () => true,
            reply: async (payload: any) => replies.push(payload),
        });
        return replies;
    };

    assert.equal((await register()).some(({ name }) => name === "legacy"), false);
    assert.match((await send(0n))[0].content, /do not have permission/);
    assert.equal(runs, 0);
    await send(PermissionFlagsBits.ManageGuild);
    assert.equal(runs, 1);
});
