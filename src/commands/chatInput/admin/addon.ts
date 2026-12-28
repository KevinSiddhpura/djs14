import {
  ApplicationCommandOptionType,
  ButtonStyle,
  Colors,
  type Client,
  type MessageComponentInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js';
import type AddonHandler from '../../../handlers/addon';
import Command from '../../../handlers/command';
import componentHandler from '../../../handlers/interactions/componentHandler';
import { CreateComponents, CreateContainer, CreateMessage } from '../../../lib/builders';
import Utils from '../../../lib/utils';

// Custom IDs look like addon:<action>:<addon file name>.
const PREFIX = 'addon:';
const NOT_READY = 'The addon system is still starting. Try again in a moment.';

const customId = (action: string, addonName = '') => `${PREFIX}${action}:${addonName}`;

function buildPanel(addonHandler: AddonHandler, preferred?: string | null, notice?: string): CreateMessage {
  const addons = addonHandler.getAllAddons();
  const names = [...addons.keys()];
  const selected = preferred && addons.has(preferred) ? preferred : names[0];
  const addon = selected === undefined ? undefined : addons.get(selected);

  const more = CreateComponents.overflowMenu([
    {
      items: [
        { customId: customId('refresh', selected), label: 'Refresh panel' },
        { customId: customId('reload-all', selected), label: 'Reload all', description: 'Also loads new addon files' },
      ],
    },
  ]);

  const container = new CreateContainer({
    color: addon ? (addon.enabled ? Colors.Green : Colors.Orange) : Colors.Blurple,
  }).section({ text: ['## Addons', `${addons.size} loaded`], accessory: more });

  if (addon && selected !== undefined) {
    container
      .row([
        CreateComponents.stringMenu({
          customId: customId('select'),
          placeholder: 'Select an addon',
          // Discord allows 25 options. The name option of /addon reaches the rest.
          options: names.slice(0, 25).map((name) => ({
            label: addons.get(name)!.name.slice(0, 100),
            value: name,
            description: addons.get(name)!.enabled ? 'Enabled' : 'Disabled',
            default: name === selected,
          })),
        }),
      ])
      .separator()
      .text(`### ${addon.name}\n${addon.description}`)
      .text(
        [
          `**Status:** ${addon.enabled ? 'Enabled' : 'Disabled'}`,
          `**Version:** ${addon.version}`,
          `**Developer:** ${addon.developer}`,
          `**Commands:** ${addon.commands}`,
          `**Events:** ${addon.events}`,
        ].join('\n')
      )
      .row([
        CreateComponents.button({
          customId: customId('toggle', selected),
          label: addon.enabled ? 'Disable' : 'Enable',
          style: addon.enabled ? ButtonStyle.Danger : ButtonStyle.Success,
        }),
        CreateComponents.button({ customId: customId('reload', selected), label: 'Reload' }),
      ]);
  } else {
    container.text('No addons are loaded. Add a file to the addons folder, then choose **Reload all** from the menu.');
  }

  if (notice) container.separator().text(notice);
  return new CreateMessage({ components: [container] });
}

/** Run an action that can change commands, then update Discord and the panel. */
async function runAction(
  client: Client<true>,
  interaction: MessageComponentInteraction,
  addonHandler: AddonHandler,
  addonName: string,
  action: () => Promise<string>
) {
  // Updating the command list in Discord can take longer than the 3 seconds allowed for a first response.
  await interaction.deferUpdate();

  let notice = await action();
  if (!(await Utils.registerCommands(client))) {
    notice += '\nThe command list in Discord could not be updated. Check the bot logs.';
  }

  await interaction.editReply(buildPanel(addonHandler, addonName, notice).build());
}

componentHandler.registerPrefix(PREFIX, async (client, interaction) => {
  const addonHandler = client.addonHandler;
  if (!addonHandler) {
    await new CreateMessage({ content: NOT_READY, ephemeral: true }).send(interaction);
    return;
  }

  const [, action, ...rest] = interaction.customId.split(':');
  const name = rest.join(':');

  switch (action) {
    case 'select': {
      const [selected] = (interaction as StringSelectMenuInteraction).values;
      await interaction.update(buildPanel(addonHandler, selected).build());
      return;
    }

    case 'refresh':
      await interaction.update(buildPanel(addonHandler, name).build());
      return;

    case 'toggle':
      await runAction(client, interaction, addonHandler, name, async () => {
        const wasEnabled = addonHandler.getAddonMetadata(name)?.enabled;
        const success = wasEnabled ? await addonHandler.disableAddon(name) : await addonHandler.enableAddon(name);
        const verb = wasEnabled ? 'disable' : 'enable';
        return success ? `The addon was ${verb}d.` : `Could not ${verb} the addon. Check the bot logs.`;
      });
      return;

    case 'reload':
      await runAction(client, interaction, addonHandler, name, async () =>
        (await addonHandler.reloadAddon(name)) ? 'The addon was reloaded.' : 'Could not reload the addon. Check the bot logs.'
      );
      return;

    case 'reload-all':
      await runAction(client, interaction, addonHandler, name, async () => {
        const { loaded, failed } = await addonHandler.reloadAll();
        return failed.length
          ? `Loaded ${loaded.length} addon(s). These failed: ${failed.join(', ')}. Check the bot logs.`
          : `Loaded ${loaded.length} addon(s).`;
      });
      return;
  }
});

new Command({
  name: 'addon',
  category: 'Admin',
  description: 'Open interactive addon manager panel',
  adminOnly: true,
  options: [
    {
      type: ApplicationCommandOptionType.String,
      name: 'name',
      description: 'Addon to open',
      required: false,
      autocomplete: true,
    },
  ],

  runAutocomplete: async (client, interaction) => {
    const focused = interaction.options.getFocused().toLowerCase();
    const addons = [...(client.addonHandler?.getAllAddons() ?? [])];

    await interaction.respond(
      addons
        .filter(([key, { name }]) => key.toLowerCase().includes(focused) || name.toLowerCase().includes(focused))
        .slice(0, 25)
        .map(([key, { name }]) => ({ name: name.slice(0, 100), value: key }))
    );
  },

  runSlash: async (client, interaction) => {
    const addonHandler = client.addonHandler;
    if (!addonHandler) {
      await new CreateMessage({ content: NOT_READY, ephemeral: true }).send(interaction);
      return;
    }

    const name = interaction.options.getString('name');
    const notice = name && !addonHandler.getAddonMetadata(name) ? 'No addon with that name is loaded.' : undefined;
    await buildPanel(addonHandler, name, notice).ephemeral().send(interaction);
  },
});
