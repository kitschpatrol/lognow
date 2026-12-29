/**
 * Unit tests for log entry timestamps.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getTimestamp, timestampToDate } from '../../src/loglayer/timestamp.js'

beforeEach(() => {
	vi.useFakeTimers()
})

afterEach(() => {
	vi.useRealTimers()
})

describe('getTimestamp', () => {
	it('should follow the clock in any direction', () => {
		const times = [
			'2026-10-11T15:00:00.000Z',
			'2026-10-11T15:00:00.000Z',
			'2026-10-11T15:00:00.001Z',
			'2026-10-11T15:00:01.001Z',
			'2026-10-11T15:00:00.001Z',
			'1969-12-31T23:59:59.999Z',
			'+010000-01-01T00:00:00.000Z',
		]

		const timestamps = times.map((time) => {
			vi.setSystemTime(new Date(time))
			return getTimestamp()
		})

		expect(timestamps).toEqual(times)
	})
})

describe('timestampToDate', () => {
	it('should convert the latest timestamp', () => {
		const now = new Date('2026-10-11T15:00:00.123Z')
		vi.setSystemTime(now)

		expect(timestampToDate(getTimestamp())).toEqual(now)
	})

	it('should convert timestamps from other sources', () => {
		getTimestamp()

		const expected = new Date(Date.UTC(2020, 0, 1))
		expect(timestampToDate('2020-01-01T00:00:00.000Z')).toEqual(expected)
		expect(timestampToDate('2020-01-01T02:00:00+02:00')).toEqual(expected)
	})
})
