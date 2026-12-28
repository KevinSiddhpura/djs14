import type { Client, MessageComponentInteraction } from "discord.js";
import logger from "../../lib/utils/logger";

export type ComponentCallback<T extends MessageComponentInteraction = MessageComponentInteraction> = (client: Client<true>, interaction: T) => unknown;

function isIgnorableInteractionError(error: any): boolean {
    if (!error) return false;

    if (error.code === 10062 || error.code === 40060) return true;

    const text = `${error.name || ""} ${error.message || ""}`.toLowerCase();
    return text.includes("unknown interaction") || text.includes("already been acknowledged");
}

class ComponentHandler {
    private readonly handlers = new Map<string, ComponentCallback<any>>();
    private readonly prefixHandlers = new Map<string, ComponentCallback<any>>();

    register<T extends MessageComponentInteraction>(customId: string, handler: ComponentCallback<T>) {
        this.handlers.set(customId, handler);
        return this;
    }

    unregister(customId: string) {
        this.handlers.delete(customId);
        return this;
    }

    registerPrefix<T extends MessageComponentInteraction>(prefix: string, handler: ComponentCallback<T>) {
        this.prefixHandlers.set(prefix, handler);
        return this;
    }

    unregisterPrefix(prefix: string) {
        this.prefixHandlers.delete(prefix);
        return this;
    }

    has(customId: string): boolean {
        return this.handlers.has(customId) || [...this.prefixHandlers.keys()].some((prefix) => customId.startsWith(prefix));
    }

    async handle(client: Client<true>, interaction: MessageComponentInteraction): Promise<boolean> {
        const handler = this.handlers.get(interaction.customId);
        const prefixHandler = handler
            ? null
            : [...this.prefixHandlers.entries()].find(([prefix]) => interaction.customId.startsWith(prefix))?.[1];

        const resolvedHandler = handler || prefixHandler;
        if (!resolvedHandler) return false;

        try {
            await resolvedHandler(client, interaction);
            return true;
        } catch (error) {
            if (isIgnorableInteractionError(error)) return true;
            logger.error(error);
            return true;
        }
    }
}

export default new ComponentHandler();
