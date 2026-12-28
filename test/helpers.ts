import { Client, ClientApplication, GatewayIntentBits, PermissionsBitField, type PermissionResolvable } from "discord.js";

/** A client that never connects and records the command lists it would send to Discord. */
export function createClient() {
    const client = new Client({ intents: [GatewayIntentBits.Guilds] }) as Client<true>;
    client.application = new (ClientApplication as any)(client, { id: "100000000000000000" });

    const requests: { route: string; body: any[] }[] = [];
    client.rest.put = async (route: string, options: any) => {
        // Round-trip through JSON so the tests see exactly what Discord would receive.
        requests.push({ route, body: JSON.parse(JSON.stringify(options.body)) });
        return [];
    };

    return { client, requests };
}

const TYPE_GUARDS = [
    "isMessageComponent",
    "isModalSubmit",
    "isAutocomplete",
    "isContextMenuCommand",
    "isUserContextMenuCommand",
    "isMessageContextMenuCommand",
    "isChatInputCommand",
];

/** Minimal stand-in for an interaction. `is` names the type guards that should return true. */
export function createInteraction(is: string[], permissions: PermissionResolvable, extra: object = {}) {
    const replies: any[] = [];
    const interaction: any = {
        user: { id: "200000000000000000" },
        memberPermissions: new PermissionsBitField(permissions),
        deferred: false,
        replied: false,
        isRepliable: () => true,
        inCachedGuild: () => true,
        reply: async (payload: any) => {
            interaction.replied = true;
            replies.push(payload);
        },
        deferReply: async () => {
            interaction.deferred = true;
        },
        deferUpdate: async () => {
            interaction.deferred = true;
        },
        editReply: async (payload: any) => replies.push(payload),
        followUp: async (payload: any) => replies.push(payload),
        ...extra,
    };
    for (const guard of TYPE_GUARDS) interaction[guard] = () => is.includes(guard);

    return { interaction, replies };
}
