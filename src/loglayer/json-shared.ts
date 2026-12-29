import type { LogLayerTransportParams } from '@loglayer/transport'
import { stringify as safeStableStringify } from '@kitschpatrol/safe-stable-stringify'
import { serializeError } from 'serialize-error'
import { getTimestamp } from './timestamp'

/**
 * Check if object has a property
 */
export function hasOwnProperties(object: Record<string, unknown>): boolean {
	// Optimization
	// eslint-disable-next-line guard-for-in, no-unreachable-loop, ts/naming-convention
	for (const _ in object) {
		return true
	}

	return false
}

/**
 * Options for paramsToJsonString function
 *
 * @public
 */
export type ParamsToJsonStringOptions = {
	staticData?: (() => Record<string, unknown>) | Record<string, unknown>
	timestampFn?: () => number | string
}

/**
 * Build a structured log entry object from transport params.
 */
export function paramsToLogEntry(
	params: LogLayerTransportParams,
	options: ParamsToJsonStringOptions = {},
): Record<string, unknown> {
	const { staticData, timestampFn = getTimestamp } = options

	const { name, parentNames, timestamp, ...restOfContext } = (params.context ?? {}) as {
		name?: string | undefined
		parentNames?: string[] | undefined
		timestamp?: string | undefined
	}

	const errorObject =
		!('error' in params) || params.error === null || params.error === undefined
			? undefined
			: (params.error as unknown as Error)

	const metadataObject =
		params.metadata === undefined || !hasOwnProperties(params.metadata)
			? undefined
			: params.metadata

	const restOfContextObject = hasOwnProperties(restOfContext) ? restOfContext : undefined

	// Strip undefined values so inspect() doesn't render them
	return Object.fromEntries(
		Object.entries({
			context: restOfContextObject,
			error: errorObject,
			level: params.logLevel,
			messages: params.messages,
			metadata: metadataObject,
			name,
			parentNames,
			timestamp: timestamp ?? timestampFn(),
			...(staticData && (typeof staticData === 'function' ? staticData() : staticData)),
		}).filter(([, v]) => v !== undefined),
	)
}

/**
 * Much mirrored from FileRotationTransport
 */
export function paramsToJsonString(
	params: LogLayerTransportParams,
	options?: ParamsToJsonStringOptions,
): string {
	const logEntry = paramsToLogEntry(params, options)
	// Only use the error-serializing replacer when an error is present
	return (
		(logEntry.error === undefined
			? safeStableStringify(logEntry)
			: safeStableStringify(logEntry, replacer)) ?? ''
	)
}

function replacer(this: unknown, _: unknown, value: unknown) {
	return value instanceof Error ? serializeError(value) : value
}
