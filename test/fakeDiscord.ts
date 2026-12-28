import http from "node:http";
import type { AddressInfo } from "node:net";
import { ComponentType, MessageFlags } from "discord.js";
import { WebSocketServer, type WebSocket } from "ws";

export const APP_ID = "100000000000000000";
export const GUILD_ID = "300000000000000000";
export const CHANNEL_ID = "310000000000000000";
export const OWNER_ID = "390000000000000000";

export interface Request {
    method: string;
    path: string;
    body: any;
}

const isV2 = (flags = 0) => Boolean(flags & MessageFlags.IsComponentsV2);

/** The message rules from Discord's component reference that are easy to break. */
export function findMessageProblems(message: any, isExistingV2 = false): string[] {
    const problems: string[] = [];
    const customIds: string[] = [];
    const check = (ok: unknown, problem: string) => { if (!ok) problems.push(problem); };
    const between = (value: any, min: number, max: number) => value?.length >= min && value.length <= max;
    let count = 0;
    let text = 0;

    const v2 = isV2(message.flags) || isExistingV2;
    if (v2) check(!message.content && !message.embeds, "content or embeds in a Components V2 message");
    else check(message.content || message.embeds?.length || message.components?.length, "empty message");

    const visit = (component: any, parent: string) => {
        count++;
        if (component.custom_id !== undefined) {
            customIds.push(component.custom_id);
            check(between(component.custom_id, 1, 100), `custom ID length: ${component.custom_id}`);
        }

        switch (component.type) {
            case ComponentType.ActionRow: {
                const hasMenu = component.components.some(({ type }: any) => type === ComponentType.StringSelect);
                check(between(component.components, 1, hasMenu ? 1 : 5), "action row size");
                component.components.forEach((child: any) => visit(child, "row"));
                break;
            }
            case ComponentType.Button:
                check(component.label?.trim() || component.emoji, "button without label or emoji");
                check((component.label ?? "").length <= 80, "button label length");
                break;
            case ComponentType.StringSelect: {
                check(between(component.options, 1, 25), "select options");
                const values = component.options.map(({ value }: any) => value);
                check(new Set(values).size === values.length, "duplicate select values");
                break;
            }
            case ComponentType.TextDisplay:
                check(v2, "text display without the Components V2 flag");
                check(component.content, "empty text display");
                text += component.content.length;
                break;
            case ComponentType.Section:
                check(between(component.components, 1, 3), "section size");
                check(component.accessory, "section without accessory");
                component.components.forEach((child: any) => visit(child, "section"));
                visit(component.accessory, "section");
                break;
            case ComponentType.Container:
                check(v2, "container without the Components V2 flag");
                check(parent === "message" && component.components.length, "empty or nested container");
                component.components.forEach((child: any) => visit(child, "container"));
                break;
            case ComponentType.Collapsible:
                check(parent !== "collapsible" && between(component.items, 1, 10), "collapsible size or nesting");
                for (const item of component.items) {
                    check(between(item.label, 1, 100) && item.components.length, "collapsible item");
                    item.components.forEach((child: any) => visit(child, "collapsible"));
                }
                break;
            case ComponentType.OverflowMenu: {
                check(v2, "overflow menu without the Components V2 flag");
                const items = component.groups.flatMap((group: any) => group.components);
                check(between(items, 1, 8), "overflow menu size");
                items.forEach((item: any) => visit(item, "overflow"));
                break;
            }
            case ComponentType.MenuActionItem:
                check(Boolean(component.url) !== Boolean(component.custom_id), "menu item needs a URL or a custom ID");
                break;
        }
    };

    (message.components ?? []).forEach((component: any) => visit(component, "message"));
    check(new Set(customIds).size === customIds.length, "duplicate custom IDs");
    check(count <= 40, "more than 40 components");
    check(text <= 4000, "more than 4000 characters of text");
    return problems;
}

function findModalProblems({ title, custom_id, components }: any): string[] {
    const problems: string[] = [];
    if (!title || title.length > 45 || !custom_id) problems.push("modal title or custom ID");
    if (components.length < 1 || components.length > 5) problems.push("modal size");
    for (const { type, label, component } of components) {
        if (type === ComponentType.TextDisplay) continue;
        if (type !== ComponentType.Label || !label || label.length > 45 || !component) problems.push("modal label");
        if (component?.disabled !== undefined) problems.push("disabled input in a modal");
    }
    return problems;
}

/**
 * A small local copy of the parts of Discord the bot uses. It lets the tests run a real client, with
 * real gateway events and HTTP requests, and refuses messages that break Discord's rules.
 */
export class FakeDiscord {
    readonly requests: Request[] = [];
    readonly problems: string[] = [];
    /** Status code and error to answer with, by method and path. */
    readonly failures = new Map<string, { status: number; code: number }>();
    readonly members = new Map<string, any>();

    private readonly server = http.createServer((req, res) => this.handle(req, res));
    private readonly gateway = new WebSocketServer({ server: this.server });
    private readonly messages = new Map<string, any>();
    private readonly answered = new Set<string>();
    private socket?: WebSocket;
    private sequence = 0;
    private nextId = 900000000000000000n;

    readonly roles = [
        { id: GUILD_ID, name: "@everyone", position: 0 },
        { id: "320000000000000001", name: "Member", position: 1 },
        { id: "320000000000000002", name: "Moderator", position: 2 },
        { id: "320000000000000003", name: "Bot", position: 3, permissions: "8" },
    ].map((role) => ({ permissions: "0", color: 0, colors: { primary_color: 0, secondary_color: null, tertiary_color: null }, hoist: false, managed: false, mentionable: false, flags: 0, ...role }));

    async start(): Promise<string> {
        await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
        const { port } = this.server.address() as AddressInfo;
        this.gateway.on("connection", (socket) => this.connect(socket));
        this.addMember(APP_ID, 3);
        return `http://127.0.0.1:${port}/api`;
    }

    async stop(): Promise<void> {
        this.gateway.clients.forEach((client) => client.terminate());
        this.server.closeAllConnections();
        await new Promise((resolve) => this.server.close(resolve));
    }

    user(id: string) {
        return { id, username: `user-${id.slice(-2)}`, discriminator: "0", global_name: null, avatar: null, bot: id === APP_ID };
    }

    addMember(id: string, rolePosition: number, permissions = "0") {
        const member = {
            user: this.user(id),
            roles: rolePosition ? [this.roles[rolePosition].id] : [],
            joined_at: "2024-01-01T00:00:00.000Z",
            deaf: false,
            mute: false,
            flags: 0,
            permissions,
        };
        this.members.set(id, member);
        return member;
    }

    id(): string {
        return String(this.nextId++);
    }

    dispatch(t: string, d: unknown): void {
        this.socket!.send(JSON.stringify({ op: 0, s: ++this.sequence, t, d }));
    }

    find(method: string, path: RegExp): Request[] {
        return this.requests.filter((request) => request.method === method && path.test(request.path));
    }

    message(id: string) {
        return this.messages.get(id);
    }

    /** Send an interaction the way Discord would. Without a member it comes from a DM. */
    interact(type: number, data: object, { userId, member, message }: { userId: string; member?: any; message?: any }): string {
        const id = this.id();
        this.dispatch("INTERACTION_CREATE", {
            id,
            application_id: APP_ID,
            type,
            data,
            token: `token-${id}`,
            version: 1,
            channel_id: CHANNEL_ID,
            channel: { id: CHANNEL_ID, type: member ? 0 : 1 },
            locale: "en-US",
            app_permissions: "8",
            entitlements: [],
            authorizing_integration_owners: {},
            context: member ? 0 : 1,
            attachment_size_limit: 20971520,
            ...(member ? { guild_id: GUILD_ID, guild: { id: GUILD_ID, features: [], locale: "en-US" }, member } : { user: this.user(userId) }),
            ...(message ? { message } : {}),
        });
        return id;
    }

    private connect(socket: WebSocket): void {
        this.socket = socket;
        socket.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 40000 } }));
        socket.on("message", (raw) => {
            const { op } = JSON.parse(String(raw));
            if (op === 1) socket.send(JSON.stringify({ op: 11 }));
            if (op !== 2) return;

            this.dispatch("READY", {
                v: 10,
                user: this.user(APP_ID),
                guilds: [{ id: GUILD_ID, unavailable: true }],
                session_id: "session",
                resume_gateway_url: "ws://127.0.0.1",
                application: { id: APP_ID, flags: 0 },
            });
            this.dispatch("GUILD_CREATE", {
                id: GUILD_ID,
                name: "Test server",
                icon: null,
                owner_id: OWNER_ID,
                member_count: this.members.size,
                roles: this.roles,
                channels: [{ id: CHANNEL_ID, type: 0, name: "general", position: 0, permission_overwrites: [] }],
                members: [this.members.get(APP_ID)],
                emojis: [], stickers: [], features: [], threads: [], voice_states: [], presences: [],
                stage_instances: [], guild_scheduled_events: [], soundboard_sounds: [],
                joined_at: "2024-01-01T00:00:00.000Z",
                preferred_locale: "en-US",
            });
        });
    }

    private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk);
        const text = Buffer.concat(chunks).toString();
        const url = new URL(req.url!, "http://localhost");
        const request = { method: req.method!, path: decodeURIComponent(url.pathname).replace(/^\/api\/v\d+/, ""), body: text ? JSON.parse(text) : undefined };
        this.requests.push(request);

        const failure = this.failures.get(`${request.method} ${request.path}`);
        const [status, body] = failure
            ? [failure.status, { code: failure.code, message: "expected test error" }]
            : this.answer(request, url.searchParams);
        res.writeHead(status, body === undefined ? {} : { "Content-Type": "application/json" });
        res.end(body === undefined ? undefined : JSON.stringify(body));
    }

    private refuse(problems: string[]): [number, unknown] {
        this.problems.push(...problems);
        return [400, { code: 50035, message: problems.join(", ") }];
    }

    private saveMessage(key: string, payload: any, isEdit = false): { problems: string[]; message: any } {
        const existing = this.messages.get(key);
        const problems = findMessageProblems(payload, isEdit && isV2(existing?.flags));
        const base = existing ?? {
            id: this.id(), channel_id: CHANNEL_ID, author: this.user(APP_ID), type: 0, content: "", embeds: [], components: [],
            attachments: [], mentions: [], mention_roles: [], mention_everyone: false, pinned: false, tts: false,
            timestamp: new Date().toISOString(), edited_timestamp: null, flags: 0,
        };
        const message = { ...base, ...payload, flags: (existing?.flags ?? 0) | (payload.flags ?? 0) };
        if (!problems.length) this.messages.set(key, message);
        return { problems, message };
    }

    private answer({ method, path, body }: Request, query: URLSearchParams): [number, unknown] {
        if (path === "/gateway/bot") {
            const { port } = this.server.address() as AddressInfo;
            return [200, { url: `ws://127.0.0.1:${port}`, shards: 1, session_start_limit: { total: 1000, remaining: 1000, reset_after: 0, max_concurrency: 1 } }];
        }

        if (method === "PUT" && path.endsWith("/commands")) {
            return [200, body.map((command: any) => ({ id: this.id(), application_id: APP_ID, version: "1", ...command }))];
        }

        const callback = path.match(/^\/interactions\/(\d+)\/[^/]+\/callback$/);
        if (callback) return this.answerCallback(callback[1], body, query);

        const webhook = path.match(/^\/webhooks\/\d+\/token-(\d+)(\/messages\/@original)?$/);
        if (webhook) {
            const [, interactionId, isOriginal] = webhook;
            if (method === "GET") return [200, this.messages.get(interactionId)];
            // The first follow-up after a deferred reply fills in that reply.
            const isDeferred = this.messages.get(interactionId)?.flags & MessageFlags.Loading;
            const key = isOriginal || isDeferred ? interactionId : `${interactionId}-${this.id()}`;
            if (isDeferred) this.messages.delete(key);
            const { problems, message } = this.saveMessage(key, body, Boolean(isOriginal) && !isDeferred);
            return problems.length ? this.refuse(problems) : [200, message];
        }

        const member = path.match(/^\/guilds\/\d+\/members\/(\d+)$/);
        if (member) {
            if (!this.members.has(member[1])) return [404, { code: 10007, message: "Unknown Member" }];
            return method === "DELETE" ? [204, undefined] : [200, { ...this.members.get(member[1]), ...body }];
        }

        if (/^\/guilds\/\d+\/bans\/\d+$/.test(path)) return [204, undefined];
        this.problems.push(`unexpected request: ${method} ${path}`);
        return [404, { code: 0, message: "Not found" }];
    }

    private answerCallback(id: string, { type, data }: any, query: URLSearchParams): [number, unknown] {
        if (this.answered.has(id)) {
            this.problems.push("interaction answered twice");
            return [400, { code: 40060, message: "Interaction has already been acknowledged." }];
        }

        let message: any;
        if (type === 4) {
            const saved = this.saveMessage(id, data);
            if (saved.problems.length) return this.refuse(saved.problems);
            message = saved.message;
        } else if (type === 5) {
            this.messages.set(id, { flags: (data?.flags ?? 0) | MessageFlags.Loading });
        } else if (type === 7) {
            // Edits of a message that already uses Components V2.
            const problems = findMessageProblems(data, true);
            if (problems.length) return this.refuse(problems);
            message = this.saveMessage(id, data).message;
        } else if (type === 9) {
            const problems = findModalProblems(data);
            if (problems.length) return this.refuse(problems);
        } else if (type === 8 && data.choices.length > 25) {
            return this.refuse(["too many autocomplete choices"]);
        }

        this.answered.add(id);
        if (query.get("with_response") !== "true") return [204, undefined];
        return [200, { interaction: { id, type: 2 }, resource: { type, ...(message ? { message } : {}) } }];
    }
}
