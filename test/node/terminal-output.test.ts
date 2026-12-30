/**
 * Tests for colors and line wrapping, which depend on where the output goes
 */

import type { Mock } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LogOptions } from '../../src/node/index.js'

const TIME_REGEX = /\d{2}:\d{2}:\d{2}\.\d{3}/gv
const LONG_MESSAGE = Array.from({ length: 40 }, (_, index) => `word${index}`).join(' ')

const ESCAPE = '\u{1B}'
const COLORED_TIME = `${ESCAPE}[90mTIME${ESCAPE}[39m`
const COLORED_LEVEL = `${ESCAPE}[1m${ESCAPE}[34mINFO ${ESCAPE}[39m${ESCAPE}[22m`
const COLORED_NAME = `${ESCAPE}[1m${ESCAPE}[90m[test]${ESCAPE}[39m${ESCAPE}[22m`
const COLORED_MESSAGE = `${COLORED_TIME} ${COLORED_LEVEL} ${COLORED_NAME} Hello`
const COLORED_OUTPUT = `${COLORED_MESSAGE}\n{ count: ${ESCAPE}[33m1${ESCAPE}[39m }\n`

const PLAIN_MESSAGE = 'TIME INFO  [test] Hello'
const PLAIN_OUTPUT = `${PLAIN_MESSAGE}\n{ count: 1 }\n`

type Stream = { isTTY?: boolean; write: Mock<(chunk: string) => boolean> }

function createStream(properties: { isTTY?: boolean } = {}): Stream {
	return { ...properties, write: vi.fn<(chunk: string) => boolean>(() => true) }
}

function createConsole() {
	return { debug: vi.fn(), error: vi.fn(), info: vi.fn<(message: string) => void>(), warn: vi.fn() }
}

/** Replace the standard streams, which aren't terminals unless stated. */
function stubStandardStreams({ stderr = createStream(), stdout = createStream() }): void {
	vi.spyOn(process, 'stderr', 'get').mockReturnValue(stderr as unknown as typeof process.stderr)
	vi.spyOn(process, 'stdout', 'get').mockReturnValue(stdout as unknown as typeof process.stdout)
}

/** Log an entry with a time, level, name, and metadata, which all have colors. */
async function logEntry(logToConsole: LogOptions['logToConsole']): Promise<void> {
	const { createLogger } = await import('../../src/node/index.js')
	createLogger({ logToConsole, name: 'test' }).withMetadata({ count: 1 }).info('Hello')
}

function getOutput({ write }: Stream): string {
	return write.mock.calls
		.map(([chunk]) => chunk)
		.join('')
		.replaceAll(TIME_REGEX, 'TIME')
}

function getConsoleMessage({ info }: ReturnType<typeof createConsole>): string | undefined {
	return info.mock.calls[0]?.[0].replaceAll(TIME_REGEX, 'TIME')
}

beforeEach(() => {
	// Start from a color terminal, wherever the tests run
	vi.stubEnv('CI', undefined)
	vi.stubEnv('COLUMNS', '80')
	vi.stubEnv('FORCE_COLOR', undefined)
	vi.stubEnv('FORCE_TTY', undefined)
	vi.stubEnv('LINES', '24')
	vi.stubEnv('NO_COLOR', undefined)
	vi.stubEnv('TERM', 'xterm-256color')
})

afterEach(() => {
	vi.unstubAllEnvs()
	vi.restoreAllMocks()
	// Every reloaded copy of the module listens for a new terminal width
	process.removeAllListeners('SIGWINCH')
})

describe('default colors for streams', () => {
	it('should color the output of a terminal', async () => {
		const stream = createStream({ isTTY: true })
		await logEntry(stream)
		expect(getOutput(stream)).toBe(COLORED_OUTPUT)
	})

	it.each([
		{ description: 'is false', properties: { isTTY: false } },
		{ description: 'is missing', properties: {} },
	])('should not color the output of a stream if isTTY $description', async ({ properties }) => {
		const stream = createStream(properties)
		await logEntry(stream)
		expect(getOutput(stream)).toBe(PLAIN_OUTPUT)
	})

	it.each([
		{ expected: COLORED_OUTPUT, isTTY: true },
		{ expected: PLAIN_OUTPUT, isTTY: false },
	])('should check stderr by default, with isTTY $isTTY', async ({ expected, isTTY }) => {
		const stderr = createStream({ isTTY })
		stubStandardStreams({ stderr, stdout: createStream({ isTTY: !isTTY }) })
		await logEntry(true)
		expect(getOutput(stderr)).toBe(expected)
	})

	it.each([
		{ expected: COLORED_OUTPUT, isTTY: true },
		{ expected: PLAIN_OUTPUT, isTTY: false },
	])('should check stdout if it is the target, with isTTY $isTTY', async ({ expected, isTTY }) => {
		const stdout = createStream({ isTTY })
		stubStandardStreams({ stderr: createStream({ isTTY: !isTTY }), stdout })
		await logEntry(process.stdout)
		expect(getOutput(stdout)).toBe(expected)
	})

	it('should not color errors, context, or values if the output is not a terminal', async () => {
		const { createLogger } = await import('../../src/node/index.js')
		const stream = createStream()
		createLogger({ logToConsole: stream })
			.withContext({ active: true })
			.withError(new Error('Oops'))
			.error('Hello', 1)
		expect(getOutput(stream)).toContain('Hello 1\n')
		expect(getOutput(stream)).toContain('Error: Oops')
		expect(getOutput(stream)).toContain('{ active: true }')
		expect(getOutput(stream)).not.toContain(ESCAPE)
	})

	it('should check the stream if the configuration has no colorize option', async () => {
		const stream = createStream()
		const terminal = createStream({ isTTY: true })
		await logEntry({ logger: stream, showTime: true })
		await logEntry({ logger: terminal, showTime: true })
		expect(getOutput(stream)).toBe(PLAIN_OUTPUT)
		expect(getOutput(terminal)).toBe(COLORED_OUTPUT)
	})

	it('should check stderr if the configuration has no log target', async () => {
		const stderr = createStream()
		stubStandardStreams({ stderr, stdout: createStream({ isTTY: true }) })
		await logEntry({ showTime: true })
		expect(getOutput(stderr)).toBe(PLAIN_OUTPUT)
	})
})

describe('default colors in worker threads', () => {
	afterEach(() => {
		vi.doUnmock('node:tty')
		vi.doUnmock('node:worker_threads')
		vi.resetModules()
	})

	it.each([
		{ expected: COLORED_OUTPUT, fileDescriptor: 1, isTerminal: true },
		{ expected: PLAIN_OUTPUT, fileDescriptor: 1, isTerminal: false },
		{ expected: COLORED_OUTPUT, fileDescriptor: 2, isTerminal: true },
		{ expected: PLAIN_OUTPUT, fileDescriptor: 2, isTerminal: false },
	])(
		'should check file descriptor $fileDescriptor, with a terminal $isTerminal',
		async ({ expected, fileDescriptor, isTerminal }) => {
			// The standard streams of a worker thread have no `isTTY` property
			const stream = createStream()
			stubStandardStreams(fileDescriptor === 1 ? { stdout: stream } : { stderr: stream })
			vi.resetModules()
			vi.doMock('node:worker_threads', () => ({ isMainThread: false }))
			vi.doMock('node:tty', () => ({
				isatty: (fd: number) => fd === fileDescriptor && isTerminal,
			}))
			await logEntry(fileDescriptor === 1 ? process.stdout : process.stderr)
			expect(getOutput(stream)).toBe(expected)
		},
	)

	it('should check both file descriptors for consoles', async () => {
		stubStandardStreams({})
		vi.resetModules()
		vi.doMock('node:worker_threads', () => ({ isMainThread: false }))
		vi.doMock('node:tty', () => ({ isatty: () => true }))
		const consoleLike = createConsole()
		await logEntry(consoleLike)
		expect(getConsoleMessage(consoleLike)).toBe(COLORED_MESSAGE)
	})
})

describe('default colors for consoles', () => {
	it('should not color the output if the standard streams are missing', async () => {
		vi.spyOn(process, 'stderr', 'get').mockReturnValue(undefined as never)
		vi.spyOn(process, 'stdout', 'get').mockReturnValue(undefined as never)
		const consoleLike = createConsole()
		await logEntry(consoleLike)
		expect(getConsoleMessage(consoleLike)).toBe(PLAIN_MESSAGE)
	})

	it.each([
		{ expected: COLORED_MESSAGE, stderr: true, stdout: true },
		{ expected: PLAIN_MESSAGE, stderr: true, stdout: false },
		{ expected: PLAIN_MESSAGE, stderr: false, stdout: true },
		{ expected: PLAIN_MESSAGE, stderr: false, stdout: false },
	])(
		'should check both streams, with stdout $stdout and stderr $stderr',
		async ({ expected, stderr, stdout }) => {
			stubStandardStreams({
				stderr: createStream({ isTTY: stderr }),
				stdout: createStream({ isTTY: stdout }),
			})

			const consoleLike = createConsole()
			await logEntry(consoleLike)
			expect(getConsoleMessage(consoleLike)).toBe(expected)

			const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
			await logEntry(console)
			expect(String(info.mock.calls[0]?.[0]).replaceAll(TIME_REGEX, 'TIME')).toBe(expected)
		},
	)
})

describe('color overrides', () => {
	beforeEach(() => {
		// The environment could also matter while the module loads
		vi.resetModules()
	})

	it('should color any stream if colorize is true', async () => {
		const stream = createStream()
		await logEntry({ colorize: true, logger: stream })
		expect(getOutput(stream)).toBe(COLORED_OUTPUT)
	})

	it('should not color a terminal if colorize is false', async () => {
		const stream = createStream({ isTTY: true })
		await logEntry({ colorize: false, logger: stream })
		expect(getOutput(stream)).toBe(PLAIN_OUTPUT)
	})

	it('should not color a terminal if NO_COLOR is set', async () => {
		vi.stubEnv('NO_COLOR', '1')
		const stream = createStream({ isTTY: true })
		await logEntry({ colorize: true, logger: stream })
		expect(getOutput(stream)).toBe(PLAIN_OUTPUT)
	})

	it('should color any stream if FORCE_COLOR is set', async () => {
		vi.stubEnv('FORCE_COLOR', '1')
		const stream = createStream()
		await logEntry({ colorize: false, logger: stream })
		expect(getOutput(stream)).toBe(COLORED_OUTPUT)
	})

	it('should color everything if both FORCE_COLOR and NO_COLOR are set', async () => {
		vi.stubEnv('FORCE_COLOR', '1')
		vi.stubEnv('NO_COLOR', '1')
		const stream = createStream()
		await logEntry(stream)
		expect(getOutput(stream)).toBe(COLORED_OUTPUT)
	})

	it.each([
		{ ci: undefined, description: 'outside of CI' },
		{ ci: '1', description: 'in CI' },
	])('should not color any part of the output of a dumb terminal $description', async ({ ci }) => {
		vi.stubEnv('CI', ci)
		vi.stubEnv('TERM', 'dumb')
		const stream = createStream({ isTTY: true })
		await logEntry(stream)
		expect(getOutput(stream)).toBe(PLAIN_OUTPUT)
	})

	it('should not color any part of the output if --no-color is passed', async () => {
		process.argv.push('--no-color')
		const stream = createStream({ isTTY: true })

		try {
			await logEntry(stream)
		} finally {
			process.argv.pop()
		}

		expect(getOutput(stream)).toBe(PLAIN_OUTPUT)
	})

	it('should color everything in a dumb terminal if colorize is true', async () => {
		vi.stubEnv('TERM', 'dumb')
		const stream = createStream({ isTTY: true })
		await logEntry({ colorize: true, logger: stream })
		expect(getOutput(stream)).toBe(COLORED_OUTPUT)
	})
})

describe('setDefaultLogOptions', () => {
	const target = createStream()
	const terminal = createStream({ isTTY: true })

	it.each([
		{ expected: COLORED_OUTPUT, options: [target, { colorize: true }], stream: target },
		{ expected: COLORED_OUTPUT, options: [{ colorize: true }, target], stream: target },
		{ expected: PLAIN_OUTPUT, options: [terminal, { colorize: false }], stream: terminal },
		{ expected: PLAIN_OUTPUT, options: [{ colorize: false }, terminal], stream: terminal },
	])('should keep the log target and colorize from separate calls', async (testCase) => {
		testCase.stream.write.mockClear()
		vi.resetModules()
		const { log, setDefaultLogOptions } = await import('../../src/node/index.js')
		setDefaultLogOptions({ name: 'test' })
		for (const logToConsole of testCase.options) {
			setDefaultLogOptions({ logToConsole })
		}

		log.withMetadata({ count: 1 }).info('Hello')
		expect(getOutput(testCase.stream)).toBe(testCase.expected)
	})
})

describe('line wrapping', () => {
	beforeEach(() => {
		// The terminal width is cached when it's first needed
		vi.resetModules()
	})

	afterEach(() => {
		vi.doUnmock('terminal-size')
	})

	async function getLines(options: LogOptions['logToConsole'], stream: Stream): Promise<string[]> {
		const { createLogger } = await import('../../src/node/index.js')
		createLogger({ logToConsole: options, name: 'test' }).info(LONG_MESSAGE)
		return getOutput(stream).trimEnd().split('\n')
	}

	it('should wrap long messages in a terminal', async () => {
		const stream = createStream({ isTTY: true })
		const lines = await getLines({ colorize: false, logger: stream }, stream)
		expect(lines.length).toBeGreaterThan(1)
		expect(lines.join(' ')).toBe(`TIME INFO  [test] ${LONG_MESSAGE}`)
	})

	it('should assume 80 columns while the terminal reports a width of 0', async () => {
		const terminalSize = vi.fn(() => ({ columns: 0, rows: 0 }))
		vi.doMock('terminal-size', () => ({ default: terminalSize }))

		async function getLongestLine(): Promise<number> {
			const stream = createStream({ isTTY: true })
			const lines = await getLines({ colorize: false, logger: stream }, stream)
			return Math.max(...lines.map((line) => line.length))
		}

		const unknown = await getLongestLine()
		terminalSize.mockReturnValue({ columns: 40, rows: 24 })
		process.emit('SIGWINCH')
		const resized = await getLongestLine()
		terminalSize.mockReturnValue({ columns: 0, rows: 0 })
		process.emit('SIGWINCH')
		const unknownAgain = await getLongestLine()

		// The words are up to 6 characters long, so lines can be a bit shorter
		expect(unknown).toBeGreaterThan(80 - 7)
		expect(unknown).toBeLessThanOrEqual(80)
		expect(resized).toBeLessThanOrEqual(40)
		expect(unknownAgain).toBe(unknown)
	})

	it('should wrap long messages in a dumb terminal', async () => {
		vi.stubEnv('TERM', 'dumb')
		const stream = createStream({ isTTY: true })
		const lines = await getLines(stream, stream)
		expect(lines.length).toBeGreaterThan(1)
	})

	it('should keep long messages on one line if the output is not a terminal', async () => {
		const stream = createStream()
		expect(await getLines(stream, stream)).toEqual([`TIME INFO  [test] ${LONG_MESSAGE}`])
	})

	it('should keep long messages on one line if only the color is forced', async () => {
		vi.stubEnv('FORCE_COLOR', '1')
		const stream = createStream()
		expect(await getLines(stream, stream)).toEqual([
			`${COLORED_TIME} ${COLORED_LEVEL} ${COLORED_NAME} ${LONG_MESSAGE}`,
		])
	})

	it('should wrap at the configured width if the output is not a terminal', async () => {
		const stream = createStream()
		const lines = await getLines(
			{ colorize: false, getTerminalWidth: () => 60, logger: stream },
			stream,
		)
		expect(lines.length).toBeGreaterThan(1)
		expect(lines.every((line) => line.length <= 60)).toBe(true)
	})

	it('should spread large objects over multiple lines if the output is not a terminal', async () => {
		const { createLogger } = await import('../../src/node/index.js')
		const stream = createStream()
		const metadata = { first: 'a'.repeat(70), second: 'b'.repeat(70) }
		createLogger({ logToConsole: stream, name: 'test' }).metadataOnly(metadata)
		expect(getOutput(stream)).toContain(
			`{\n  first: '${metadata.first}',\n  second: '${metadata.second}'\n}`,
		)
	})
})
