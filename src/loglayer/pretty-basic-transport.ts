import type { InspectOptions } from '@kitschpatrol/node-inspect-extracted'
import type {
	LogLayerTransportConfig,
	LogLayerTransportParams,
	LogLevelType,
} from '@loglayer/transport'
// import type { InspectOptions } from 'node:util'
import { BaseTransport, LogLevel } from '@loglayer/transport'
import { defu } from 'defu'
// Pinned to 0.2.2: version 0.2.4 creates an `Intl.Segmenter` on import, which
// adds about 7 ms to startup, and only uses it for wrapping modes we don't use.
import { wrapAnsi } from 'fast-wrap-ansi'
import { createColors } from 'tinyrainbow'
import type { ILogBasic, LogBasicTypedTarget } from '../log'
import {
	createLogBasicTypedTarget,
	defaultInspector,
	isForceColorSet,
	isNoColorSet,
	pickLogTarget,
} from '../log'
import { hasOwnProperties } from './json-shared'
import { getTimestamp, timestampToDate } from './timestamp'

// Dance to make the config interface convertible to a type
// eslint-disable-next-line ts/consistent-type-definitions
interface PrettyBasicTransportConfigInterface extends Partial<LogLayerTransportConfig<ILogBasic>> {
	/**
	 * Color the output. By default, this is on in terminals and browser consoles
	 * that support it, like Chrome's, and off if the output goes to a file or
	 * another program. The `NO_COLOR` and `FORCE_COLOR` environment variables
	 * take precedence.
	 */
	colorize?: boolean
	/**
	 * Get the number of columns to wrap messages at, up to 120. Return `Infinity`
	 * to turn off wrapping, which is the default if the output goes to a file or
	 * another program.
	 */
	getTerminalWidth?: () => number
	inspect?: (object: unknown, options?: InspectOptions) => string
	showLevel?: boolean
	showName?: boolean
	showTime?: boolean
}

/**
 * Configuration for the pretty basic transport
 *
 * @public
 */
export type PrettyBasicTransportConfig = PrettyBasicTransportConfigInterface

const PRETTY_BASIC_TRANSPORT_CONFIG_DEFAULTS: Required<PrettyBasicTransportConfig> = {
	colorize: true,
	consoleDebug: false,
	enabled: true,
	getTerminalWidth: () => Number.MAX_SAFE_INTEGER,
	id: 'pretty-basic-transport',
	inspect: defaultInspector,
	level: 'trace', // Overridden by the logger instance...
	logger: pickLogTarget(),
	showLevel: true,
	showName: true,
	showTime: true,
}

const MAX_WIDTH = 120

// Tinyrainbow auto-enables in Chrome consoles, which render ANSI colors
// natively. Don't switch to per-target console styling (e.g. xpl/ansicolor's
// asChromeConsoleLogArguments) — it had bugs in Safari. Outside of browsers, it
// must not decide for itself, or it could turn off part of the colors that the
// `colorize` option turned on.
const c = createColors({ force: typeof process !== 'undefined' })

/**
 * TK
 */
export class PrettyBasicTransport extends BaseTransport<ILogBasic> {
	/** Configuration options */
	private readonly config: Required<PrettyBasicTransportConfig>

	private readonly typedTarget: LogBasicTypedTarget
	/**
	 * Creates a new SimplePrettyTerminalTransport instance.
	 *
	 * @param config - Configuration options for the transport
	 */
	constructor(config: PrettyBasicTransportConfig) {
		const resolvedConfig = defu(
			config,
			PRETTY_BASIC_TRANSPORT_CONFIG_DEFAULTS,
		) as Required<PrettyBasicTransportConfig>

		if (isNoColorSet()) {
			resolvedConfig.colorize = false
		}

		if (isForceColorSet()) {
			resolvedConfig.colorize = true
		}

		super(resolvedConfig)

		// Store configuration
		this.config = resolvedConfig

		// Detect and narrow log type once...
		this.typedTarget = createLogBasicTypedTarget(this.config.logger)
	}

	/**
	 * TK
	 */
	// eslint-disable-next-line complexity
	shipToLogger(params: LogLayerTransportParams): unknown[] {
		// If transport is disabled, return messages without processing
		if (!this.config.enabled) {
			return params.messages
		}

		// const entry = {
		// 	data: hasData ? JSON.stringify(data) : null,
		// 	id: this.generateId(),
		// 	level: logLevel,
		// 	message: messages.join(' '),
		// 	timestamp: Date.now(),
		// }

		const { name, parentNames, timestamp, ...restOfContext } = (params.context ?? {}) as {
			name?: string | undefined
			parentNames?: string[] | undefined
			timestamp?: string | undefined
		}

		const localTimeString = this.config.showTime
			? formatTime(timestampToDate(timestamp ?? getTimestamp()), this.config.colorize)
			: undefined
		const logLevelString = this.config.showLevel
			? getLogLevelString(params.logLevel, this.config.colorize)
			: undefined
		const namePrefix = this.config.showName
			? getNamePrefix(name, parentNames, this.config.colorize)
			: undefined
		const messages = params.messages.length > 0 ? this.styleMessages(params.messages) : undefined

		const terminalWidth = this.config.getTerminalWidth()
		// Objects are still spread over multiple lines if messages don't wrap
		const maxWidth = Math.min(terminalWidth, MAX_WIDTH)

		const errorObject =
			!('error' in params) || params.error === null || params.error === undefined
				? undefined
				: (params.error as unknown as Error)

		const metadataObject =
			params.metadata === undefined || !hasOwnProperties(params.metadata)
				? undefined
				: params.metadata

		const restOfContextObject = hasOwnProperties(restOfContext) ? restOfContext : undefined

		const prefixAndMessageParts = [localTimeString, logLevelString, namePrefix, messages].filter(
			Boolean,
		)

		let prefixAndMessages: string | undefined
		if (prefixAndMessageParts.length > 0) {
			const joined = prefixAndMessageParts.join(' ')
			// Skip expensive wrapAnsi when the string is short enough that
			// wrapping can't occur. ANSI escapes inflate .length but are
			// zero-width, so if .length <= maxWidth it definitely fits.
			prefixAndMessages =
				terminalWidth === Infinity || joined.length <= maxWidth || fitsOnOneLine(joined, maxWidth)
					? joined
					: wrapAnsi(joined, maxWidth)
		}

		// Type narrowing based on the discriminated union
		switch (this.typedTarget.type) {
			case 'Console':
			case 'ConsoleLike': {
				// This.typedTarget.target is narrowed to Console | ConsoleLike

				const logParts = [
					prefixAndMessages,
					errorObject,
					metadataObject,
					restOfContextObject,
				].filter(Boolean)

				switch (params.logLevel) {
					case 'debug':
					case LogLevel.debug: {
						this.typedTarget.target.debug(...logParts)
						break
					}

					case 'error':
					case 'fatal':
					case LogLevel.error:
					case LogLevel.fatal: {
						this.typedTarget.target.error(...logParts)
						break
					}

					case 'info':
					case LogLevel.info: {
						this.typedTarget.target.info(...logParts)
						break
					}

					case LogLevel.trace:
					case 'trace': {
						const { target } = this.typedTarget
						if (target.trace === undefined) {
							target.debug(...logParts)
						} else {
							target.trace(...logParts)
						}

						break
					}

					case LogLevel.warn:
					case 'warn': {
						this.typedTarget.target.warn(...logParts)
						break
					}
				}

				break
			}

			case 'StreamLike':
			case 'StreamStderr':
			case 'StreamStdout': {
				// Currently only used in stream targets
				const metadataString = metadataObject
					? this.config.inspect(metadataObject, {
							breakLength: maxWidth,
							colors: this.config.colorize,
							depth: Infinity,
						})
					: undefined
				const restOfContextString = restOfContextObject
					? this.config.inspect(restOfContextObject, {
							breakLength: maxWidth,
							colors: this.config.colorize,
							depth: Infinity,
						})
					: undefined

				const errorString = errorObject
					? this.config.inspect(errorObject, {
							breakLength: maxWidth,
							colors: this.config.colorize,
							depth: Infinity,
						})
					: undefined

				// Add down arrow if the message is empty and there are other parts
				const isObjectOnlyWithPrefix =
					// Messages empty
					(messages === undefined || messages.length === 0) &&
					// Prefix not empty
					prefixAndMessages !== undefined &&
					// Other object is present
					(errorObject !== undefined ||
						metadataObject !== undefined ||
						restOfContextObject !== undefined)

				const completeMessage = [
					isObjectOnlyWithPrefix ? [prefixAndMessages, '↴'].join(' ') : prefixAndMessages,
					errorString,
					metadataString,
					restOfContextString,
				]
					.filter(Boolean)
					.join('\n')

				// This.typedTarget.target is narrowed to a stream type
				void this.typedTarget.target.write(`${completeMessage}\n`)
				break
			}
		}

		// This.renderer.renderLogLine(entry)
		return params.messages
	}

	/**
	 * Value colors roughly match node's inspect utility.
	 */
	style(value: unknown): string {
		if (value === undefined) {
			return this.config.colorize ? c.gray('undefined') : 'undefined'
		}

		if (value === null) {
			return this.config.colorize ? c.gray('null') : 'null'
		}

		if (typeof value === 'boolean') {
			return this.config.colorize ? c.cyan(value.toString()) : value.toString()
		}

		if (typeof value === 'number') {
			return this.config.colorize ? c.yellow(String(value)) : String(value)
		}

		if (typeof value === 'string') {
			return value
		}

		if (typeof value === 'function') {
			return this.config.colorize ? c.green(value.name) : value.name
		}

		// Check if it's an object
		return typeof value === 'object'
			? this.config.inspect(value, {
					colors: this.config.colorize,
					compact: true,
					depth: Infinity,
				})
			: // eslint-disable-next-line ts/no-base-to-string
				String(value)
	}

	styleMessages(messages: unknown[]): string {
		return messages.map((message) => this.style(message)).join(' ')
	}
}

// eslint-disable-next-line no-control-regex
const COLOR_CODE_REGEX = /\u{1B}\[\d+m/gv
const PRINTABLE_ASCII_REGEX = /^[\u{20}-\u{7E}]+$/v

/**
 * Check if a string fits on one line once its color codes are ignored, in which
 * case wrapAnsi returns it unchanged. Outer spaces and anything but printable
 * ASCII don't count as fitting, because wrapAnsi trims, normalizes, or measures
 * them.
 */
function fitsOnOneLine(text: string, maxWidth: number): boolean {
	const visibleText = text.replaceAll(COLOR_CODE_REGEX, '')
	return (
		visibleText.length <= maxWidth &&
		visibleText === visibleText.trim() &&
		PRINTABLE_ASCII_REGEX.test(visibleText)
	)
}

function formatTime(date: Date, colorize: boolean): string {
	const h = date.getHours()
	const m = date.getMinutes()
	const s = date.getSeconds()
	const ms = date.getMilliseconds()
	const timeString = `${h < 10 ? '0' : ''}${h}:${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}.${ms < 10 ? '00' : ms < 100 ? '0' : ''}${ms}`
	return colorize ? c.gray(timeString) : timeString
}

// Pre-compute colorized level strings to avoid ANSI function calls per log
const LOG_LEVEL_STRINGS_COLOR: Record<string, string> = {
	debug: c.bold(c.green('DEBUG')),
	error: c.bold(c.red('ERROR')),
	fatal: c.bold(c.red('FATAL')),
	info: c.bold(c.blue('INFO ')),
	trace: c.bold(c.gray('TRACE')),
	warn: c.bold(c.yellow('WARN ')),
}

const LOG_LEVEL_STRINGS_PLAIN: Record<string, string> = {
	debug: 'DEBUG',
	error: 'ERROR',
	fatal: 'FATAL',
	info: 'INFO ',
	trace: 'TRACE',
	warn: 'WARN ',
}

function getLogLevelString(level: LogLevelType, colorize: boolean): string {
	return (colorize ? LOG_LEVEL_STRINGS_COLOR[level] : LOG_LEVEL_STRINGS_PLAIN[level]) ?? ''
}

function getNamePrefix(
	name: string | undefined,
	parentNames: string[] | undefined,
	colorize: boolean,
): string {
	if (name === undefined && parentNames === undefined) {
		return '|'
	}

	let result = ''
	if (parentNames) {
		for (const p of parentNames) {
			result += `[${p}]`
		}
	}

	if (name !== undefined && name.length > 0) {
		result += `[${name}]`
	}

	return colorize ? c.bold(c.gray(result)) : result
}
