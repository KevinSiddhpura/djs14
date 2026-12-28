import type { ClientEvents } from "discord.js";

export interface AddonEventOptions<Name extends keyof ClientEvents> {
  /** Discord.js event name, such as 'messageCreate'. */
  name: Name;
  /** Listen only once. */
  once?: boolean;
  execute: (...args: ClientEvents[Name]) => unknown;
  description?: string;
  /** Name of the addon that owns this event. */
  owner?: string;
}

/**
 * AddonEvent - Event class for addon developers
 * Makes it easy to define event listeners with proper structure
 *
 * Usage:
 * new AddonEvent({
 *   name: 'messageCreate',
 *   once: false,
 *   execute: async (message) => {
 *     console.log('Message received!');
 *   }
 * });
 */
class AddonEvent<Name extends keyof ClientEvents = any> {
  readonly name: Name;
  readonly once: boolean;
  readonly execute: (...args: ClientEvents[Name]) => unknown;
  readonly description: string;
  readonly addon: string;

  constructor(options: AddonEventOptions<Name>) {
    const { name, once = false, execute, description = '', owner = 'Unknown Addon' } = options;

    // Validate required fields
    if (!name) throw new Error('AddonEvent: Missing required field "name"');
    if (!execute) throw new Error('AddonEvent: Missing required field "execute"');
    if (typeof execute !== 'function') throw new Error('AddonEvent: "execute" must be a function');

    this.name = name;
    this.once = once;
    this.execute = execute;
    this.description = description;
    this.addon = owner;
  }

  /**
   * Validate event structure
   */
  validate() {
    const errors: string[] = [];

    if (!this.name) errors.push('Missing event name');
    if (!this.execute || typeof this.execute !== 'function') errors.push('Missing or invalid execute function');
    if (typeof this.once !== 'boolean') errors.push('Invalid "once" value - must be boolean');

    return {
      valid: errors.length === 0,
      errors
    };
  }

  /**
   * Get event metadata
   */
  getMetadata() {
    return {
      name: this.name,
      once: this.once,
      description: this.description,
      addon: this.addon
    };
  }
}

export default AddonEvent;
