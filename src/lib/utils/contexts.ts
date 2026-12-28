import { ApplicationIntegrationType, InteractionContextType } from "discord.js";

/** Spread into a command that works anywhere, for both server and user installs. */
export const USABLE_ANYWHERE = {
    contexts: [InteractionContextType.Guild, InteractionContextType.BotDM, InteractionContextType.PrivateChannel],
    integrationTypes: [ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall],
};
