import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const MALFORMED_ERROR_REGEX = /default logger name from ".*package\.json"/v

describe('default name from package.json', () => {
	const originalCwd = process.cwd()
	let directory: string

	beforeEach(async () => {
		directory = await mkdtemp(path.join(os.tmpdir(), 'lognow-name-'))
		process.chdir(directory)
	})

	afterEach(async () => {
		process.chdir(originalCwd)
		vi.resetModules()
		await rm(directory, { force: true, recursive: true })
	})

	/**
	 * The name is cached per module instance, so each lookup needs a fresh
	 * import.
	 */
	async function getDefaultName(): Promise<unknown> {
		vi.resetModules()
		const { createLogger } = await import('../../src/node/index.js')
		return createLogger({ logToConsole: false }).getContext().name
	}

	async function writePackageJson(content: string, ...segments: string[]): Promise<void> {
		await writeFile(path.join(directory, ...segments, 'package.json'), content)
	}

	it('should use the name in the working directory', async () => {
		await writePackageJson('{ "name": "@scope/some-app" }')
		expect(await getDefaultName()).toBe('@scope/some-app')
	})

	it('should search parent directories and prefer the nearest file', async () => {
		await mkdir(path.join(directory, 'inner', 'deep', 'er'), { recursive: true })
		await writePackageJson('{ "name": "outer" }')
		process.chdir(path.join(directory, 'inner', 'deep', 'er'))
		expect(await getDefaultName()).toBe('outer')

		await writePackageJson('{ "name": "inner" }', 'inner')
		expect(await getDefaultName()).toBe('inner')
	})

	it('should skip a directory named package.json', async () => {
		await mkdir(path.join(directory, 'inner', 'package.json'), { recursive: true })
		await writePackageJson('{ "name": "outer" }')
		process.chdir(path.join(directory, 'inner'))
		expect(await getDefaultName()).toBe('outer')
	})

	it('should trim the name', async () => {
		await writePackageJson('{ "name": " padded " }')
		expect(await getDefaultName()).toBe('padded')
	})

	it.each(['{}', '{ "name": "" }', '{ "name": 5 }', 'null', '[]'])(
		'should be unnamed when package.json is %s',
		async (content) => {
			await writePackageJson(content)
			expect(await getDefaultName()).toBeUndefined()
		},
	)

	it('should be unnamed when no package.json exists', async () => {
		process.chdir(path.parse(directory).root)
		expect(await getDefaultName()).toBeUndefined()
	})

	it('should identify the file when package.json is malformed', async () => {
		await writePackageJson('{ "name": ')
		await expect(getDefaultName()).rejects.toThrow(MALFORMED_ERROR_REGEX)
	})
})
