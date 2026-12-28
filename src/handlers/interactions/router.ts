import type { Client, MessageComponentInteraction, ModalSubmitInteraction } from "discord.js";
import { handleRunError } from "../../lib/utils/errors";

type RoutedInteraction = MessageComponentInteraction | ModalSubmitInteraction;
type Handler<T> = (client: Client<true>, interaction: T) => unknown;

/** Sends interactions to the handler registered for their custom ID. */
class InteractionRouter<Base extends RoutedInteraction> {
    private readonly handlers = new Map<string, Handler<any>>();
    private readonly prefixHandlers = new Map<string, Handler<any>>();

    register<T extends Base = Base>(customId: string, handler: Handler<T>): this {
        this.handlers.set(customId, handler);
        return this;
    }

    unregister(customId: string): this {
        this.handlers.delete(customId);
        return this;
    }

    /** Handle every custom ID that starts with the prefix. The longest matching prefix wins. */
    registerPrefix<T extends Base = Base>(prefix: string, handler: Handler<T>): this {
        this.prefixHandlers.set(prefix, handler);
        return this;
    }

    unregisterPrefix(prefix: string): this {
        this.prefixHandlers.delete(prefix);
        return this;
    }

    has(customId: string): boolean {
        return this.find(customId) !== undefined;
    }

    /** Returns false when nothing is registered for the custom ID. */
    async handle(client: Client<true>, interaction: Base): Promise<boolean> {
        const handler = this.find(interaction.customId);
        if (!handler) return false;

        try {
            await handler(client, interaction);
        } catch (error) {
            await handleRunError(interaction, error);
        }
        return true;
    }

    private find(customId: string): Handler<any> | undefined {
        const exact = this.handlers.get(customId);
        if (exact) return exact;

        const prefix = [...this.prefixHandlers.keys()]
            .filter((key) => customId.startsWith(key))
            .sort((a, b) => b.length - a.length)[0];
        return prefix === undefined ? undefined : this.prefixHandlers.get(prefix);
    }
}

export default InteractionRouter;
