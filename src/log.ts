/**
 * Core logging functionality that works in all environments. Platform-specific
 * features are injected via the PlatformAdapter.
 */

import type { InspectOptions } from '@kitschpatrol/node-inspect-extracted'
import type { LoggerlessTransport } from '@loglayer/transport'
import type { ILogLayer, LogLayerTransport } from 'loglayer'
// import type { InspectOptions } from 'node:util'
import { defu } from 'defu'
import { lazy, LogLayer, LogLevel, MockLogLayer } from 'loglayer'
import { serializeError } from 'serialize-error'
import type { JsonBasicTransportConfig } from './loglayer/json-basic-transport'
import type { JsonFileTransportConfig } from './loglayer/json-file-transport'
import type { PrettyBasicTransportConfig } from './loglayer/pretty-basic-transport'
import { HierarchicalContextManager } from './loglayer/hierarchical-context-manager'
import { JsonBasicTransport } from './loglayer/json-basic-transport'
import { PrettyBasicTransport } from './loglayer/pretty-basic-transport'
import { getTimestamp } from './loglayer/timestamp'

// eslint-disable-next-line unicorn/prefer-export-from
export type { ILogLayer }

/* eslint-disable ts/method-signature-style -- Method syntax keeps parameters bivariant, so consoles and streams with narrower parameter types, such as `write(chunk: string)`, remain assignable to `ILogBasic` */
type ConsoleLike = {
	debug(...data: unknown[]): void
	error(...data: unknown[]): void
	info(...data: unknown[]): void
	/** Optional, since many loggers lack it. Trace logs go to `debug` without it. */
	trace?(...data: unknown[]): void
	warn(...data: unknown[]): void
}

type StreamLike = {
	/**
	 * The return value is ignored. Node.js streams return a boolean, and web
	 * writers a promise.
	 */
	write(data: string | Uint8Array): unknown
}
/* eslint-enable ts/method-signature-style */

type StreamStdout = typeof process.stdout
type StreamStderr = typeof process.stderr

// eslint-disable-next-line ts/naming-convention
export type ILogBasic = Console | ConsoleLike | StreamLike | StreamStderr | StreamStdout

/**
 * Helper function to pick a log target based on the platform context.
 *
 * @returns The picked log target.
 */
export function pickLogTarget(): ILogBasic {
	// Use stderr by default in a node environment, or console by default in a browser environment.
	// Bundlers sometimes inject a partial `process` shim (e.g. `globalThis.process ??= {}`)
	// into browser builds, so the presence of `process` alone isn't proof of a usable stream.
	const runtimeProcess: undefined | { stderr?: StreamStderr } =
		typeof process === 'undefined' ? undefined : process
	return typeof runtimeProcess?.stderr?.write === 'function' ? runtimeProcess.stderr : console
}

export type LogOptions = {
	/**
	 * Log to the console in JSON format. Useful for debugging structured logging.
	 * Pass a `boolean` to enable / disable the default transport configuration,
	 * an `ILogBasic` to target a specific log target, or a partial
	 * `JsonBasicTransportConfig` to override the default configuration.
	 */
	logJsonToConsole?: boolean | ILogBasic | JsonBasicTransportConfig
	/**
	 * Log to a typical log file path. Pass a `boolean` to enable / disable the
	 * default configuration. Pass a directory path string to save the log to a
	 * specific paths. By default, active logs stay uncompressed and are rotated
	 * on the first write after the date changes. Rotated logs are gzipped and are
	 * never removed. Pass a partial `JsonFileTransportConfig` to override the
	 * default configuration.
	 */
	logJsonToFile?: boolean | JsonFileTransportConfig | string
	/**
	 * Log to the console in a pretty and human-readable format. Pass a boolean to
	 * enable / disable the default transport configuration, an `ILogBasic` to
	 * target a specific log target, or a partial `PrettyBasicTransportConfig` to
	 * override the default configuration.
	 */
	logToConsole?: boolean | ILogBasic | PrettyBasicTransportConfig
	/**
	 * The name of the logger, also used as the log file name if file logging is
	 * enabled.
	 */
	name?: string | undefined
	/**
	 * Electron main process only: receive logs forwarded from renderer processes
	 * into this logger. Enabled by default on the default `log` singleton; custom
	 * loggers must opt in explicitly. Enabling this on multiple loggers
	 * duplicates renderer logs across them. Has no effect outside the Electron
	 * main process.
	 */
	receiveRendererLogs?: boolean
	/**
	 * A shortcut for setting the log level. If `true`, all logs are shown
	 * regardless of level. If `false`, only `info` and higher logs are shown.
	 */
	verbose?: boolean
}

type RequiredExcept<T, K extends keyof T> = Pick<T, K> & Required<Omit<T, K>>

/**
 * Platform-specific adapter interface
 */
export type PlatformAdapter = {
	createElectronTransport?: () => LoggerlessTransport | undefined
	createFileTransport?: (
		name?: string,
		logDirectoryOrOptions?: JsonFileTransportConfig | string,
	) => LogLayerTransport
	getFileTransportDestinations?: () => string[]
	getName: () => string | undefined
	getTerminalWidth: () => number
	inspect: (object: unknown, options?: InspectOptions) => string
	/** Check if the terminal or browser console can show ANSI colors. */
	isColorSupported: (target: ILogBasic) => boolean
	/**
	 * Check if a log target's output goes straight to a terminal or a browser
	 * console, as opposed to a file or another program.
	 */
	isInteractive: (target: ILogBasic) => boolean
	registerRendererLogReceiver?: (logger: ILogLayer) => void
}

let platformAdapter: PlatformAdapter

/**
 * Set the platform adapter. This is called by the platform-specific entry
 * points.
 *
 * @internal
 */
export function setPlatformAdapter(adapter: PlatformAdapter): void {
	platformAdapter = adapter
}

export const DEFAULT_LOG_OPTIONS: RequiredExcept<LogOptions, 'name'> = {
	logJsonToConsole: false,
	logJsonToFile: false,
	logToConsole: true,
	get name() {
		return platformAdapter.getName()
	},
	receiveRendererLogs: false,
	verbose: false,
}

/**
 * Helper function to create a child logger with a given name. Pairs with the
 * `HierarchicalContextManager` to maintain a hierarchy of ancestor logger
 * names. Based on convention of storing the log name in the context.name
 * value.
 */
export function getChildLogger<T>(logger: ILogLayer<T>, name?: string): ILogLayer<T> {
	const childLogger = logger.child()
	if (name !== undefined && name.length > 0) {
		childLogger.withContext({ name })
	}

	return childLogger
}

/**
 * Create the pretty transport for the `logToConsole` option. By default, it
 * only colors and wraps its output if the log target is interactive.
 */
function createPrettyTransport(
	option: ILogBasic | PrettyBasicTransportConfig | true,
): PrettyBasicTransport {
	const config: PrettyBasicTransportConfig = isILogBasic(option)
		? { logger: option }
		: option === true
			? {}
			: option
	const logger = config.logger ?? pickLogTarget()
	const isInteractive = platformAdapter.isInteractive(logger)

	return new PrettyBasicTransport(
		defu(
			{ ...config, logger },
			{
				colorize: isInteractive && !isDumbTerminal() && platformAdapter.isColorSupported(logger),
				getTerminalWidth: isInteractive ? platformAdapter.getTerminalWidth : () => Infinity,
				inspect: platformAdapter.inspect,
			},
		),
	)
}

/**
 * Helper function to create a logger with a given options. Or, pass a string
 * argument as a shortcut to setting the logger name.
 */
export function createLogger(optionsOrName?: LogOptions | string): ILogLayer {
	const optionsObject = typeof optionsOrName === 'string' ? { name: optionsOrName } : optionsOrName

	const resolvedOptions = defu(optionsObject, DEFAULT_LOG_OPTIONS) as RequiredExcept<
		LogOptions,
		'name'
	>

	if (isDebugSet()) {
		resolvedOptions.verbose = true
	}

	// Pretty transport
	const transports: LogLayerTransport[] =
		resolvedOptions.logToConsole === false
			? []
			: [createPrettyTransport(resolvedOptions.logToConsole)]

	// JSON transport
	if (resolvedOptions.logJsonToConsole !== false) {
		transports.push(
			new JsonBasicTransport(
				defu(
					isILogBasic(resolvedOptions.logJsonToConsole)
						? { logger: resolvedOptions.logJsonToConsole }
						: typeof resolvedOptions.logJsonToConsole === 'boolean'
							? { logger: pickLogTarget() }
							: resolvedOptions.logJsonToConsole,
					{
						getTerminalWidth: platformAdapter.getTerminalWidth,
						inspect: platformAdapter.inspect,
					},
				),
			),
		)
	}

	// File transport
	if (resolvedOptions.logJsonToFile !== false) {
		if (platformAdapter.createFileTransport === undefined) {
			throw new Error('File logging is only supported in Node.js environments.')
		}

		transports.push(
			platformAdapter.createFileTransport(
				resolvedOptions.name,
				typeof resolvedOptions.logJsonToFile === 'boolean'
					? undefined
					: resolvedOptions.logJsonToFile,
			),
		)
	}

	// Electron transport, added only when the preload bridge is detected
	const electronTransport = platformAdapter.createElectronTransport?.()
	if (electronTransport !== undefined) {
		transports.push(electronTransport)
	}

	const logLayer = new LogLayer({
		errorSerializer: serializeError,
		transport: transports,
	}).withContextManager(new HierarchicalContextManager())

	// Lazy context values resolve on every log call, so all transports (and the
	// main process, for forwarded renderer logs) share one call-time timestamp
	logLayer.withContext({
		timestamp: lazy(getTimestamp),
	})

	if (resolvedOptions.name !== undefined && resolvedOptions.name.length > 0) {
		logLayer.withContext({
			name: resolvedOptions.name,
		})
	}

	logLayer.setLevel(resolvedOptions.verbose ? LogLevel.trace : LogLevel.info)

	if (resolvedOptions.receiveRendererLogs) {
		platformAdapter.registerRendererLogReceiver?.(logLayer)
	}

	return logLayer
}

/**
 * Helper to inject a logger-like instance as a the LogLayer target.
 *
 * @example
 * 	;```ts
 * 	// Logger instance in a library's module
 * 	export let log = createLogger()
 *
 * 	// Expose setter to allow dependency injection
 * 	export function setLogger(logger: ILogBasic | ILogLayer<unknown>) {
 * 	  log = injectionHelper(logger) || log
 * 	}
 * 	```
 *
 * @param logger Accepts either a LogLayer instance, a Console-like target with
 *   `debug`, `error`, `info`, and `warn` methods (and optionally `trace`), or a
 *   stream with a `write` method. Console-like and stream targets receive every
 *   log level, including `debug` and `trace`. If undefined, a MockLogLayer
 *   instance is returned which will log nothing.
 *
 * @returns A LogLayer instance, either the provided instance if it was a
 *   LogLayer instance, or a new LogLayer console-only instance if the passed in
 *   logger was a console-like instance.
 * @throws {TypeError} If `logger` is neither a LogLayer instance nor a log
 *   target.
 */
export function injectionHelper(logger?: ILogBasic | ILogLayer<unknown>): ILogLayer {
	if (logger === undefined) {
		return new MockLogLayer()
	}

	if (isILogLayer(logger)) {
		return logger
	}

	// Anything else would be taken as transport options by createLogger, which
	// logs everything to the default target instead of the injected one
	if (!isILogBasic(logger)) {
		throw new TypeError(
			'injectionHelper expects a LogLayer instance, a console-like object with debug, error, info, and warn methods, or a stream with a write method. Pass undefined to log nothing.',
		)
	}

	// Wrap basic loggers in a new LogLayer instance with the basic transport
	return createLogger({
		logJsonToFile: false,
		logToConsole: logger,
		name: undefined,
		verbose: true,
	})
}

/**
 * Type guard to check if a value is a LogLayer instance.
 */
function isILogLayer(instance: unknown): instance is ILogLayer {
	return (
		typeof instance === 'object' &&
		instance !== null &&
		'withContext' in instance &&
		'child' in instance &&
		typeof instance.withContext === 'function' &&
		typeof instance.child === 'function'
	)
}

/**
 * Type guard to check if a value is process.stdout
 */
function isStreamStdout(instance: unknown): instance is StreamStdout {
	// The `instance !== undefined` check guards against a partial `process`
	// shim where `process.stdout` is also undefined.
	return typeof process !== 'undefined' && instance !== undefined && instance === process.stdout
}

/**
 * Type guard to check if a value is process.stderr
 */
function isStreamStderr(instance: unknown): instance is StreamStderr {
	// The `instance !== undefined` check guards against a partial `process`
	// shim where `process.stderr` is also undefined.
	return typeof process !== 'undefined' && instance !== undefined && instance === process.stderr
}

/**
 * Type guard to check if a value is a StreamLike object
 */
function isStreamLike(instance: unknown): instance is StreamLike {
	return (
		typeof instance === 'object' &&
		instance !== null &&
		'write' in instance &&
		typeof instance.write === 'function'
	)
}

/**
 * Type guard to check if a value is a Console instance
 */
function isConsole(instance: unknown): instance is Console {
	return (
		typeof instance === 'object' &&
		instance !== null &&
		(instance === console ||
			(instance as { constructor?: { name?: string } }).constructor?.name === 'Console')
	)
}

/**
 * Type guard to check if a value is a ConsoleLike object. The `trace` method is
 * optional.
 */
function isConsoleLike(instance: unknown): instance is ConsoleLike {
	return (
		typeof instance === 'object' &&
		instance !== null &&
		'debug' in instance &&
		'error' in instance &&
		'info' in instance &&
		'warn' in instance &&
		typeof instance.debug === 'function' &&
		typeof instance.error === 'function' &&
		typeof instance.info === 'function' &&
		typeof instance.warn === 'function' &&
		(!('trace' in instance) || instance.trace === undefined || typeof instance.trace === 'function')
	)
}

/**
 * Type narrowing function that identifies the specific type of ILogBasic
 *
 * @param instance - The ILogBasic instance to check
 *
 * @returns The specific type as a string: 'Console', 'ConsoleLike',
 *   'StreamLike', 'StreamStderr', or 'StreamStdout'
 */

// Discriminated union for properly typed targets
export type LogBasicTypedTarget =
	| { target: Console; type: 'Console' }
	| { target: ConsoleLike; type: 'ConsoleLike' }
	| { target: StreamLike; type: 'StreamLike' }
	| { target: StreamStderr; type: 'StreamStderr' }
	| { target: StreamStdout; type: 'StreamStdout' }

/**
 * Type guard to check if a value is an ILogBasic instance. Returns true if the
 * instance matches any of the ILogBasic union types: Console, ConsoleLike,
 * StreamLike, StreamStderr, or StreamStdout.
 */
function isILogBasic(instance: unknown): instance is ILogBasic {
	return (
		isStreamStdout(instance) ||
		isStreamStderr(instance) ||
		isConsole(instance) ||
		isConsoleLike(instance) ||
		isStreamLike(instance)
	)
}

/**
 * Helper function to create a typed target from an ILogBasic instance
 */
export function createLogBasicTypedTarget(instance: ILogBasic): LogBasicTypedTarget {
	// Check most specific types first
	if (isStreamStdout(instance)) {
		return { target: instance, type: 'StreamStdout' }
	}

	if (isStreamStderr(instance)) {
		return { target: instance, type: 'StreamStderr' }
	}

	if (isConsole(instance)) {
		return { target: instance, type: 'Console' }
	}

	if (isConsoleLike(instance)) {
		return { target: instance, type: 'ConsoleLike' }
	}

	if (isStreamLike(instance)) {
		return { target: instance, type: 'StreamLike' }
	}

	throw new Error('Unable to identify ILogBasic type')
}

// ------------------------------------------------------------------------------------------------

// Default singleton logger instance, for convenience

let _log: ILogLayer | undefined
// The singleton receives renderer logs by default (unlike custom loggers,
// which must opt in) — createLogger fills in the rest from DEFAULT_LOG_OPTIONS
let currentOptions: LogOptions = { receiveRendererLogs: true }
let boundMethodCache = new Map<PropertyKey, unknown>()

/**
 * The default singleton logger instance. To customize this instance, use the
 * `setDefaultLogOptions` function. This is provided for convenience and quick
 * prototypes. Libraries should manage their own instance.
 */
export const log = new Proxy({} as ILogLayer, {
	get(_, property: keyof ILogLayer) {
		_log ??= createLogger(currentOptions)
		const cached = boundMethodCache.get(property)
		if (cached !== undefined) {
			return cached
		}

		const value: unknown = Reflect.get(_log, property)
		if (typeof value === 'function') {
			const bound: unknown = value.bind(_log)
			boundMethodCache.set(property, bound)
			return bound
		}

		return value
	},
	// Without this, `in` checks hit the empty proxy target, so the LogLayer
	// detection in injectionHelper fails and wraps the singleton as a console
	// target with verbose forced on
	has(_, property) {
		_log ??= createLogger(currentOptions)
		return Reflect.has(_log, property)
	},
}) satisfies ILogLayer

/**
 * Configure the default singleton logger instance with custom options. If
 * specific options are not provided, the singleton's previous options are
 * preserved.
 *
 * @param options - The options to configure the logger with.
 */
export function setDefaultLogOptions(options: LogOptions): void {
	const { logToConsole } = options
	currentOptions = defu(
		// Merging a log target into a configuration object, or the reverse, would
		// lose the options in the configuration object
		isILogBasic(logToConsole) ? { ...options, logToConsole: { logger: logToConsole } } : options,
		currentOptions,
	)
	// Will be lazily recreated on next access through the proxy
	_log = undefined
	boundMethodCache = new Map()
}

/**
 * Replaced by platform adapter, defined as placeholder for a complete default
 * object
 */
export function defaultInspector(object: unknown): string {
	try {
		const formattedString = JSON.stringify(object, undefined, 2)
		return formattedString
	} catch {
		return 'Could not inspect object'
	}
}

/**
 * Get an environment variable. In browsers, `process` can be missing or be a
 * partial shim from a bundler, possibly without `env`.
 */
function getEnv(name: string): string | undefined {
	/* eslint-disable unicorn/prefer-global-this, ts/no-unnecessary-condition -- Checks for bundler-injected shims specifically */
	return typeof process === 'undefined'
		? typeof window !== 'undefined' && 'process' in window
			? window.process?.env?.[name]
			: undefined
		: process.env?.[name]
	/* eslint-enable unicorn/prefer-global-this, ts/no-unnecessary-condition */
}

function isEnvDefined(name: string): boolean {
	return getEnv(name) !== undefined
}

/**
 * Check if the NO_COLOR environment variable is set https://no-color.org/
 */
export function isNoColorSet(): boolean {
	return isEnvDefined('NO_COLOR')
}

/**
 * Check if the FORCE_COLOR environment variable is set https://force-color.org/
 */
export function isForceColorSet(): boolean {
	return isEnvDefined('FORCE_COLOR')
}

/**
 * Check if the terminal says it can't show colors. Tinyrainbow ignores this on
 * Windows and in CI.
 */
function isDumbTerminal(): boolean {
	return getEnv('TERM') === 'dumb'
}

/**
 * Check if the DEBUG environment variable is set
 */
function isDebugSet(): boolean {
	return isEnvDefined('DEBUG')
}

/**
 * Get the destination(s) of the active JSON file transport(s). Only available
 * after the first log has been written.
 */
export function getJsonFileTransportDestinations(): string[] {
	return platformAdapter.getFileTransportDestinations?.() ?? []
}
