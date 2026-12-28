import { MessageFlags, type Message, type MessageComponentInteraction, type RepliableInteraction } from "discord.js";
import config from "../config";
import { CreateComponents, CreateMessage } from "../lib/builders";
import type { BuiltMessage, CreateMessageOptions } from "../lib/builders/CreateMessage";
import { handleRunError } from "../lib/utils/errors";
import logger from "../lib/utils/logger";

/** Pages must either all use containers or all use content and embeds. */
export type Page = CreateMessage | CreateMessageOptions;

type PagePayload = Omit<BuiltMessage, "flags"> & { flags?: MessageFlags.IsComponentsV2 };

function getButtonRow(currentPageIndex: number, pageCount: number) {
    const { toFirst, toPrevious, toNext, toLast } = config.paginationButtons;
    const isFirst = currentPageIndex === 0;
    const isLast = currentPageIndex === pageCount - 1;

    const buttons = [
        { customId: "paginate-first", disabled: isFirst, button: toFirst },
        { customId: "paginate-previous", disabled: isFirst, button: toPrevious },
        { customId: "paginate-next", disabled: isLast, button: toNext },
        { customId: "paginate-last", disabled: isLast, button: toLast },
    ];

    return buttons
        .filter(({ button }) => button.showButton)
        .map(({ customId, disabled, button: { emoji, style, label } }) =>
            CreateComponents.button({ customId, emoji, style, label: label || " ", disabled })
        );
}

/** Shows one page at a time with buttons to move between them. */
class Pagination {
    private readonly pages: CreateMessage[];
    private readonly usersAllowed: string[];
    private currentPageIndex = 0;

    /**
     * @param target The interaction or message to answer.
     * @param usersAllowed Who can use the buttons. Defaults to the user who ran the command.
     */
    constructor(
        private readonly target: RepliableInteraction | Message,
        pages: Page[],
        usersAllowed?: string | string[]
    ) {
        const owner = "author" in target ? target.author.id : target.user.id;
        this.pages = pages.map((page) => (page instanceof CreateMessage ? page : new CreateMessage(page)));
        this.usersAllowed = [usersAllowed ?? owner].flat();
    }

    private getPayload(withButtons = this.pages.length > 1): PagePayload {
        const { content, embeds, components = [], files, allowedMentions, flags = 0 } =
            this.pages[this.currentPageIndex].build();
        const buttons = withButtons ? getButtonRow(this.currentPageIndex, this.pages.length) : [];
        const shared = {
            components: buttons.length ? [...components, CreateComponents.row(buttons)] : components,
            files,
            allowedMentions,
        };

        // Components V2 messages can't have content or embeds, not even empty ones.
        return flags & MessageFlags.IsComponentsV2
            ? { ...shared, flags: MessageFlags.IsComponentsV2 }
            : { ...shared, content: content ?? "", embeds: embeds ?? [] };
    }

    /** Send the first page. Interaction replies are edited through the interaction, so this also works in DMs. */
    private async send(): Promise<{ message: Message; edit: (payload: PagePayload) => Promise<unknown> }> {
        const { target } = this;

        if ("author" in target) {
            const message = await target.reply(this.getPayload());
            return { message, edit: (payload) => message.edit(payload) };
        }

        const edit = (payload: PagePayload) => target.editReply(payload);
        if (target.deferred || target.replied) return { message: await target.editReply(this.getPayload()), edit };

        const response = await target.reply({ ...this.getPayload(), withResponse: true });
        const message = response.resource?.message;
        if (!message) throw new Error("Pagination: Discord did not return the sent message");
        return { message, edit };
    }

    async paginate(): Promise<void> {
        if (!this.pages.length) throw new Error("Pagination: No pages were provided");

        const { message, edit } = await this.send();
        if (this.pages.length === 1) return;

        // Interactions can only be edited for 15 minutes, so stop before that.
        const collector = message.createMessageComponentCollector({ time: 60000 * 10 });

        collector.on("collect", async (interaction: MessageComponentInteraction) => {
            try {
                if (!this.usersAllowed.includes(interaction.user.id)) {
                    await new CreateMessage({ content: "These buttons aren't for you.", ephemeral: true }).send(interaction);
                    return;
                }

                const lastIndex = this.pages.length - 1;
                if (interaction.customId === "paginate-first") this.currentPageIndex = 0;
                if (interaction.customId === "paginate-previous") this.currentPageIndex = Math.max(this.currentPageIndex - 1, 0);
                if (interaction.customId === "paginate-next") this.currentPageIndex = Math.min(this.currentPageIndex + 1, lastIndex);
                if (interaction.customId === "paginate-last") this.currentPageIndex = lastIndex;

                await interaction.update(this.getPayload());
            } catch (error) {
                await handleRunError(interaction, error);
            }
        });

        collector.on("end", () => {
            edit(this.getPayload(false)).catch((error) => logger.debug("Pagination", error));
        });
    }
}

export default Pagination;
