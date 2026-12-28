import type { Client } from 'discord.js';
import AddonCommand from './addonCommand';
import AddonEvent from './addonEvent';

export interface AddonMetadata {
  name: string;
  developer: string;
  description: string;
  version: string;
  enabled: boolean;
}

export interface AddonConfig {
  enabled: boolean;
  config: Record<string, any>;
  lang: Record<string, any>;
}

function readPath(source: Record<string, any>, keyPath: string): any {
  return keyPath
    .split('.')
    .reduce<any>((acc, key) => (acc && Object.hasOwn(acc, key) ? acc[key] : undefined), source);
}

/**
 * Base class for all addons
 * Addons extend this and override methods as needed
 *
 * Example:
 * class MyAddon extends Addon {
 *   constructor() {
 *     super({
 *       name: 'My Addon',
 *       developer: 'YourName',
 *       description: 'Does something cool',
 *       version: '1.0.0'
 *     });
 *   }
 *
 *   getCommands() {
 *     return [
 *       new AddonCommand({
 *         name: 'addon-hello',
 *         description: 'Say hello',
 *         owner: this.metadata.name,
 *         runSlash: async (client, interaction) => {
 *           await interaction.reply('Hello!');
 *         }
 *       })
 *     ];
 *   }
 *
 *   getEvents() {
 *     return [
 *       new AddonEvent({
 *         name: 'messageCreate',
 *         once: false,
 *         owner: this.metadata.name,
 *         execute: async (message) => {
 *           if (message.author.bot) return;
 *           console.log('Message received!');
 *         }
 *       })
 *     ];
 *   }
 * }
 */
class Addon {
  readonly metadata: AddonMetadata;
  /** Same object as addonConfig.config. */
  config: Record<string, any>;
  /** Same object as addonConfig.lang. */
  lang: Record<string, any>;
  protected addonConfig: AddonConfig;

  constructor(metadata: Partial<AddonMetadata> = {}) {
    this.metadata = {
      name: 'Unknown Addon',
      developer: 'Unknown',
      description: 'No description',
      version: '0.0.1',
      enabled: true,
      ...metadata
    };

    this.addonConfig = {
      enabled: this.metadata.enabled !== false,
      config: {},
      lang: {}
    };

    this.config = this.addonConfig.config;
    this.lang = this.addonConfig.lang;
  }

  /**
   * Build default addon config that will be written to data/addons/<addon>.config.js
   * Addons can override this and return any serializable object.
   */
  buildConfig(): Partial<AddonConfig> {
    return {
      enabled: this.metadata.enabled !== false,
      config: {},
      lang: {}
    };
  }

  /**
   * Called when addon is first loaded
   */
  async onLoad(client: Client<true>): Promise<void> {}

  /**
   * Called when addon is unloaded
   */
  async onUnload(client: Client<true>): Promise<void> {}

  /**
   * Called when addon is enabled
   */
  async onEnable(client: Client<true>): Promise<void> {}

  /**
   * Called when addon is disabled
   */
  async onDisable(client: Client<true>): Promise<void> {}

  /**
   * Return array of command objects this addon provides
   */
  getCommands(): AddonCommand[] {
    return [];
  }

  /**
   * Return array of event listeners this addon provides
   */
  getEvents(): AddonEvent[] {
    return [];
  }

  /**
   * Load addon configuration from file
   */
  loadConfig(incoming: Partial<AddonConfig> = {}): void {
    this.addonConfig = {
      ...this.addonConfig,
      ...incoming,
      config: {
        ...this.addonConfig.config,
        ...incoming.config
      },
      lang: {
        ...this.addonConfig.lang,
        ...incoming.lang
      }
    };

    this.config = this.addonConfig.config;
    this.lang = this.addonConfig.lang;
  }

  /**
   * Get addon configuration
   */
  getConfig(): AddonConfig {
    return this.addonConfig;
  }

  /**
   * Read a value from addonConfig.config using dot notation.
   */
  cfg(keyPath?: string, fallback?: any): any {
    if (!keyPath) return this.addonConfig.config;

    const value = readPath(this.addonConfig.config, keyPath);

    return value === undefined ? fallback : value;
  }

  /**
   * Check whether a config key exists.
   */
  hasCfg(keyPath: string): boolean {
    return this.cfg(keyPath, undefined) !== undefined;
  }

  /**
   * Read a language string from addonConfig.lang using dot notation.
   */
  t(keyPath: string, fallback = ''): string {
    if (!keyPath) return fallback;

    const value = readPath(this.addonConfig.lang, keyPath);

    if (value === undefined || value === null) return fallback;
    return String(value);
  }

  /**
   * Validate addon structure
   */
  validate(): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!this.metadata.name) errors.push('Missing addon name');
    if (!this.metadata.developer) errors.push('Missing developer');
    if (!this.metadata.version) errors.push('Missing version');
    if (typeof this.getCommands !== 'function') errors.push('Missing getCommands method');
    if (typeof this.getEvents !== 'function') errors.push('Missing getEvents method');

    return {
      valid: errors.length === 0,
      errors
    };
  }
}

export { AddonCommand, AddonEvent };
export default Addon;
