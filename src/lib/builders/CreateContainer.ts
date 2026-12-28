import {
    CollapsibleBuilder,
    CollapsibleItemBuilder,
    ContainerBuilder,
    FileBuilder,
    MediaGalleryBuilder,
    SectionBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    TextDisplayBuilder,
    ThumbnailBuilder,
    type ButtonBuilder,
    type MessageActionRowComponentBuilder,
    type OverflowMenuBuilder,
    type ThumbnailSize,
} from "discord.js";
import CreateComponents from "./CreateComponents";

export interface ThumbnailOptions {
    url: string;
    /** Alt text. */
    description?: string;
    spoiler?: boolean;
    /** Discord uses a large thumbnail that shrinks on narrow screens by default. */
    size?: ThumbnailSize;
}

export interface SectionOptions {
    /** One to three blocks of Markdown. */
    text: string | string[];
    /** Shown to the right of the text. */
    accessory: ButtonBuilder | OverflowMenuBuilder | ThumbnailOptions;
}

export interface GalleryItem {
    url: string;
    /** Alt text. */
    description?: string;
    spoiler?: boolean;
}

export interface CollapsibleItemOptions {
    label: string;
    description?: string;
    /** Start open. */
    expanded?: boolean;
    /** Markdown text, or a function that adds any other content. */
    content: string | ((content: LayoutContent) => unknown);
}

function buildSection({ text, accessory }: SectionOptions): SectionBuilder {
    const section = new SectionBuilder().addTextDisplayComponents(
        [text].flat().map((content) => new TextDisplayBuilder().setContent(content))
    );

    // Builders have toJSON(), plain thumbnail options don't.
    if (!("toJSON" in accessory)) {
        const thumbnail = new ThumbnailBuilder().setURL(accessory.url);
        if (accessory.description) thumbnail.setDescription(accessory.description);
        if (accessory.spoiler) thumbnail.setSpoiler(true);
        if (accessory.size !== undefined) thumbnail.setSize(accessory.size);
        return section.setThumbnailAccessory(thumbnail);
    }

    if ("groups" in accessory) return section.setOverflowMenuAccessory(accessory);
    return section.setButtonAccessory(accessory);
}

/** Content that can go in a container or in a collapsible item. */
export class LayoutContent {
    constructor(protected readonly target: ContainerBuilder | CollapsibleItemBuilder) {}

    /** Markdown text, including headings such as `## Title`. */
    text(content: string): this {
        this.target.addTextDisplayComponents(new TextDisplayBuilder().setContent(content));
        return this;
    }

    /** Text with a button, overflow menu or thumbnail next to it. */
    section(options: SectionOptions): this {
        this.target.addSectionComponents(buildSection(options));
        return this;
    }

    separator({ divider = true, large = false } = {}): this {
        this.target.addSeparatorComponents(
            new SeparatorBuilder()
                .setDivider(divider)
                .setSpacing(large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small)
        );
        return this;
    }

    /** One to ten images or videos. Use `attachment://name.png` for files sent with the message. */
    gallery(items: GalleryItem[]): this {
        this.target.addMediaGalleryComponents(
            new MediaGalleryBuilder().addItems(
                items.map(({ url, description, spoiler }) => ({ media: { url }, description, spoiler }))
            )
        );
        return this;
    }

    /** Show a file sent with the message. */
    file(name: string, { spoiler = false } = {}): this {
        this.target.addFileComponents(new FileBuilder().setURL(`attachment://${name}`).setSpoiler(spoiler));
        return this;
    }

    /** Buttons and overflow menus, or a single select menu. */
    row(components: MessageActionRowComponentBuilder[]): this {
        this.target.addActionRowComponents(CreateComponents.row(components));
        return this;
    }
}

/**
 * A Components V2 box that holds text, images and controls.
 *
 * new CreateContainer({ color: Colors.Blurple })
 *     .text("## Title")
 *     .separator()
 *     .collapsible([{ label: "Details", content: "Hidden until opened" }]);
 */
class CreateContainer extends LayoutContent {
    declare protected readonly target: ContainerBuilder;

    constructor({ color, spoiler }: { color?: number; spoiler?: boolean } = {}) {
        const container = new ContainerBuilder();
        if (color !== undefined) container.setAccentColor(color);
        if (spoiler) container.setSpoiler(true);
        super(container);
    }

    /** One to ten parts that users can open and close. */
    collapsible(items: CollapsibleItemOptions[]): this {
        this.target.addCollapsibleComponents(
            new CollapsibleBuilder().addItems(
                items.map(({ label, description, expanded, content }) => {
                    const item = new CollapsibleItemBuilder().setLabel(label);
                    if (description) item.setDescription(description);
                    if (expanded) item.setExpanded(true);

                    const layout = new LayoutContent(item);
                    if (typeof content === "string") layout.text(content);
                    else content(layout);
                    return item;
                })
            )
        );
        return this;
    }

    build(): ContainerBuilder {
        return this.target;
    }
}

export default CreateContainer;
