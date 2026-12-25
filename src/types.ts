/**
 * Values both faces of this plugin agree on. The Host half owns the
 * Schemastery schema and the browser half reads the same field through its
 * synced Config reference, so the plain shape and the shipped default live
 * here instead of in either face.
 *
 * @module dsh-session-tools/types
 */

/** Agent preset ids this plugin stays out of while the Host sends no configured list. */
export const DEFAULT_HIDE_IN_PRESETS: readonly string[] = ['chat']

/** One configured value as the browser reads it. */
export interface SessionToolsConfig {
  /**
   * Agent preset ids whose Agents never receive this plugin's tools, and whose
   * composer hides the `/session-msg` command.
   */
  hideInPresets: readonly string[]
}
