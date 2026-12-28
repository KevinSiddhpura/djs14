import type { Message, MessageComponentInteraction } from "discord.js";
import config from "../config";
import { CreateComponents, CreateMessage } from "../lib/builders";
import type { CreateMessageOptions } from "../lib/builders/CreateMessage";
import logger from "../lib/utils/logger";

export type Page = CreateMessage | CreateMessageOptions;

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

class Pagination {
    private readonly message: Message;
    private readonly pages: CreateMessage[];
    private readonly usersAllowed: string[];
    private currentPageIndex = 0;

    constructor(message: Message, pages: Page[], usersAllowed: string | string[]) {
        this.message = message;
        this.pages = pages.map((page) => (page instanceof CreateMessage ? page : new CreateMessage(page)));
        this.usersAllowed = Array.isArray(usersAllowed) ? usersAllowed : [usersAllowed];
    }

    private getPayload() {
        const { content, embeds, files, allowedMentions } = this.pages[this.currentPageIndex].build();
        const buttons = getButtonRow(this.currentPageIndex, this.pages.length);

        return {
            content: content || null,
            embeds: embeds ?? [],
            components: buttons.length ? [CreateComponents.row(buttons)] : [],
            files,
            allowedMentions,
        };
    }

    async paginate(): Promise<void> {
        if (!this.pages.length) {
            logger.error("Pagination: No pages were provided");
            return;
        }

        const filter = (i: MessageComponentInteraction) => this.usersAllowed.includes(i.user.id);
        const collector = this.message.createMessageComponentCollector({ filter, time: 60000 * 10 });

        collector.on("collect", async (interaction) => {
            const lastIndex = this.pages.length - 1;

            switch (interaction.customId) {
                case "paginate-first":
                    this.currentPageIndex = 0;
                    break;
                case "paginate-previous":
                    this.currentPageIndex = Math.max(this.currentPageIndex - 1, 0);
                    break;
                case "paginate-next":
                    this.currentPageIndex = Math.min(this.currentPageIndex + 1, lastIndex);
                    break;
                case "paginate-last":
                    this.currentPageIndex = lastIndex;
                    break;
                default:
                    break;
            }

            await interaction.update(this.getPayload()).catch((error) => logger.error("Pagination", error));
        });

        collector.on("end", () => {
            this.message.edit({ components: [] }).catch(() => null);
        });

        await this.message.edit(this.getPayload()).catch((error) => logger.error("Pagination", error));
    }
}

export default Pagination;
