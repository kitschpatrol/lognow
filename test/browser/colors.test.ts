/**
 * Tests for colors and line wrapping in browsers
 */

import { expect, it, vi } from 'vitest'
import { createLogger } from '../../src/browser/index.js'
import { getCallString, stripDynamic } from '../helpers/test-helpers.js'

const TIME_REGEX = /\d{2}:\d{2}:\d{2}\.\d{3}/v
const ESCAPE = '\u{1B}'
const COLORED_TIME = `${ESCAPE}[90mTIME${ESCAPE}[39m`
const COLORED_LEVEL = `${ESCAPE}[1m${ESCAPE}[34mINFO ${ESCAPE}[39m${ESCAPE}[22m`
const COLORED_NAME = `${ESCAPE}[1m${ESCAPE}[90m[test]${ESCAPE}[39m${ESCAPE}[22m`
const COLORED_MESSAGE = `${COLORED_TIME} ${COLORED_LEVEL} ${COLORED_NAME} Hello`

vi.hoisted(() => {
	// Headless Chromium lacks this global, which has to exist before the import
	vi.stubGlobal('chrome', {})
})

it('should color console output by default', () => {
	const mockConsole = { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }
	createLogger({ logToConsole: mockConsole, name: 'test' }).info('Hello')
	expect(getCallString(mockConsole.info).replace(TIME_REGEX, 'TIME')).toBe(COLORED_MESSAGE)
})

it('should color stream output by default, without an isTTY property', () => {
	const write = vi.fn()
	createLogger({ logToConsole: { write }, name: 'test' }).withMetadata({ count: 1 }).info('Hello')
	expect(getCallString(write).replace(TIME_REGEX, 'TIME')).toBe(
		`${COLORED_MESSAGE}\n{ count: ${ESCAPE}[33m1${ESCAPE}[39m }\n`,
	)
})

it('should not color any part of the output if the browser does not support it', () => {
	vi.stubGlobal('chrome', undefined)
	const write = vi.fn()

	try {
		createLogger({ logToConsole: { write }, name: 'test' }).withMetadata({ count: 1 }).info('Hello')
	} finally {
		vi.stubGlobal('chrome', {})
	}

	expect(getCallString(write)).not.toContain(ESCAPE)
})

it('should wrap long messages at 120 columns', () => {
	const mockConsole = { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }
	createLogger({ logToConsole: mockConsole }).info('word '.repeat(60).trim())

	const lines = stripDynamic(getCallString(mockConsole.info)).split('\n')
	expect(lines.length).toBeGreaterThan(1)
	expect(lines.every((line) => line.length <= 120)).toBe(true)
})
