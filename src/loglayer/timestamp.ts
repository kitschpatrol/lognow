/**
 * Log entry timestamps. The logger stamps every log call, and the transports
 * render the result.
 */

let latestTime = NaN
let latestTimestamp = ''

/**
 * Get the current time in the same format as `new Date().toISOString()`. That
 * call takes longer than the rest of a simple log call, so all calls within the
 * same millisecond share one string.
 */
export function getTimestamp(): string {
	const now = new Date()
	const time = now.getTime()
	if (time !== latestTime) {
		latestTimestamp = now.toISOString()
		latestTime = time
	}

	return latestTimestamp
}

/**
 * Convert a timestamp to a date. Doesn't parse the latest `getTimestamp` result
 * again, since that's usually the timestamp of the entry being rendered.
 */
export function timestampToDate(timestamp: string): Date {
	return new Date(timestamp === latestTimestamp ? latestTime : timestamp)
}
