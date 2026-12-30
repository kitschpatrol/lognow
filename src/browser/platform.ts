/**
 * Browser platform adapter
 */

import type { LoggerlessTransport } from '@loglayer/transport'
import { inspect as nodeInspectExtracted } from '@kitschpatrol/node-inspect-extracted'
import { BlankTransport } from 'loglayer'
import { NJSON } from 'next-json'
import { isSupported } from 'tinyrainbow'
import type { ILogBasic, PlatformAdapter } from '../log.js'
import { getElectronBridge } from '../electron-bridge.js'
import { createLogBasicTypedTarget } from '../log.js'

/**
 * Get the terminal width.
 */
function getTerminalWidth(): number {
	// TODO reconsider
	return Number.MAX_SAFE_INTEGER
}

/**
 * When running in an Electron renderer with the `lognow/electron-preload`
 * bridge in place, forward logs to the main process. Returns undefined in a
 * plain browser so the logger degrades gracefully to console-only output.
 */
function createElectronTransport(): LoggerlessTransport | undefined {
	const bridge = getElectronBridge()
	return bridge === undefined
		? undefined
		: new BlankTransport({
				shipToLogger(params) {
					bridge.sendToMain(NJSON.stringify(params))

					// eslint-disable-next-line ts/no-unsafe-return
					return params.messages
				},
			})
}

/**
 * Check if this is a browser that isn't based on Chromium, such as Safari or
 * Firefox. Every browser's user agent starts with "Mozilla". Other runtimes,
 * like React Native and Cloudflare Workers, have a different one or none.
 */
function isOtherBrowser(): boolean {
	// eslint-disable-next-line node/no-unsupported-features/node-builtins -- Not used in Node.js
	const { navigator } = globalThis as { navigator?: { userAgent?: string } }
	const userAgent = navigator?.userAgent ?? ''
	// Emulating an iPhone in Chrome replaces the user agent, but keeps `userAgentData`
	const isChromium =
		userAgent.includes('Chrome/') || (navigator !== undefined && 'userAgentData' in navigator)
	return userAgent.startsWith('Mozilla/') && !isChromium
}

/**
 * Check if a log target can show ANSI colors. Only the consoles of Chromium
 * browsers do. Tinyrainbow checks for those too, but not in web workers or if a
 * bundler defines `process`.
 */
function isColorSupported(target: ILogBasic): boolean {
	const { type } = createLogBasicTypedTarget(target)
	const isConsole = type === 'Console' || type === 'ConsoleLike'
	return isSupported() && (!isConsole || !isOtherBrowser())
}

export const browserPlatformAdapter: PlatformAdapter = {
	createElectronTransport,
	getName() {
		return getElectronBridge() === undefined ? undefined : 'Renderer'
	},
	getTerminalWidth,
	inspect: nodeInspectExtracted,
	isColorSupported,
	isInteractive: () => true,
}
