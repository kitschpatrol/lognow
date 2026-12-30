import type { InspectOptions } from '@kitschpatrol/node-inspect-extracted'
import type { LogLayerTransportConfig, LogLayerTransportParams } from '@loglayer/transport'
import { BaseTransport, LogLevel } from '@loglayer/transport'
import { defu } from 'defu'
import type { ILogBasic, LogBasicTypedTarget } from '../log'
import {
	createLogBasicTypedTarget,
	defaultInspector,
	isForceColorSet,
	isNoColorSet,
	pickLogTarget,
} from '../log'
import { paramsToJsonString, paramsToLogEntry } from './json-shared'

// Dance to make the config interface convertible to a type
// eslint-disable-next-line ts/consistent-type-definitions
interface JsonBasicTransportConfigInterface extends Partial<LogLayerTransportConfig<ILogBasic>> {
	colorize?: boolean
	getTerminalWidth?: () => number
	inspect?: (object: unknown, options?: InspectOptions) => string
	pretty?: boolean
}

/**
 * Configuration for the JSON basic transport
 *
 * @public
 */
export type JsonBasicTransportConfig = JsonBasicTransportConfigInterface

const JSON_BASIC_TRANSPORT_CONFIG_DEFAULTS: Required<JsonBasicTransportConfig> = {
	colorize: false,
	consoleDebug: false,
	enabled: true,
	getTerminalWidth: () => Number.MAX_SAFE_INTEGER,
	id: 'json-basic-transport',
	inspect: defaultInspector,
	level: 'trace', // Overridden by the logger instance...
	logger: pickLogTarget(),
	pretty: false,
}

const MAX_WIDTH = 120

/**
 * TK
 */
export class JsonBasicTransport extends BaseTransport<ILogBasic> {
	/** Configuration options */
	private readonly config: Required<JsonBasicTransportConfig>
	private readonly typedTarget: LogBasicTypedTarget

	constructor(config: JsonBasicTransportConfig) {
		const resolvedConfig = defu(
			config,
			JSON_BASIC_TRANSPORT_CONFIG_DEFAULTS,
		) as Required<JsonBasicTransportConfig>

		// Without either option, the output has to remain valid JSON
		if (isForceColorSet() && (resolvedConfig.colorize || resolvedConfig.pretty)) {
			resolvedConfig.colorize = true
		} else if (isNoColorSet()) {
			resolvedConfig.colorize = false
		}

		super(resolvedConfig)

		// Store configuration
		this.config = resolvedConfig

		// Detect and narrow log type once...
		this.typedTarget = createLogBasicTypedTarget(this.config.logger)
	}

	// eslint-disable-next-line complexity
	shipToLogger(params: LogLayerTransportParams): unknown[] {
		// If transport is disabled, return messages without processing
		if (!this.config.enabled) {
			return params.messages
		}

		const logString =
			this.config.pretty || this.config.colorize
				? this.config.inspect(paramsToLogEntry(params), {
						breakLength: this.config.pretty
							? Math.min(this.config.getTerminalWidth(), MAX_WIDTH)
							: Number.MAX_SAFE_INTEGER,
						colors: this.config.colorize,
						compact: !this.config.pretty,
						depth: Infinity,
					})
				: paramsToJsonString(params)

		// Type narrowing based on the discriminated union
		switch (this.typedTarget.type) {
			case 'Console':
			case 'ConsoleLike': {
				// This.typedTarget.target is narrowed to Console | ConsoleLike

				switch (params.logLevel) {
					case 'debug':
					case LogLevel.debug: {
						this.typedTarget.target.debug(logString)
						break
					}

					case 'error':
					case 'fatal':
					case LogLevel.error:
					case LogLevel.fatal: {
						this.typedTarget.target.error(logString)
						break
					}

					case 'info':
					case LogLevel.info: {
						this.typedTarget.target.info(logString)
						break
					}

					case LogLevel.trace:
					case 'trace': {
						const { target } = this.typedTarget
						if (target.trace === undefined || isNodeConsole(target)) {
							target.debug(logString)
						} else {
							target.trace(logString)
						}

						break
					}

					case LogLevel.warn:
					case 'warn': {
						this.typedTarget.target.warn(logString)
						break
					}
				}

				break
			}

			case 'StreamLike':
			case 'StreamStderr':
			case 'StreamStdout': {
				// This.typedTarget.target is narrowed to a stream type
				void this.typedTarget.target.write(`${logString}\n`)
				break
			}
		}

		return params.messages
	}
}

/**
 * Check if a console is the global one in Node.js, or an instance of its
 * `Console` class. Their `trace` method adds a prefix and a stack trace to the
 * message, so it's no longer valid JSON. Browsers show the stack trace
 * separately.
 */
function isNodeConsole(target: LogBasicTypedTarget['target']): boolean {
	return '_stdout' in target
}
