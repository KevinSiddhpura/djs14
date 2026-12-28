import { DiscordAPIError, RESTJSONErrorCodes } from "discord.js";
import logger from "./logger";
import safeReply, { type ReplyTarget } from "./safeReply";

const ERROR_MESSAGE = "Something went wrong while running this. Please try again later.";

/** The interaction expired or was answered by someone else, so there is nobody left to tell. */
function isStaleInteraction(error: unknown): boolean {
    return (
        error instanceof DiscordAPIError &&
        (error.code === RESTJSONErrorCodes.UnknownInteraction ||
            error.code === RESTJSONErrorCodes.InteractionHasAlreadyBeenAcknowledged)
    );
}

/** Log an error and tell the user that something went wrong. Never throws. */
export async function handleRunError(target: ReplyTarget, error: unknown): Promise<void> {
    if (isStaleInteraction(error)) {
        logger.debug("Interaction expired or was already answered.");
        return;
    }

    logger.error(error);
    await safeReply(target, { content: ERROR_MESSAGE, ephemeral: true }).catch((replyError) => {
        logger.debug("Could not send the error reply.", replyError);
    });
}
