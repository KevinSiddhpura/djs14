import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    UserSelectMenuBuilder,
    RoleSelectMenuBuilder,
    ChannelSelectMenuBuilder,
    MentionableSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
    MenuActionItemBuilder,
    MenuActionItemStyle,
    OverflowMenuBuilder,
    OverflowMenuGroupBuilder,
    type APIMessageComponentEmoji,
    type APISelectMenuOption,
    type ChannelType,
    type ComponentEmojiResolvable,
    type MessageActionRowComponentBuilder,
    type SelectMenuComponentOptionData,
} from "discord.js";

type ActionButtonStyle = Exclude<ButtonStyle, ButtonStyle.Link | ButtonStyle.Premium>;

interface ButtonBaseOptions {
    label?: string;
    emoji?: ComponentEmojiResolvable;
    disabled?: boolean;
}

export interface ButtonOptions extends ButtonBaseOptions {
    customId: string;
    style?: ActionButtonStyle;
}

export interface LinkButtonOptions extends ButtonBaseOptions {
    url: string;
}

interface OverflowItemBase {
    label: string;
    description?: string;
    emoji?: APIMessageComponentEmoji;
    disabled?: boolean;
}

/** An action handled by componentHandler, or a link. */
export type OverflowItem = OverflowItemBase & ({ customId: string; danger?: boolean } | { url: string });

export interface OverflowGroup {
    label?: string;
    items: OverflowItem[];
}

export interface MenuOptions {
    customId: string;
    placeholder?: string;
    minValues?: number;
    maxValues?: number;
    /** Messages only. */
    disabled?: boolean;
    /** Modals only. */
    required?: boolean;
}

export interface StringMenuOptions extends MenuOptions {
    options?: (APISelectMenuOption | SelectMenuComponentOptionData)[];
}

export interface ChannelMenuOptions extends MenuOptions {
    channelTypes?: ChannelType[];
}

export interface TextInputOptions {
    customId: string;
    label?: string;
    style?: TextInputStyle;
    placeholder?: string;
    required?: boolean;
    minLength?: number;
    maxLength?: number;
    value?: string;
}

type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;

function buildOverflowItem(options: OverflowItem): MenuActionItemBuilder {
    const item = new MenuActionItemBuilder().setLabel(options.label);

    if ("url" in options) item.setStyle(MenuActionItemStyle.Link).setURL(options.url);
    else item.setStyle(options.danger ? MenuActionItemStyle.Danger : MenuActionItemStyle.Default).setCustomId(options.customId);

    if (options.description) item.setDescription(options.description);
    if (options.emoji) item.setEmoji(options.emoji);
    if (options.disabled) item.setDisabled(true);
    return item;
}

class CreateComponents {
    private readonly rows: Row[] = [];

    static button({ customId, label, emoji, style = ButtonStyle.Secondary, disabled = false }: ButtonOptions) {
        const button = new ButtonBuilder().setCustomId(customId).setStyle(style).setDisabled(disabled);
        if (label) button.setLabel(label);
        if (emoji) button.setEmoji(emoji);
        return button;
    }

    static linkButton({ url, label, emoji, disabled = false }: LinkButtonOptions) {
        const button = new ButtonBuilder().setURL(url).setStyle(ButtonStyle.Link).setDisabled(disabled);
        if (label) button.setLabel(label);
        if (emoji) button.setEmoji(emoji);
        return button;
    }

    static stringMenu({ customId, placeholder, minValues, maxValues, options = [], disabled, required }: StringMenuOptions) {
        const menu = new StringSelectMenuBuilder().setCustomId(customId);
        if (disabled) menu.setDisabled(true);
        if (required !== undefined) menu.setRequired(required);
        if (placeholder) menu.setPlaceholder(placeholder);
        if (typeof minValues === "number") menu.setMinValues(minValues);
        if (typeof maxValues === "number") menu.setMaxValues(maxValues);
        if (options.length) menu.addOptions(options);
        return menu;
    }

    static userMenu({ customId, placeholder, minValues, maxValues, disabled, required }: MenuOptions) {
        const menu = new UserSelectMenuBuilder().setCustomId(customId);
        if (disabled) menu.setDisabled(true);
        if (required !== undefined) menu.setRequired(required);
        if (placeholder) menu.setPlaceholder(placeholder);
        if (typeof minValues === "number") menu.setMinValues(minValues);
        if (typeof maxValues === "number") menu.setMaxValues(maxValues);
        return menu;
    }

    static roleMenu({ customId, placeholder, minValues, maxValues, disabled, required }: MenuOptions) {
        const menu = new RoleSelectMenuBuilder().setCustomId(customId);
        if (disabled) menu.setDisabled(true);
        if (required !== undefined) menu.setRequired(required);
        if (placeholder) menu.setPlaceholder(placeholder);
        if (typeof minValues === "number") menu.setMinValues(minValues);
        if (typeof maxValues === "number") menu.setMaxValues(maxValues);
        return menu;
    }

    static channelMenu({ customId, placeholder, channelTypes, minValues, maxValues, disabled, required }: ChannelMenuOptions) {
        const menu = new ChannelSelectMenuBuilder().setCustomId(customId);
        if (disabled) menu.setDisabled(true);
        if (required !== undefined) menu.setRequired(required);
        if (placeholder) menu.setPlaceholder(placeholder);
        if (Array.isArray(channelTypes) && channelTypes.length) menu.setChannelTypes(channelTypes);
        if (typeof minValues === "number") menu.setMinValues(minValues);
        if (typeof maxValues === "number") menu.setMaxValues(maxValues);
        return menu;
    }

    static mentionableMenu({ customId, placeholder, minValues, maxValues, disabled, required }: MenuOptions) {
        const menu = new MentionableSelectMenuBuilder().setCustomId(customId);
        if (disabled) menu.setDisabled(true);
        if (required !== undefined) menu.setRequired(required);
        if (placeholder) menu.setPlaceholder(placeholder);
        if (typeof minValues === "number") menu.setMinValues(minValues);
        if (typeof maxValues === "number") menu.setMaxValues(maxValues);
        return menu;
    }

    /**
     * A button that opens a menu of up to 8 actions. It only works in Components V2 messages,
     * and can sit next to buttons but not select menus.
     */
    static overflowMenu(groups: OverflowGroup[]): OverflowMenuBuilder {
        return new OverflowMenuBuilder().addGroups(
            groups.map(({ label, items }) => {
                const group = new OverflowMenuGroupBuilder().addComponents(items.map(buildOverflowItem));
                if (label) group.setLabel(label);
                return group;
            })
        );
    }

    static textInput({ customId, style = TextInputStyle.Short, placeholder, required = true, minLength, maxLength, value }: Omit<TextInputOptions, "label">) {
        const input = new TextInputBuilder().setCustomId(customId).setStyle(style).setRequired(required);
        if (placeholder) input.setPlaceholder(placeholder);
        if (typeof minLength === "number") input.setMinLength(minLength);
        if (typeof maxLength === "number") input.setMaxLength(maxLength);
        if (value) input.setValue(value);
        return input;
    }

    static row(components: MessageActionRowComponentBuilder[] = []): Row {
        const row = new ActionRowBuilder<MessageActionRowComponentBuilder>();
        if (components.length) row.addComponents(...components);
        return row;
    }

    addRow(components: MessageActionRowComponentBuilder[] = []): this {
        this.rows.push(CreateComponents.row(components));
        return this;
    }

    build(): Row[] {
        return this.rows;
    }
}

export default CreateComponents;
