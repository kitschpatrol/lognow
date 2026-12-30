/**
 * Transport tests for Node.js environment
 */

import nodeConsole, { Console } from 'node:console'
import { Writable } from 'node:stream'
import { stripVTControlCharacters } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JsonBasicTransportConfig } from '../../src/node/index.js'
import { JsonBasicTransport } from '../../src/loglayer/json-basic-transport.js'
import { PrettyBasicTransport } from '../../src/loglayer/pretty-basic-transport.js'
import { createLogger } from '../../src/node/index.js'

const TIMESTAMP_REGEX = /\d{2}:\d{2}:\d{2}\.\d{3}/v

const ESCAPE = '\u{1B}'

function red(text: string): string {
	return `${ESCAPE}[31m${text}${ESCAPE}[39m`
}

/** Log a message to a 20-column terminal and return the lines written. */
function getPrettyLines(message: string): string[] {
	const write = vi.fn<(chunk: string) => void>()
	new PrettyBasicTransport({
		colorize: false,
		getTerminalWidth: () => 20,
		logger: { write },
		showLevel: false,
		showTime: false,
	}).shipToLogger({ context: {}, logLevel: 'info', messages: [message] })

	return write.mock.calls
		.map(([chunk]) => chunk)
		.join('')
		.trimEnd()
		.split('\n')
}

describe('PrettyBasicTransport', () => {
	it('should create a pretty transport', () => {
		const transport = new PrettyBasicTransport({
			logger: process.stdout,
		})

		expect(transport).toBeDefined()
	})

	it('should format log messages', () => {
		const mockWrite = vi.fn()
		const mockStream = {
			write: mockWrite,
		}

		const transport = new PrettyBasicTransport({
			colorize: false,
			logger: mockStream,
		})

		transport.shipToLogger({
			context: {},
			logLevel: 'info',
			messages: ['Test message'],
		})

		expect(mockWrite).toHaveBeenCalled()
	})

	it('should respect showTime option', () => {
		const output: string[] = []
		const mockStream = {
			write(chunk: string) {
				output.push(chunk)
			},
		}

		const transport = new PrettyBasicTransport({
			colorize: false,
			logger: mockStream,
			showTime: false,
		})

		transport.shipToLogger({
			context: {},
			logLevel: 'info',
			messages: ['No timestamp'],
		})

		expect(output.length).toBeGreaterThan(0)
		// Should not contain timestamp pattern (HH:MM:SS.mmm)
		expect(output[0]).not.toMatch(TIMESTAMP_REGEX)
	})

	it('should show the time of the log entry instead of the current time', () => {
		const write = vi.fn<(chunk: string) => void>()
		new PrettyBasicTransport({ colorize: false, logger: { write } }).shipToLogger({
			context: { timestamp: new Date(2020, 0, 1, 1, 2, 3, 4).toISOString() },
			logLevel: 'info',
			messages: ['Forwarded'],
		})

		expect(write).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('01:02:03.004'))
	})

	it('should respect showLevel option', () => {
		const output: string[] = []
		const mockStream = {
			write(chunk: string) {
				output.push(chunk)
			},
		}

		const transport = new PrettyBasicTransport({
			colorize: false,
			logger: mockStream,
			showLevel: false,
			showTime: false,
		})

		transport.shipToLogger({
			context: {},
			logLevel: 'info',
			messages: ['No level'],
		})

		expect(output.length).toBeGreaterThan(0)
		expect(output[0]).not.toContain('INFO')
	})

	it('should respect showName option', () => {
		const output: string[] = []
		const mockStream = {
			write(chunk: string) {
				output.push(chunk)
			},
		}

		const transport = new PrettyBasicTransport({
			colorize: false,
			logger: mockStream,
			showLevel: false,
			showName: false,
			showTime: false,
		})

		transport.shipToLogger({
			context: { name: 'test-logger' },
			logLevel: 'info',
			messages: ['No name'],
		})

		expect(output.length).toBeGreaterThan(0)
		expect(output[0]).not.toContain('[test-logger]')
	})

	it('should render an empty name as no name prefix', () => {
		const output: string[] = []
		const mockStream = {
			write(chunk: string) {
				output.push(chunk)
			},
		}

		const transport = new PrettyBasicTransport({
			colorize: false,
			logger: mockStream,
			showLevel: false,
			showTime: false,
		})

		transport.shipToLogger({
			context: { name: '' },
			logLevel: 'info',
			messages: ['No name prefix'],
		})

		expect(output.length).toBeGreaterThan(0)
		expect(output[0]).not.toContain('[]')
	})

	it('should wrap long messages at the terminal width', () => {
		const lines = getPrettyLines('one two three four five six seven')

		expect(lines).toEqual(['| one two three four', 'five six seven'])
	})

	it('should measure wide characters and ignore color codes when wrapping', () => {
		// Each of these characters is two columns wide
		const lines = getPrettyLines(red('日本語 日本語 日本語 日本語'))

		expect(lines.map((line) => stripVTControlCharacters(line))).toEqual([
			'| 日本語 日本語',
			'日本語 日本語',
		])
	})

	it('should keep message colors on every wrapped line', () => {
		const lines = getPrettyLines(red('one two three four five six seven'))

		expect(lines).toEqual([`| ${red('one two three four')}`, red('five six seven')])
	})

	it('should not wrap when only the color codes exceed the terminal width', () => {
		const message = red('one two three')

		expect(getPrettyLines(message)).toEqual([`| ${message}`])
	})

	it('should trim trailing spaces when only the color codes exceed the terminal width', () => {
		expect(getPrettyLines(red('one two   '))).toEqual([`| ${red('one two')}`])
	})

	it('should trim every line when only the color codes exceed the terminal width', () => {
		expect(getPrettyLines(`${red('one  ')}\nthree`)).toEqual([`| ${red('one')}`, 'three'])
	})

	it('should format different log levels', () => {
		const mockWrite = vi.fn()
		const mockStream = { write: mockWrite }

		const transport = new PrettyBasicTransport({
			colorize: false,
			logger: mockStream,
		})

		const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const

		for (const level of levels) {
			transport.shipToLogger({
				context: {},
				logLevel: level,
				messages: [`${level} message`],
			})
		}

		expect(mockWrite).toHaveBeenCalledTimes(levels.length)
	})

	it('should handle metadata objects', () => {
		const mockWrite = vi.fn()
		const mockStream = { write: mockWrite }

		const transport = new PrettyBasicTransport({
			colorize: false,
			logger: mockStream,
		})

		transport.shipToLogger({
			context: {},
			logLevel: 'info',
			messages: ['Message with metadata'],
			metadata: { count: 42, key: 'value' },
		})

		expect(mockWrite).toHaveBeenCalled()
	})

	it('should not render an empty metadata object', () => {
		const output: string[] = []
		const mockStream = {
			write(chunk: string) {
				output.push(chunk)
			},
		}

		const transport = new PrettyBasicTransport({
			colorize: false,
			logger: mockStream,
			showLevel: false,
			showTime: false,
		})

		transport.shipToLogger({
			context: {},
			logLevel: 'info',
			messages: ['msg'],
			metadata: {},
		})

		expect(output.length).toBeGreaterThan(0)
		expect(output[0]).toContain('msg')
		// An empty metadata object must be omitted, not dumped as `{}`.
		expect(output[0]).not.toContain('{}')
	})

	it('should handle error objects', () => {
		const mockWrite = vi.fn()
		const mockStream = { write: mockWrite }

		const transport = new PrettyBasicTransport({
			colorize: false,
			logger: mockStream,
		})

		const error = new Error('Test error')

		transport.shipToLogger({
			context: {},
			error,
			logLevel: 'error',
			messages: ['Error occurred'],
		})

		expect(mockWrite).toHaveBeenCalled()
	})

	it('should handle console-like targets', () => {
		const mockConsole = {
			debug: vi.fn(),
			error: vi.fn(),
			info: vi.fn(),
			trace: vi.fn(),
			warn: vi.fn(),
		}

		const transport = new PrettyBasicTransport({
			colorize: false,
			logger: mockConsole,
		})

		transport.shipToLogger({
			context: {},
			logLevel: 'info',
			messages: ['Console test'],
		})

		expect(mockConsole.info).toHaveBeenCalled()
	})

	it('should style different value types', () => {
		const transport = new PrettyBasicTransport({
			colorize: false,
			logger: process.stdout,
		})

		const undef = undefined
		expect(transport.style(undef)).toBe('undefined')
		expect(transport.style(undef)).toBe('undefined')
		expect(transport.style(true)).toBe('true')
		expect(transport.style(42)).toBe('42')
		expect(transport.style('string')).toBe('string')
	})
})

describe('JsonBasicTransport', () => {
	it('should create a JSON transport', () => {
		const transport = new JsonBasicTransport({
			logger: process.stdout,
		})

		expect(transport).toBeDefined()
	})

	it('should output JSON strings', () => {
		const output: string[] = []
		const mockStream = {
			write(chunk: string) {
				output.push(chunk)
			},
		}

		const transport = new JsonBasicTransport({
			logger: mockStream,
		})

		transport.shipToLogger({
			context: {},
			logLevel: 'info',
			messages: ['JSON test'],
		})

		expect(output.length).toBeGreaterThan(0)
		expect(() => {
			JSON.parse(output[0] ?? '')
		}).not.toThrow()
	})

	it('should include all log properties in JSON', () => {
		const output: string[] = []
		const mockStream = {
			write(chunk: string) {
				output.push(chunk)
			},
		}

		const transport = new JsonBasicTransport({
			logger: mockStream,
		})

		transport.shipToLogger({
			context: { name: 'test' },
			logLevel: 'info',
			messages: ['Test message'],
			metadata: { key: 'value' },
		})

		expect(output.length).toBeGreaterThan(0)
		const parsed: unknown = JSON.parse(output[0] ?? '')

		expect(parsed).toHaveProperty('level', 'info')
		expect(parsed).toHaveProperty('messages')
		expect(parsed).toHaveProperty('messages', expect.arrayContaining(['Test message']))
	})

	it('should respect pretty option', () => {
		const mockWrite = vi.fn()
		const mockStream = { write: mockWrite }

		const transport = new JsonBasicTransport({
			logger: mockStream,
			pretty: true,
		})

		transport.shipToLogger({
			context: {},
			logLevel: 'info',
			messages: ['Pretty JSON'],
		})

		expect(mockWrite).toHaveBeenCalled()
	})

	it('should handle different log levels', () => {
		const mockConsole = {
			debug: vi.fn(),
			error: vi.fn(),
			info: vi.fn(),
			trace: vi.fn(),
			warn: vi.fn(),
		}

		const transport = new JsonBasicTransport({
			logger: mockConsole,
		})

		const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const

		for (const level of levels) {
			transport.shipToLogger({
				context: {},
				logLevel: level,
				messages: [`${level} message`],
			})
		}

		expect(mockConsole.trace).toHaveBeenCalled()
		expect(mockConsole.debug).toHaveBeenCalled()
		expect(mockConsole.info).toHaveBeenCalled()
		expect(mockConsole.warn).toHaveBeenCalled()
		expect(mockConsole.error).toHaveBeenCalledTimes(2) // Error and fatal
	})

	it('should serialize complex objects', () => {
		const output: string[] = []
		const mockStream = {
			write(chunk: string) {
				output.push(chunk)
			},
		}

		const transport = new JsonBasicTransport({
			logger: mockStream,
		})

		const complexObject = {
			array: [1, 2, 3],
			nested: {
				deep: {
					value: 'test',
				},
			},
		}

		transport.shipToLogger({
			context: complexObject,
			logLevel: 'info',
			messages: ['Complex object'],
		})

		expect(output.length).toBeGreaterThan(0)
		expect(() => {
			JSON.parse(output[0] ?? '')
		}).not.toThrow()
	})

	it('should handle circular references', () => {
		const mockWrite = vi.fn()
		const mockStream = { write: mockWrite }

		const transport = new JsonBasicTransport({
			logger: mockStream,
		})

		const circular: Record<string, unknown> = { name: 'circular' }
		circular.self = circular

		expect(() => {
			transport.shipToLogger({
				context: circular,
				logLevel: 'info',
				messages: ['Circular'],
			})
		}).not.toThrow()
	})

	it('should mark circular references with the referenced ancestor depth', () => {
		const output: string[] = []
		const mockStream = {
			write(chunk: string) {
				output.push(chunk)
			},
		}

		const transport = new JsonBasicTransport({
			logger: mockStream,
		})

		const circular: Record<string, unknown> = { name: 'circular' }
		circular.self = circular

		transport.shipToLogger({
			context: {},
			logLevel: 'info',
			messages: ['Circular'],
			metadata: { circular },
		})

		const parsed: unknown = JSON.parse(output[0] ?? '')

		expect(parsed).toHaveProperty('metadata.circular.self', '[Circular: 2]')
	})
})

describe('JSON logs to a Node.js console', () => {
	class AppConsole extends Console {}

	it.each([
		{ createConsole: (stream: Writable) => new Console(stream, stream), description: 'a console' },
		{
			createConsole: (stream: Writable) => new AppConsole(stream, stream),
			description: 'a subclass',
		},
	])('should be valid JSON at every level for $description', ({ createConsole }) => {
		const chunks: string[] = []
		const stream = new Writable({
			write(chunk, _, callback) {
				chunks.push(String(chunk))
				callback()
			},
		})
		const logger = createLogger({
			logJsonToConsole: createConsole(stream),
			logToConsole: false,
			verbose: true,
		})

		const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const
		for (const level of levels) {
			logger[level]('Hello')
		}

		const lines = chunks.join('').trimEnd().split('\n')
		expect(lines.map((line) => (JSON.parse(line) as { level: string }).level)).toEqual(levels)
	})

	it('should send trace logs to debug for the global console', () => {
		// Vitest replaces the global console, but not the module's export
		const debug = vi.spyOn(nodeConsole, 'debug').mockImplementation(() => undefined)
		const trace = vi.spyOn(nodeConsole, 'trace').mockImplementation(() => undefined)

		try {
			createLogger({
				logJsonToConsole: nodeConsole,
				logToConsole: false,
				verbose: true,
			}).trace('Hello')
			expect(trace).not.toHaveBeenCalled()
			expect(debug).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('"level":"trace"'))
		} finally {
			vi.restoreAllMocks()
		}
	})
})

describe('JSON console colors', () => {
	afterEach(() => {
		vi.unstubAllEnvs()
	})

	function getJsonOutput(options: JsonBasicTransportConfig, variables: string[]): string {
		for (const name of ['FORCE_COLOR', 'NO_COLOR']) {
			vi.stubEnv(name, variables.includes(name) ? '1' : undefined)
		}

		const write = vi.fn<(chunk: string) => void>()
		createLogger({
			logJsonToConsole: { ...options, logger: { write } },
			logToConsole: false,
		}).info('Hello')
		return write.mock.calls.map(([chunk]) => chunk).join('')
	}

	it.each([
		{ options: {}, variables: [] },
		{ options: {}, variables: ['FORCE_COLOR'] },
		{ options: { colorize: false }, variables: ['FORCE_COLOR'] },
		{ options: {}, variables: ['FORCE_COLOR', 'NO_COLOR'] },
		{ options: { colorize: true }, variables: ['NO_COLOR'] },
	])('should be valid JSON with $options and $variables', ({ options, variables }) => {
		expect(JSON.parse(getJsonOutput(options, variables))).toHaveProperty('messages', ['Hello'])
	})

	it.each([
		{ options: { colorize: true }, variables: [] },
		{ options: { pretty: true }, variables: ['FORCE_COLOR'] },
		{ options: { colorize: false, pretty: true }, variables: ['FORCE_COLOR'] },
		{ options: { colorize: true }, variables: ['FORCE_COLOR', 'NO_COLOR'] },
		{ options: { pretty: true }, variables: ['FORCE_COLOR', 'NO_COLOR'] },
	])('should be colored with $options and $variables', ({ options, variables }) => {
		expect(getJsonOutput(options, variables)).toContain(`${ESCAPE}[32m'Hello'${ESCAPE}[39m`)
	})

	it.each([
		{ options: { pretty: true }, variables: [] },
		{ options: { colorize: true, pretty: true }, variables: ['NO_COLOR'] },
	])('should not be colored with $options and $variables', ({ options, variables }) => {
		expect(getJsonOutput(options, variables)).not.toContain(ESCAPE)
	})
})

describe('Transport integration', () => {
	it('should support multiple transports', () => {
		const mockConsole = {
			debug: vi.fn(),
			error: vi.fn(),
			info: vi.fn(),
			trace: vi.fn(),
			warn: vi.fn(),
		}

		const mockJsonConsole = {
			debug: vi.fn(),
			error: vi.fn(),
			info: vi.fn(),
			trace: vi.fn(),
			warn: vi.fn(),
		}

		const logger = createLogger({
			logJsonToConsole: mockJsonConsole,
			logToConsole: mockConsole,
			name: 'multi-transport',
		})

		logger.info('Multiple transports')
		expect(mockConsole.info).toHaveBeenCalled()
		expect(mockJsonConsole.info).toHaveBeenCalled()
	})

	it('should allow disabling transports', () => {
		const logger = createLogger({
			logJsonToConsole: false,
			logJsonToFile: false,
			logToConsole: false,
			name: 'no-transports',
		})

		expect(() => {
			logger.info('No output')
		}).not.toThrow()
	})
})

describe('Custom transport targets', () => {
	it('should support process.stdout', () => {
		const mockStream = {
			write: vi.fn(),
		}

		const logger = createLogger({
			logToConsole: mockStream,
			name: 'stdout-test',
		})

		logger.info('To stdout')
		expect(mockStream.write).toHaveBeenCalled()
	})

	it('should support process.stderr', () => {
		const mockStream = {
			write: vi.fn(),
		}

		const logger = createLogger({
			logToConsole: mockStream,
			name: 'stderr-test',
		})

		logger.error('To stderr')
		expect(mockStream.write).toHaveBeenCalled()
	})

	it.each([
		{ traceOptions: {}, traceState: 'missing' },
		{ traceOptions: { trace: undefined }, traceState: 'undefined' },
	])(
		'should send trace logs to debug when a console-like target has $traceState trace',
		({ traceOptions }) => {
			const prettyTarget = {
				...traceOptions,
				debug: vi.fn(),
				error: vi.fn(),
				info: vi.fn(),
				warn: vi.fn(),
			}
			const jsonTarget = {
				...traceOptions,
				debug: vi.fn(),
				error: vi.fn(),
				info: vi.fn(),
				warn: vi.fn(),
			}

			const logger = createLogger({
				logJsonToConsole: jsonTarget,
				logToConsole: prettyTarget,
				name: 'no-trace',
				verbose: true,
			})

			logger.trace('Trace without trace')
			expect(prettyTarget.debug).toHaveBeenCalledOnce()
			expect(jsonTarget.debug).toHaveBeenCalledOnce()
		},
	)

	it('should support custom stream', () => {
		const mockStream = {
			write: vi.fn(),
		}

		const logger = createLogger({
			logToConsole: mockStream,
			name: 'custom-stream',
		})

		logger.info('Custom stream test')
		expect(mockStream.write).toHaveBeenCalled()
	})
})
