import type { Client } from 'discord.js';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import util from 'node:util';
import type Addon from '../lib/utils/addonBase';
import type { AddonConfig, AddonMetadata } from '../lib/utils/addonBase';
import logger from '../lib/utils/logger';
import { isModuleFile, loadModule } from '../lib/utils/modules';
import Command, { getCollection } from './command';

interface AddonListener {
    name: string;
    handler: (...args: any[]) => unknown;
}

export interface AddonInfo extends AddonMetadata {
    commands: number;
    events: number;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * AddonHandler - Manages loading, registering, and handling addons
 */
class AddonHandler {
    // All maps are keyed by the addon file name.
    private readonly addons = new Map<string, Addon>();
    private readonly addonConfig = new Map<string, AddonConfig>();
    private readonly commandListeners = new Map<string, string[]>();
    private readonly eventListeners = new Map<string, AddonListener[]>();
    private readonly configPath = path.join(process.cwd(), 'data', 'addons');

    /** By default, addons are loaded from addons/ in development and dist/addons/ once built. */
    constructor(
        private readonly client: Client<true>,
        private readonly addonsPath = path.join(__dirname, '..', '..', 'addons'),
    ) {}

    /**
     * Initialize addon system - creates directories and loads addons
     */
    async initialize(): Promise<boolean> {
        try {
            // Create directories if they don't exist
            await fs.mkdir(this.addonsPath, { recursive: true });
            await fs.mkdir(this.configPath, { recursive: true });

            logger.info('AddonHandler', 'Addon system initialized');
            return true;
        } catch (error) {
            logger.error('AddonHandler', `Failed to initialize: ${errorMessage(error)}`);
            return false;
        }
    }

    /** Names of the addon files on disk, without their extension. */
    private async findAddonFiles(): Promise<string[]> {
        const files = await fs.readdir(this.addonsPath);
        return files.filter(isModuleFile).map((file) => path.parse(file).name);
    }

    /**
     * Load all addons from addons folder
     */
    async loadAddons(): Promise<number> {
        try {
            for (const name of await this.findAddonFiles()) await this.loadAddon(name);

            logger.info('AddonHandler', `Loaded ${this.addons.size} addon(s)`);
            return this.addons.size;
        } catch (error) {
            logger.error('AddonHandler', `Failed to load addons: ${errorMessage(error)}`);
            return 0;
        }
    }

    /**
     * Match the addons folder: reload what is loaded, load new files and drop deleted ones.
     */
    async reloadAll(): Promise<{ loaded: string[]; failed: string[] }> {
        for (const name of [...this.addons.keys()]) await this.unloadAddon(name);

        const loaded: string[] = [];
        const failed: string[] = [];
        for (const name of await this.findAddonFiles()) {
            const isLoaded = await this.loadAddon(name);
            const isReady = isLoaded && (!this.addonConfig.get(name)?.enabled || (await this.enableAddon(name)));
            (isReady ? loaded : failed).push(name);
        }
        return { loaded, failed };
    }

    /**
     * Load a single addon by name
     */
    async loadAddon(addonName: string): Promise<boolean> {
        try {
            // Check if already loaded
            if (this.addons.has(addonName)) {
                logger.warn('AddonHandler', `Addon already loaded: ${addonName}`);
                return false;
            }

            const addonPath = path.join(this.addonsPath, addonName);

            // Load addon file, skipping the module cache so reloads pick up changes
            const AddonClass = loadModule<new () => Addon>(addonPath, { fresh: true });
            const addon = new AddonClass();

            // Validate addon
            const validation = addon.validate();
            if (!validation.valid) {
                logger.error('AddonHandler', `Addon validation failed (${addonName}): ${validation.errors.join(', ')}`);
                return false;
            }

            // Load or create addon config
            await this.loadAddonConfig(addonName, addon);

            // Store addon
            this.addons.set(addonName, addon);

            // Call lifecycle hook
            await addon.onLoad(this.client);

            logger.info('AddonHandler', `Loaded addon: ${addon.metadata.name} v${addon.metadata.version}`);
            return true;
        } catch (error) {
            logger.error('AddonHandler', `Failed to load addon ${addonName}: ${errorMessage(error)}`);
            return false;
        }
    }

    /**
     * Load or create addon configuration
     */
    async loadAddonConfig(addonName: string, addon: Addon): Promise<AddonConfig> {
        try {
            const configFile = path.join(this.configPath, `${addonName}.config.js`);
            const legacyConfigFile = path.join(this.configPath, `${addonName}.json`);
            const defaults = this.buildDefaultConfig(addon);

            let loadedConfig: Partial<AddonConfig>;

            // A config that exists but can't be read stops the load, so edits are never overwritten with defaults.
            if (existsSync(configFile)) {
                loadedConfig = loadModule<Partial<AddonConfig>>(configFile, { fresh: true });
            } else if (existsSync(legacyConfigFile)) {
                const legacy = JSON.parse(await fs.readFile(legacyConfigFile, 'utf-8'));
                loadedConfig = {
                    enabled: legacy.enabled,
                    config: legacy.customConfig || legacy.config || {},
                    lang: legacy.lang || {}
                };
                logger.info('AddonHandler', `Migrated legacy JSON config for ${addonName} to JS`);
            } else {
                loadedConfig = defaults;
                logger.info('AddonHandler', `Created JS config for ${addonName}`);
            }

            const mergedConfig = this.mergeAddonConfig(defaults, loadedConfig);
            await this.saveAddonConfig(addonName, mergedConfig);
            addon.loadConfig(mergedConfig);
            this.addonConfig.set(addonName, mergedConfig);
            return mergedConfig;
        } catch (error) {
            logger.error('AddonHandler', `Failed to load config for ${addonName}: ${errorMessage(error)}`);
            throw error;
        }
    }

    /**
     * Unload an addon and clean up
     */
    async unloadAddon(addonName: string): Promise<boolean> {
        try {
            const addon = this.addons.get(addonName);
            if (!addon) {
                logger.warn('AddonHandler', `Addon not loaded: ${addonName}`);
                return false;
            }

            // Unregister commands and events
            await this.unregisterAddonHandlers(addonName);

            // Remove from maps first, so an error in the hook can't block a reload
            this.addons.delete(addonName);
            this.addonConfig.delete(addonName);

            // Call lifecycle hook
            await addon.onUnload(this.client);

            logger.info('AddonHandler', `Unloaded addon: ${addon.metadata.name}`);
            return true;
        } catch (error) {
            logger.error('AddonHandler', `Failed to unload addon ${addonName}: ${errorMessage(error)}`);
            return false;
        }
    }

    /**
     * Enable addon and register its handlers
     */
    async enableAddon(addonName: string): Promise<boolean> {
        try {
            const addon = this.addons.get(addonName);
            if (!addon) throw new Error('Addon not loaded');

            const config = this.addonConfig.get(addonName);
            if (!config) throw new Error('Addon config not found');

            // Register commands and events only once.
            if (!this.commandListeners.has(addonName) && !(await this.registerAddonHandlers(addonName))) {
                return false;
            }

            config.enabled = true;
            await this.saveAddonConfig(addonName, config);

            // Call lifecycle hook
            await addon.onEnable(this.client);

            logger.info('AddonHandler', `Enabled addon: ${addon.metadata.name}`);
            return true;
        } catch (error) {
            logger.error('AddonHandler', `Failed to enable addon ${addonName}: ${errorMessage(error)}`);
            return false;
        }
    }

    /**
     * Disable addon and unregister its handlers
     */
    async disableAddon(addonName: string): Promise<boolean> {
        try {
            const addon = this.addons.get(addonName);
            if (!addon) throw new Error('Addon not loaded');

            const config = this.addonConfig.get(addonName);
            if (!config) throw new Error('Addon config not found');

            config.enabled = false;
            await this.saveAddonConfig(addonName, config);

            // Unregister commands and events
            await this.unregisterAddonHandlers(addonName);

            // Call lifecycle hook
            await addon.onDisable(this.client);

            logger.info('AddonHandler', `Disabled addon: ${addon.metadata.name}`);
            return true;
        } catch (error) {
            logger.error('AddonHandler', `Failed to disable addon ${addonName}: ${errorMessage(error)}`);
            return false;
        }
    }

    /**
     * Reload an addon
     */
    async reloadAddon(addonName: string): Promise<boolean> {
        try {
            const wasEnabled = this.addonConfig.get(addonName)?.enabled || false;
            await this.unloadAddon(addonName);
            if (!(await this.loadAddon(addonName))) return false;
            if (wasEnabled && !(await this.enableAddon(addonName))) return false;

            logger.info('AddonHandler', `Reloaded addon: ${addonName}`);
            return true;
        } catch (error) {
            logger.error('AddonHandler', `Failed to reload addon ${addonName}: ${errorMessage(error)}`);
            return false;
        }
    }

    /**
     * Register addon commands and events
     */
    async registerAddonHandlers(addonName: string): Promise<boolean> {
        const registry = getCollection();
        const before = new Set(registry.keys());

        try {
            const addon = this.addons.get(addonName);
            if (!addon) throw new Error('Addon not found');

            // Creating a command adds it to the registry, unless it is invalid or its name is taken.
            const commands = addon.getCommands();
            if (!Array.isArray(commands)) throw new Error('getCommands() must return an array');

            for (const command of commands) {
                if (!(command instanceof Command)) throw new Error('getCommands() must return AddonCommand objects');
                if (registry.get(command.name) !== command) {
                    throw new Error(`Command ${command.name} is invalid or its name is already in use`);
                }
                command.addon = addonName;
            }

            const events = addon.getEvents();
            if (!Array.isArray(events)) throw new Error('getEvents() must return an array');

            const listeners = events.map((event): AddonListener & { once: boolean } => {
                if (!event.name) throw new Error('Event missing name');
                if (typeof event.execute !== 'function') throw new Error(`Event ${event.name} missing execute function`);

                const handler = async (...args: any[]) => {
                    try {
                        await event.execute(...args);
                    } catch (error) {
                        logger.error('AddonHandler', `Event error in ${addonName} (${event.name}): ${errorMessage(error)}`);
                    }
                };

                return { name: event.name, handler, once: event.once };
            });

            for (const { name, handler, once } of listeners) {
                if (once) this.client.once(name, handler);
                else this.client.on(name, handler);
            }

            this.commandListeners.set(addonName, commands.map((command) => command.name));
            this.eventListeners.set(addonName, listeners);

            logger.info('AddonHandler', `Registered handlers for ${addonName}: ${commands.length} commands, ${events.length} events`);
            return true;
        } catch (error) {
            // Drop whatever this addon added before it failed.
            for (const name of [...registry.keys()]) {
                if (!before.has(name)) registry.delete(name);
            }

            logger.error('AddonHandler', `Failed to register handlers for ${addonName}: ${errorMessage(error)}`);
            return false;
        }
    }

    /**
     * Unregister addon commands and events
     */
    async unregisterAddonHandlers(addonName: string): Promise<void> {
        for (const name of this.commandListeners.get(addonName) ?? []) getCollection().delete(name);
        this.commandListeners.delete(addonName);

        for (const { name, handler } of this.eventListeners.get(addonName) ?? []) this.client.off(name, handler);
        this.eventListeners.delete(addonName);

        logger.info('AddonHandler', `Unregistered handlers for ${addonName}`);
    }

    /**
     * Save addon configuration to file
     */
    async saveAddonConfig(addonName: string, config: AddonConfig): Promise<boolean> {
        try {
            const configFile = path.join(this.configPath, `${addonName}.config.js`);
            const jsContent = this.serializeConfigModule(config);

            await fs.writeFile(configFile, jsContent, 'utf-8');
            this.addonConfig.set(addonName, config);
            return true;
        } catch (error) {
            logger.error('AddonHandler', `Failed to save config for ${addonName}: ${errorMessage(error)}`);
            return false;
        }
    }

    /**
     * Build default config from addon implementation.
     */
    buildDefaultConfig(addon: Addon): AddonConfig {
        const { enabled, config, lang } = addon.buildConfig();

        return {
            enabled: enabled ?? addon.metadata.enabled,
            config: config ?? {},
            lang: lang ?? {}
        };
    }

    /**
     * Merge config with defaults while preserving unknown top-level keys.
     */
    mergeAddonConfig(defaults: AddonConfig, incoming: Partial<AddonConfig>): AddonConfig {
        return {
            ...defaults,
            ...incoming,
            enabled: typeof incoming.enabled === 'boolean' ? incoming.enabled : defaults.enabled,
            config: { ...defaults.config, ...incoming.config },
            lang: { ...defaults.lang, ...incoming.lang }
        };
    }

    /**
     * Serialize config object as a JavaScript module.
     */
    serializeConfigModule(config: AddonConfig): string {
        const serialized = util.inspect(config, {
            depth: null,
            colors: false,
            compact: false,
            sorted: false,
            breakLength: 100
        });

        return [
            '// Auto-generated addon config. Edit values as needed.',
            'module.exports = ' + serialized + ';',
            ''
        ].join('\n');
    }

    /**
     * Get addon metadata
     */
    getAddonMetadata(addonName: string): AddonInfo | null {
        const addon = this.addons.get(addonName);
        const config = this.addonConfig.get(addonName);

        if (!addon) return null;

        return {
            ...addon.metadata,
            enabled: config?.enabled ?? false,
            commands: (this.commandListeners.get(addonName) || []).length,
            events: (this.eventListeners.get(addonName) || []).length
        };
    }

    /**
     * Get all addons with metadata
     */
    getAllAddons(): Map<string, AddonInfo> {
        const result = new Map<string, AddonInfo>();

        for (const name of this.addons.keys()) {
            const info = this.getAddonMetadata(name);
            if (info) result.set(name, info);
        }

        return result;
    }
}

export default AddonHandler;
