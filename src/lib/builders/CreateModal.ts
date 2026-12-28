import {
    CheckboxBuilder,
    CheckboxGroupBuilder,
    ColorPickerBuilder,
    FileUploadBuilder,
    LabelBuilder,
    ModalBuilder,
    RadioGroupBuilder,
    TextDisplayBuilder,
    type APIRadioGroupOption,
    type ChatInputCommandInteraction,
    type ContextMenuCommandInteraction,
    type FileUploadType,
    type MessageComponentInteraction,
} from "discord.js";
import CreateComponents, {
    type ChannelMenuOptions,
    type MenuOptions,
    type StringMenuOptions,
    type TextInputOptions,
} from "./CreateComponents";

export type ModalTarget = ChatInputCommandInteraction | ContextMenuCommandInteraction | MessageComponentInteraction;

interface FieldOptions {
    customId: string;
    /** Shown above the input, up to 45 characters. */
    label: string;
    /** Shown below the label, up to 100 characters. */
    description?: string;
    /** Discord requires an answer by default. */
    required?: boolean;
}

type InField<T> = Omit<T, "label" | "disabled"> & FieldOptions;

export interface ChoiceOption {
    label: string;
    value: string;
    description?: string;
    default?: boolean;
}

export interface FileUploadOptions extends FieldOptions {
    minFiles?: number;
    maxFiles?: number;
    /** Allowed types, such as `image` or `.pdf`. */
    fileTypes?: FileUploadType[];
}

export interface CheckboxGroupOptions extends FieldOptions {
    options: ChoiceOption[];
    minValues?: number;
    maxValues?: number;
}

const MAX_COMPONENTS = 5;

/**
 * A form with up to five parts. Read the answers from `interaction.fields` in a modal handler:
 * getTextInputValue, getStringSelectValues, getSelectedUsers, getUploadedFiles, getRadioGroup,
 * getCheckboxGroup, getCheckbox and getPickedColor.
 */
class CreateModal {
    private readonly components: (LabelBuilder | TextDisplayBuilder)[] = [];

    constructor(
        private readonly customId: string,
        private readonly title: string
    ) {
        if (!customId) throw new Error("CreateModal: customId is required");
        if (!title) throw new Error("CreateModal: title is required");
    }

    /** Markdown text between the inputs. */
    text(content: string): this {
        this.components.push(new TextDisplayBuilder().setContent(content));
        return this;
    }

    textInput(options: Omit<TextInputOptions, "label"> & Omit<FieldOptions, "label"> & { label?: string }): this {
        const { label = "Input", description, ...input } = options;
        return this.field({ label, description }, (field) => field.setTextInputComponent(CreateComponents.textInput(input)));
    }

    stringMenu(options: InField<StringMenuOptions>): this {
        return this.field(options, (field) => field.setStringSelectMenuComponent(CreateComponents.stringMenu(options)));
    }

    userMenu(options: InField<MenuOptions>): this {
        return this.field(options, (field) => field.setUserSelectMenuComponent(CreateComponents.userMenu(options)));
    }

    roleMenu(options: InField<MenuOptions>): this {
        return this.field(options, (field) => field.setRoleSelectMenuComponent(CreateComponents.roleMenu(options)));
    }

    channelMenu(options: InField<ChannelMenuOptions>): this {
        return this.field(options, (field) => field.setChannelSelectMenuComponent(CreateComponents.channelMenu(options)));
    }

    mentionableMenu(options: InField<MenuOptions>): this {
        return this.field(options, (field) =>
            field.setMentionableSelectMenuComponent(CreateComponents.mentionableMenu(options))
        );
    }

    fileUpload({ minFiles, maxFiles, fileTypes, ...options }: FileUploadOptions): this {
        const upload = new FileUploadBuilder().setCustomId(options.customId).setRequired(options.required ?? true);
        if (minFiles !== undefined) upload.setMinValues(minFiles);
        if (maxFiles !== undefined) upload.setMaxValues(maxFiles);
        if (fileTypes?.length) upload.setFileTypes(fileTypes);
        return this.field(options, (field) => field.setFileUploadComponent(upload));
    }

    /** Pick one of 2 to 10 options. */
    radioGroup({ options, ...rest }: FieldOptions & { options: ChoiceOption[] }): this {
        const group = new RadioGroupBuilder()
            .setCustomId(rest.customId)
            .setRequired(rest.required ?? true)
            .addOptions(options as APIRadioGroupOption[]);
        return this.field(rest, (field) => field.setRadioGroupComponent(group));
    }

    /** Pick any of 1 to 10 options. */
    checkboxGroup({ options, minValues, maxValues, ...rest }: CheckboxGroupOptions): this {
        const group = new CheckboxGroupBuilder()
            .setCustomId(rest.customId)
            .setRequired(rest.required ?? true)
            .addOptions(options);
        if (minValues !== undefined) group.setMinValues(minValues);
        if (maxValues !== undefined) group.setMaxValues(maxValues);
        return this.field(rest, (field) => field.setCheckboxGroupComponent(group));
    }

    /** A single yes or no box. Discord can't make it required, so use a checkboxGroup with one option for that. */
    checkbox({ checked = false, ...options }: Omit<FieldOptions, "required"> & { checked?: boolean }): this {
        const checkbox = new CheckboxBuilder().setCustomId(options.customId).setDefault(checked);
        return this.field(options, (field) => field.setCheckboxComponent(checkbox));
    }

    colorPicker({ defaultColor, ...options }: FieldOptions & { defaultColor?: number }): this {
        const picker = new ColorPickerBuilder().setCustomId(options.customId).setRequired(options.required ?? true);
        if (defaultColor !== undefined) picker.setDefaultColor(defaultColor);
        return this.field(options, (field) => field.setColorPickerComponent(picker));
    }

    /** Add a label you built yourself. */
    label(builder: LabelBuilder): this {
        this.components.push(builder);
        return this;
    }

    private field(
        { label, description }: Pick<FieldOptions, "label" | "description">,
        setInput: (field: LabelBuilder) => LabelBuilder
    ): this {
        const field = new LabelBuilder().setLabel(label);
        if (description) field.setDescription(description);
        return this.label(setInput(field));
    }

    build(): ModalBuilder {
        if (!this.components.length || this.components.length > MAX_COMPONENTS) {
            throw new Error(`CreateModal: a modal needs 1 to ${MAX_COMPONENTS} parts`);
        }

        return new ModalBuilder().setCustomId(this.customId).setTitle(this.title).setComponents(this.components);
    }

    async show(interaction: ModalTarget): Promise<void> {
        await interaction.showModal(this.build());
    }
}

export default CreateModal;
