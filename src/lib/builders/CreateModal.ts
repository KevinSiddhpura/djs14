import {
    LabelBuilder,
    ModalBuilder,
    type ChatInputCommandInteraction,
    type ContextMenuCommandInteraction,
    type MessageComponentInteraction,
} from "discord.js";
import CreateComponents, { type TextInputOptions } from "./CreateComponents";

export type ModalTarget = ChatInputCommandInteraction | ContextMenuCommandInteraction | MessageComponentInteraction;

class CreateModal {
    private readonly customId: string;
    private readonly title: string;
    private readonly labels: LabelBuilder[] = [];

    constructor(customId: string, title: string) {
        if (!customId) throw new Error("CreateModal: customId is required");
        if (!title) throw new Error("CreateModal: title is required");

        this.customId = customId;
        this.title = title;
    }

    textInput(options: TextInputOptions): this {
        const { label: labelText, ...inputOptions } = options;
        const input = CreateComponents.textInput(inputOptions);
        const label = new LabelBuilder()
            .setLabel(labelText || "Input")
            .setTextInputComponent(input);

        this.labels.push(label);
        return this;
    }

    label(builder: LabelBuilder): this {
        this.labels.push(builder);
        return this;
    }

    build(): ModalBuilder {
        const modal = new ModalBuilder().setCustomId(this.customId).setTitle(this.title);

        if (this.labels.length > 0) {
            modal.addLabelComponents(...this.labels);
        }

        return modal;
    }

    async show(interaction: ModalTarget): Promise<void> {
        await interaction.showModal(this.build());
    }
}

export default CreateModal;
