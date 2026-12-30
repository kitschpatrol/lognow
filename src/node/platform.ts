import type { LogLayerTransportParams } from '@loglayer/transport'
import type { ILogLayer, LogLayerTransport } from 'loglayer'
import { defu } from 'defu'
import filenamify from 'filenamify'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { isatty } from 'node:tty'
import { inspect as nodeInspect } from 'node:util'
import { isMainThread } from 'node:worker_threads'
import terminalSize from 'terminal-size'
import { isSupported } from 'tinyrainbow'
import untildify from 'untildify'
import type { ILogBasic, PlatformAdapter } from '../log.js'
import type { JsonFileTransportConfig } from '../loglayer/json-file-transport.js'
import { LOGNOW_ELECTRON_IPC_CHANNEL } from '../electron-bridge.js'
import { createLogBasicTypedTarget } from '../log.js'
import { JsonFileTransport } from '../loglayer/json-file-transport.js'

/**
 * Detect the Electron main process at runtime. False in plain Node.js, Electron
 * renderers, utility processes, and `ELECTRON_RUN_AS_NODE` children.
 */
function isElectronMain(): boolean {
	// Index access sidesteps Electron's ambient types, which claim these are
	// always present — at runtime they only exist inside Electron
	const { type, versions } = process as unknown as {
		type?: string
		versions: Record<string, string | undefined>
	}
	return versions.electron !== undefined && type === 'browser'
}

/**
 * Helper function to get the platform-specific log path.
 *
 * - On macOS: `~/Library/Logs/app`
 * - On Windows: `%LOCALAPPDATA%\app\Log`
 * - On Linux/UNIX: `~/.local/state/app`
 */
function getPlatformLogPath(resolvedName = 'app'): string {
	const homedir = os.homedir()
	const { env } = process

	if (process.platform === 'darwin') {
		return path.join(homedir, 'Library', 'Logs', resolvedName)
	}

	if (process.platform === 'win32') {
		const localAppData = env.LOCALAPPDATA ?? path.join(homedir, 'AppData', 'Local')
		return path.join(localAppData, resolvedName, 'Log')
	}

	// Linux/UNIX
	return path.join(env.XDG_STATE_HOME ?? path.join(homedir, '.local', 'state'), resolvedName)
}

/**
 * Find the nearest `package.json`, searching up from the given directory.
 */
function findPackageJson(directory: string): string | undefined {
	const file = path.join(directory, 'package.json')
	if (fs.existsSync(file) && fs.statSync(file).isFile()) {
		return file
	}

	const parent = path.dirname(directory)
	return parent === directory ? undefined : findPackageJson(parent)
}

/**
 * Read the name from the nearest `package.json`. Done by hand because
 * `read-package-up` loads a full manifest validator, which added about 20 ms to
 * the startup of every program that imports lognow.
 *
 * @throws {Error} If the file can't be read or isn't valid JSON.
 */
function readPackageName(): string | undefined {
	const file = findPackageJson(process.cwd())
	if (file === undefined) {
		return undefined
	}

	try {
		const packageJson: unknown = JSON.parse(fs.readFileSync(file, 'utf8'))
		return typeof packageJson === 'object' &&
			packageJson !== null &&
			'name' in packageJson &&
			typeof packageJson.name === 'string'
			? packageJson.name.trim()
			: undefined
	} catch (error) {
		throw new Error(`Could not read the default logger name from "${file}".`, { cause: error })
	}
}

// Cache the package name since it never changes at runtime.
let cachedName: string | undefined
let nameResolved = false

/**
 * Helper function to get the name of the package. Based on the package.json
 * file.
 */
function getName(): string | undefined {
	if (nameResolved) {
		return cachedName
	}

	cachedName = isElectronMain() ? 'Main' : readPackageName()

	nameResolved = true
	return cachedName
}

// File transports must be reused, so we cache them by path
const fileTransportsByPath = new Map<string, JsonFileTransport>()

/**
 * Get the destinations of the active file transports.
 *
 * @returns The destinations of the file transports.
 */
function getFileTransportDestinations(): string[] {
	return Array.from(
		fileTransportsByPath.values(),
		// TODO clean this up?
		// @ts-expect-error - Private access
		// eslint-disable-next-line ts/no-unsafe-member-access
		(transport) => transport.stream?.currentFile as string | undefined,
	).filter((file): file is string => file !== undefined)
}

/**
 * Create a file transport for the given name and log directory.
 *
 * @param name - The name of the log file.
 * @param logDirectoryOrOptions - The directory to log to, or a
 *   JsonFileTransportConfig object (which might override name).
 *
 * @returns The file transport.
 */
function createFileTransport(
	name = 'default',
	logDirectoryOrOptions?: JsonFileTransportConfig | string,
): LogLayerTransport {
	const cleanName = filenamify(name, { replacement: '-' })

	// Ensure filename is used for map key and that any other options don't overwrite it
	const { filename: filenameFromOptions, ...restOfOptions } =
		typeof logDirectoryOrOptions === 'object' ? logDirectoryOrOptions : {}

	// JsonFileTransport will also expand a tilde in the filename,
	// but we do it here as well to ensure the map keys are roughly
	// consistent with the stream target
	const filename = untildify(
		typeof filenameFromOptions === 'string'
			? filenameFromOptions
			: path.join(
					typeof logDirectoryOrOptions === 'string'
						? logDirectoryOrOptions
						: getPlatformLogPath(cleanName),
					`${cleanName}-%DATE%.log`,
				),
	)

	if (!fileTransportsByPath.has(filename)) {
		fileTransportsByPath.set(
			filename,
			new JsonFileTransport(
				defu(restOfOptions, {
					compressOnRotate: true,
					dateFormat: 'YMD',
					filename,
					frequency: 'daily',
				}),
			),
		)
	}

	return fileTransportsByPath.get(filename)!
}

// Cache terminal width to avoid expensive per-call system queries.
// On macOS with redirected streams, terminalSize() opens /dev/tty synchronously.
let cachedTerminalWidth: number | undefined

/**
 * Ask the terminal for its width. Terminals created by scripts report 0 if
 * their size was never set, so assume a standard width instead.
 */
function queryTerminalWidth(): number {
	const { columns } = terminalSize()
	return columns > 0 ? columns : 80
}

/**
 * Get the terminal width.
 *
 * @returns The terminal width.
 */
function getTerminalWidth(): number {
	if (cachedTerminalWidth === undefined) {
		cachedTerminalWidth = queryTerminalWidth()
		process.on('SIGWINCH', () => {
			cachedTerminalWidth = queryTerminalWidth()
		})
	}

	return cachedTerminalWidth
}

/**
 * Check if one of the standard streams is a terminal. In worker threads, the
 * stream itself doesn't know, but by default its output is forwarded to the
 * main thread's stream, which has the same file descriptor.
 */
function isTerminal(stream: NodeJS.WriteStream | undefined, fileDescriptor: number): boolean {
	return stream?.isTTY === true || (!isMainThread && isatty(fileDescriptor))
}

/**
 * Check if a log target's output goes to a terminal.
 */
function isInteractive(target: ILogBasic): boolean {
	const typedTarget = createLogBasicTypedTarget(target)

	switch (typedTarget.type) {
		// Consoles write to either stream depending on the log level, and don't say
		// if they write anywhere else
		case 'Console':
		case 'ConsoleLike': {
			return isTerminal(process.stdout, 1) && isTerminal(process.stderr, 2)
		}

		case 'StreamLike': {
			return 'isTTY' in typedTarget.target && typedTarget.target.isTTY === true
		}

		case 'StreamStderr': {
			return isTerminal(process.stderr, 2)
		}

		case 'StreamStdout': {
			return isTerminal(process.stdout, 1)
		}
	}
}

// Loggers that opted in to receiving renderer logs via `receiveRendererLogs`
const rendererLogReceivers = new Set<ILogLayer>()
let droppedMessageWarningShown = false

/**
 * Register a logger to receive logs forwarded from Electron renderer processes.
 * Does nothing outside the Electron main process.
 *
 * @param logger - The logger that will receive renderer logs.
 */
function registerRendererLogReceiver(logger: ILogLayer): void {
	if (isElectronMain()) {
		rendererLogReceivers.add(logger)
	}
}

// Register the IPC listener once when running in the Electron main process.
// The dynamic import keeps `electron` out of plain Node.js module graphs
// (statically importing it there throws, since the npm `electron` package is
// just a path stub outside the Electron binary). Only this listener uses
// `next-json`, so it's also loaded here instead of at startup.
if (isElectronMain()) {
	void import('electron').then(async ({ ipcMain }) => {
		const { NJSON: njson } = await import('next-json')

		ipcMain.on(LOGNOW_ELECTRON_IPC_CHANNEL, (_, message: string) => {
			if (rendererLogReceivers.size === 0) {
				if (!droppedMessageWarningShown) {
					droppedMessageWarningShown = true
					console.warn(
						'[lognow] Received a renderer log, but no main process logger is set up to receive it. Use the default `log` instance in the main process, or create a logger with `receiveRendererLogs: true`.',
					)
				}

				return
			}

			const params = njson.parse<LogLayerTransportParams>(message)

			for (const logger of rendererLogReceivers) {
				logger.raw({
					// eslint-disable-next-line ts/no-unsafe-assignment
					error: params.error,
					logLevel: params.logLevel,
					messages: params.messages,
					...(params.context && { context: params.context }),
					...(params.metadata && { metadata: params.metadata }),
				})
			}
		})
	})
}

export const nodePlatformAdapter: PlatformAdapter = {
	createFileTransport,
	getFileTransportDestinations,
	getName,
	getTerminalWidth,
	inspect: nodeInspect,
	isColorSupported: isSupported,
	isInteractive,
	registerRendererLogReceiver,
}
