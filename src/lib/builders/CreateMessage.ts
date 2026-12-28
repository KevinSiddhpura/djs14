import {
    ActionRowBuilder,
    ComponentType,
    ContainerBuilder,
    EmbedBuilder,
    MessageFlags,
    type APIMessageTopLevelComponent,
    type BaseMessageOptions,
    type EmbedData,
    type Message,
    type MessageActionRowComponentBuilder,
    type MessageEditOptions,
    type MessageMentionOptions,
} from "discord.js";
import safeReply, { type ReplyTarget } from "../utils/safeReply";
import CreateComponents from "./CreateComponents";
import CreateContainer from "./CreateContainer";
import CreateEmbed from "./CreateEmbed";

export type EmbedInput = CreateEmbed | EmbedBuilder | EmbedData;
type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;
type TopLevelBuilder = Row | ContainerBuilder;

/** A row, the row shorthand `[buttonA, buttonB]`, or a container for Components V2. */
export type ComponentInput =
    | CreateContainer
    | ContainerBuilder
    | ActionRowBuilder<MessageActionRowComponentBuilder>
    | CreateComponents
    | MessageActionRowComponentBuilder[];
export type FileInput = NonNullable<BaseMessageOptions["files"]>[number];

export interface CreateMessageOptions {
    content?: string;
    embeds?: EmbedInput[];
    components?: ComponentInput[];
    files?: FileInput[];
    /** Existing attachments to keep when the built payload is used to edit a message. */
    attachments?: MessageEditOptions["attachments"];
    allowedMentions?: MessageMentionOptions;
    flags?: number;
    ephemeral?: boolean;
    /** Make send() return the sent message when replying to an interaction. */
    fetchReply?: boolean;
}

export interface BuiltMessage {
    content?: string;
    embeds?: EmbedBuilder[];
    components?: TopLevelBuilder[];
    files?: FileInput[];
    /** Existing attachments to keep when the built payload is used to edit a message. */
    attachments?: MessageEditOptions["attachments"];
    allowedMentions?: MessageMentionOptions;
    flags?: number;
}

/** Count components the way Discord does: collapsible items and menu groups are free, their contents are not. */
function measure(components: APIMessageTopLevelComponent[]): { count: number; textLength: number } {
    let count = 0;
    let textLength = 0;

    const visit = (value: unknown): void => {
        if (Array.isArray(value)) {
            value.forEach(visit);
            return;
        }
        if (!value || typeof value !== "object") return;

        const { type, content, components: children, accessory, items, groups } = value as Record<string, unknown>;
        if (type !== undefined) count++;
        if (type === ComponentType.TextDisplay) textLength += String(content).length;
        [children, accessory, groups, type === ComponentType.Collapsible ? items : null].forEach(visit);
    };

    visit(components);
    return { count, textLength };
}

class CreateMessage {
    private _content?: string;
    private _embeds: EmbedBuilder[] = [];
    private _components: TopLevelBuilder[] = [];
    private _files: FileInput[] = [];
    private _attachments?: MessageEditOptions["attachments"];
    private _allowedMentions?: MessageMentionOptions;
    private _flags: number;
    private _ephemeral: boolean;
    private _fetchReply: boolean;

    constructor(options: CreateMessageOptions = {}) {
        this._content = options.content;
        this._attachments = options.attachments;
        this._allowedMentions = options.allowedMentions;
        this._flags = options.flags ?? 0;
        this._ephemeral = options.ephemeral ?? false;
        this._fetchReply = options.fetchReply ?? false;

        if (options.embeds) this.embeds(options.embeds);
        if (options.components) this.components(options.components);
        if (options.files) this.files(options.files);
    }

    content(value: string): this {
        this._content = value;
        return this;
    }

    embed(value: EmbedInput): this {
        if (value instanceof CreateEmbed) this._embeds.push(value.build());
        else if (value instanceof EmbedBuilder) this._embeds.push(value);
        else this._embeds.push(new EmbedBuilder(value));
        return this;
    }

    embeds(values: EmbedInput[]): this {
        for (const value of values) this.embed(value);
        return this;
    }

    component(value: ComponentInput): this {
        if (Array.isArray(value)) this._components.push(CreateComponents.row(value));
        else if (value instanceof CreateComponents) this._components.push(...value.build());
        else if (value instanceof CreateContainer) this._components.push(value.build());
        else this._components.push(value);
        return this;
    }

    components(values: ComponentInput[]): this {
        for (const value of values) this.component(value);
        return this;
    }

    file(value: FileInput): this {
        this._files.push(value);
        return this;
    }

    files(values: FileInput[]): this {
        this._files.push(...values);
        return this;
    }

    allowedMentions(value: MessageMentionOptions): this {
        this._allowedMentions = value;
        return this;
    }

    ephemeral(value = true): this {
        this._ephemeral = value;
        return this;
    }

    fetchReply(value = true): this {
        this._fetchReply = value;
        return this;
    }

    clearEmbeds(): this {
        this._embeds = [];
        return this;
    }

    clearComponents(): this {
        this._components = [];
        return this;
    }

    clearFiles(): this {
        this._files = [];
        return this;
    }

    private isComponentsV2(): boolean {
        return (
            Boolean(this._flags & MessageFlags.IsComponentsV2) ||
            this._components.some(
                (component) =>
                    !(component instanceof ActionRowBuilder) ||
                    component.components.some(({ data }) => data.type === ComponentType.OverflowMenu)
            )
        );
    }

    validate(): this {
        if (this._content && this._content.length > 2000) {
            throw new Error("CreateMessage: content exceeds 2000 characters");
        }

        if (this._embeds.length > 10) {
            throw new Error("CreateMessage: embeds exceed Discord limit (10)");
        }

        if (this.isComponentsV2()) {
            if (this._content || this._embeds.length) {
                throw new Error("CreateMessage: containers and overflow menus can't be combined with content or embeds");
            }

            const { count, textLength } = measure(this._components.map((component) => component.toJSON()));
            if (count > 40) throw new Error(`CreateMessage: ${count} components exceed Discord limit (40)`);
            if (textLength > 4000) throw new Error("CreateMessage: text exceeds 4000 characters");
        }

        return this;
    }

    /** Plain payload for discord.js methods such as reply(), update() and send(). */
    build(): BuiltMessage {
        this.validate();

        const isComponentsV2 = this.isComponentsV2();
        let flags = this._flags;
        if (this._ephemeral) flags |= MessageFlags.Ephemeral;
        if (isComponentsV2) flags |= MessageFlags.IsComponentsV2;

        return {
            content: this._content,
            embeds: this._embeds.length ? this._embeds : undefined,
            components: this._components.length ? this._components : undefined,
            files: this._files.length ? this._files : undefined,
            attachments: this._attachments,
            // Unlike embeds, text in containers pings by default. Keep that opt-in.
            allowedMentions: this._allowedMentions ?? (isComponentsV2 ? { parse: [] } : undefined),
            flags: flags || undefined,
        };
    }

    async send(target: ReplyTarget): Promise<Message | null> {
        return safeReply(target, { ...this.build(), fetchReply: this._fetchReply });
    }
}

export default CreateMessage;
