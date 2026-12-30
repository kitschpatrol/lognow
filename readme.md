<!-- title -->

# lognow

<!-- /title -->

<!-- badges({ npmDownloads: true }) -->

[![NPM Package lognow](https://img.shields.io/npm/v/lognow.svg)](https://www.npmjs.com/package/lognow)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/license/mit)
[![CI](https://github.com/kitschpatrol/lognow/actions/workflows/ci.yml/badge.svg)](https://github.com/kitschpatrol/lognow/actions/workflows/ci.yml)
[![NPM Downloads lognow](https://img.shields.io/npm/dm/lognow)](https://www.npmjs.com/package/lognow)

<!-- /badges -->

<!-- short-description -->

**Quick and clean universal logging.**

<!-- /short-description -->

## Overview

> [!WARNING]
>
> Lognow is under development. It should not be considered suitable for general use until a 1.0 release.

Somehow, no single logging library out there quite worked for my purposes... so it's come to this.

Lognow provides a handful of helpers and turn-key configurations for (my) typical logging needs. It's a thin wrapper over the [LogLayer](https://loglayer.dev) project, allowing its use in a consistent, pre-configured, and unobtrusive way.

It provides:

- Pretty console logs by default with a reasonable amount of metadata, colorization, object formatting, error handling, etc.
- Rotating JSONL file logs to system-standard locations enabled via a single option flag.
- A universal / isomorphic implementation with support for Node.js, web browsers, and Electron.
- A plausible strategy for log dependency injection in library projects and integration with other logging systems.
- The most painless Electron logging setup in the business.

It's probably most similar aesthetically to [tslog](https://tslog.js.org), but with the extra interoperability abstractions provided by [LogLayer](https://loglayer.dev), and integrated Electron support a la [electron-log](https://github.com/megahertz/electron-log).

This library is not designed to be infinitely configurable or extensible. Instead, it's designed to cover 95% of my use-cases with a single import, and gets to 99% with a few lines of configuration.
For the remaining 1% of my logging needs, it makes more sense to just work with LogLayer directly.

## Getting started

<!-- dependencies -->

### Dependencies

- [Node.js](https://nodejs.org/) 22.12.0 or newer (specifically `^22.12.0 || ^24.0.0 || >=26.0.0`)

<!-- /dependencies -->

Or any recent web browser.

### Installation

#### Local

```sh
npm install lognow
```

#### CDN

A bundled and minified ES module is available on CDNs:

```ts
import { log } from 'https://cdn.jsdelivr.net/npm/lognow'
```

or

```ts
import { log } from 'https://unpkg.com/lognow'
```

### Quick Start

```ts
import { log } from 'lognow'

// Simple logging
log.info('Hello, world!')

// With metadata
log.withMetadata({ action: 'login', userId: '123' }).info('User logged in')

// With persistent context
log.withContext({ requestId: 'req-456' })
log.info('Processing request')
log.info('Request completed')
// Both logs include the requestId context

// Different log levels
log.debug('Debug message')
log.warn('Warning message')
log.error('Error message')
```

## Usage

### Basic

Most of the time, it makes sense to just import the default log instance:

```ts
import { log } from 'lognow'

log.info('What hath God wrought?')
```

By default, you'll get a timestamped pretty log in the console or terminal:

```txt
12:47:56.394 INFO | What hath God wrought?
```

Each log entry is timestamped when the logging call occurs, and that timestamp is shared across its outputs.

> [!IMPORTANT]
>
> The log instance's interface is a bit different than a typical `Console` object — it's a LogLayer `ILogLayer` instance, so instead of passing objects and metadata directly to the logging method, additional methods are chained together to separate message strings from metadata or context objects.

A quick example:

```ts
import { log } from 'lognow'

log.withMetadata({ energy: 2, mood: 3 }).info('vibe check')
```

```txt
15:09:21.011 INFO | vibe check
{ mood: 3, energy: 2 }
```

This is a bit of extra work, but it disambiguates your logging intent in such a way that future interoperability with different logging targets is assured.

See the [LogLayer docs](https://loglayer.dev) for a full description of the interface.

### Log Levels

Lognow supports six log levels, from least to most severe:

```ts
import { log } from 'lognow'

log.trace('Detailed debugging information')
log.debug('General debugging information')
log.info('Informational messages')
log.warn('Warning messages')
log.error('Error messages')
log.fatal('Fatal error messages')
```

By default, only `info` and above are displayed. Use the `verbose` option to show all levels (see [Configuration](#configuration) below).

### Logging Errors

Errors are automatically formatted with stack traces:

```ts
import { log } from 'lognow'

try {
  throw new Error('Something went wrong!')
} catch (error) {
  log.error('Failed to process request', error)
}
```

```txt
15:09:21.011 ERROR | Failed to process request
Error: Something went wrong!
    at Object.<anonymous> (/path/to/file.ts:4:9)
    ...
```

### Context vs Metadata

The underlying LogLayer library provides two basic ways to attach data to your logs:

- **`withMetadata()`** - Ephemeral: Attaches data to a single log entry
- **`withContext()`** - Persistent: Adds context to the logger instance itself, which persists across all subsequent log calls on that instance

```ts
import { log } from 'lognow'

// Metadata: attached to one log only
log.withMetadata({ requestId: '123' }).info('Processing request')
log.info('This log has no metadata')

// Context: modifies the logger instance
log.withContext({ requestId: '123', userId: '456' })
log.info('Starting request')
log.info('Request completed')
// Both logs will include the context (requestId and userId)
```

### Multiple Messages

You can pass multiple messages to a single log call, but they must be a primitive type (objects need to be passed as metadata or context):

```ts
import { log } from 'lognow'

log.info('User logged in', 'Session started', 'Welcome email sent')
```

```txt
15:09:21.011 INFO | User logged in Session started Welcome email sent
```

### Options

Lognow has just six options:

#### `name`

Set the name of the logger, which is used as a prefix in messages logged to a console, and as extra metadata in logs written to files.

The default behavior depends on your runtime context:

- Browser projects default to undefined.
- Node projects with a `package.json` will default to the package name.
- Electron projects default to `"Main"` for the main process and `"Renderer"` for the renderer process.

#### `logToConsole`

Set to `true` or `false` to enable or disable pretty console logging.

Defaults to `true`.

Alternately, set to any Console- or Stream-like log target, or a partial `PrettyBasicTransportConfig` object to override the default configuration. (If you don't define a log target explicitly, `process.stderr` is used in Node.js and `console` is used in the browser.)

In Node.js, messages are colored and wrapped only if they're logged to a terminal. Output that's redirected to a file or piped to another program is left plain. Set `colorize` in the configuration object to turn colors on or off regardless.

#### `logJsonToFile`

Set to `true` or `false` to enable or disable file logging. When enabled, logs are written as newline-delimited JSON objects (JSONL) to disk.

Defaults to `false`.

Logs are stored in the platform-standard location. By default, the active file stays uncompressed as `.log`. The first write after the date changes rotates the previous file and gzips it to `.log.gz`. Log files are never removed by default.

Compression happens only when an open file rotates. Starting the app on a later day does not compress files left by earlier runs, and existing uncompressed logs are not automatically converted.

Complex metadata or context objects not natively representable within the JSON specification are serialized on a best-effort basis, with emphasis on being human-readable rather than being perfectly reconstructible as JavaScript.

Alternately, pass a path to a directory to log to the location of your choosing, or a partial `JsonFileTransportConfig` object to override the default configuration.

#### `logJsonToConsole`

Set to `true` or `false` to enable or disable JSON console logging. When enabled, logs are written as JSON strings to the console.

Defaults to `false`.

Alternately, set to any Console- or Stream-like log target, or a partial `JsonBasicTransportConfig` object to override the default configuration.

#### `verbose`

This is just a shortcut for setting the log level.

If `true`, all logs are shown regardless of level. If `false`, only `info` and higher logs are shown.

Defaults to `false`.

| Level   | Priority | Verbose: False | Verbose: True |
| ------- | -------- | -------------- | ------------- |
| `trace` | 10       | ❌             | ✅            |
| `debug` | 20       | ❌             | ✅            |
| `info`  | 30       | ✅             | ✅            |
| `warn`  | 40       | ✅             | ✅            |
| `error` | 50       | ✅             | ✅            |
| `fatal` | 60       | ✅             | ✅            |

#### `receiveRendererLogs`

Electron main process only: receive logs forwarded from renderer processes into this logger. Has no effect outside the Electron main process.

Defaults to `false` for loggers created with `createLogger()`, and `true` for the default `log` instance.

Enabling this on multiple loggers duplicates renderer logs across them. See the [Electron](#electron) section for details.

### Configuration

#### Configuring the default log instance

Use `setDefaultLogOptions()` to set options on the default log instance.

```ts
import { log, setDefaultLogOptions } from 'lognow'

setDefaultLogOptions({
  logJsonToConsole: true,
  logToConsole: false,
  name: 'example',
})

log.withMetadata({ energy: 2, mood: 3 }).info('vibe check')
```

Will log:

```txt
{"level":"info","messages":["vibe check"],"metadata":{"energy":2,"mood":3},"name":"example","timestamp":"2025-10-25T19:34:14.754Z"}
```

#### Configuring new instances

Use `createLogger()` to set options on a new custom logger instance. Defaults are assumed for any undefined options.

```ts
import { createLogger } from 'lognow'

const customLog = createLogger({
  name: 'custom',
})

customLog.info('hello')
```

Will log:

```txt
15:38:50.138 INFO  [custom] hello
```

Note that only the default log instance's configuration is mutable (via `setDefaultLogOptions()`). Custom logs should be recreated with `createLogger()` if you need to change configuration.

#### Environment configuration

In Node.js-like environments, Lognow respects several environment variables:

- [`NO_COLOR`](https://no-color.org/) - Disables colorization in console output
- [`FORCE_COLOR`](https://force-color.org/) - Enables colorization (takes precedence over `NO_COLOR` if both are set)
- `DEBUG` - Enables verbose logging (equivalent to `verbose: true`)

These environment variables override any code-level configuration.

Some environments show colors even though they aren't terminals, including GitHub Actions and most other CI services. Set `FORCE_COLOR=1` to get colored logs there. This doesn't affect `logJsonToConsole` unless its `pretty` or `colorize` option is on, so that its output remains valid JSON.

Example:

```bash
# Disable colors
NO_COLOR=1 node your-app.js

# Enable verbose logging
DEBUG=1 node your-app.js

# Force colors and verbose logging
FORCE_COLOR=1 DEBUG=1 node your-app.js
```

## Examples

### Log to a File

By default, log files are stored in the typical logging directory for your platform:

```ts
import { log, setDefaultLogOptions } from 'lognow'

setDefaultLogOptions({
  logJsonToFile: true,
  name: 'My Application',
})

log.info('File this away')
```

| Platform | Default Log Location                 |
| -------- | ------------------------------------ |
| macOS    | `~/Library/Logs/My Application/`     |
| Linux    | `~/.local/state/My Application/`     |
| Windows  | `%LOCALAPPDATA%\My Application\Log\` |

### Custom Log Directory

Specify a custom directory for log files:

```ts
import { log, setDefaultLogOptions } from 'lognow'

setDefaultLogOptions({
  logJsonToFile: '/logs',
  name: 'My Application',
})

log.info('This will be logged to /logs')
```

### Dual Output: Console and File

Log to both console and file simultaneously:

```ts
import { log, setDefaultLogOptions } from 'lognow'

setDefaultLogOptions({
  logJsonToFile: true, // Structured logs in file
  logToConsole: true, // Pretty logs in console
  name: 'My Application',
})

log.info('Logged to both console and file')
// Console: "12:47:56.394 INFO [My Application] Logged to both console and file"
// File: {"level":"info","messages":[...], "name":"My Application",...}
```

### Electron

_See a complete working [Electron + Lognow template project](https://github.com/kitschpatrol/create-project/tree/main/templates/electron) from [kitschpatrol/create-project](https://github.com/kitschpatrol/create-project)._

Lognow automatically manages inter-process communication in Electron applications to merge any logs from the renderer process into your main process' log stream.

Electron support is detected at runtime, so the same `lognow` import works everywhere — main process, renderer, plain browsers, plain Node.js, SSR — with no per-context entry points. Code shared between an Electron renderer and a regular web page just works.

The only Electron-specific setup is one line in your preload script, e.g. `preload.js`. This exposes the inter-process-communication (IPC) bridge that ships messages from the renderer to the main process:

```ts
// Preload file, e.g. preload.js
import 'lognow/electron-preload'
```

Everywhere else, import `lognow` like you would in any other context:

```ts
// Main process, e.g. main.js
import { log } from 'lognow'

log.info('Hello from main!')
```

```ts
// Renderer / browser code
import { log } from 'lognow'

log.info('Hello from renderer!')
```

That's it. When you run the project, logs from both processes will appear in your main process' console, prefixed with their origin:

```txt
12:47:56.394 INFO [Main] Hello from main!
12:47:56.633 INFO [Renderer] Hello from renderer!
```

> [!WARNING]
>
> Timestamps reflect the time of the log entry in the originating process, not the time of the log entry in the receiving process, so timestamps in the main process' console might appear out of order.

If the preload bridge isn't present — because the same code is running in a regular browser, or the preload import is missing — renderer-side loggers quietly skip forwarding and log to the console as usual.

In the main process, renderer logs are received by the default `log` instance. If you use `createLogger()` in the main process instead, opt one logger in with `receiveRendererLogs: true` — it's off by default for custom loggers because every opted-in logger re-emits every renderer log, so opting in more than one duplicates them. If a renderer log entry arrives and no logger is set up to receive it, Lognow warns once in the main process' console.

### Libraries

_See a complete working [TypeScript library + Lognow template project](https://github.com/kitschpatrol/create-project/tree/main/templates/library) from [kitschpatrol/create-project](https://github.com/kitschpatrol/create-project)._

If you're building a library that others will use, you can use Lognow with dependency injection to allow consumers to integrate their own logging systems.

#### Step 1: Create a logger in your library

In your library project, create a simple `log.ts` utility file which creates a logger instance used throughout the library:

`the-library/log.ts`:

```ts
import type { ILogBasic, ILogLayer } from 'lognow'
import { createLogger, injectionHelper } from 'lognow'

/**
 * The default logger instance for the module. Configure log settings here.
 * Exported for use throughout the library.
 */
export let log = createLogger({ name: 'YourLibrary' })

/**
 * Set the logger instance for the module. Export this for library consumers to
 * inject their own logger.
 *
 * @param logger - Accepts either a LogLayer instance or a Console- or
 *   Stream-like log target
 */
export function setLogger(logger?: ILogBasic | ILogLayer) {
  log = injectionHelper(logger)
}
```

Then use this logger throughout your library:

`the-library/index.ts`:

```ts
import { log } from './log.js'

/**
 * A function that uses the library's logger
 *
 * @param name
 */
export function greet(name: string) {
  log.info('Greeting user', name)
  return `Hello, ${name}!`
}

// Export the setLogger function so consumers can inject their own logger
export { setLogger } from './log.js'
```

#### Step 2: Inject a logger from the consuming application

In a different project that uses the library, you can inject a logger instance:

`the-application.ts`:

```ts
import { getChildLogger, log } from 'lognow'
import { greet, setLogger } from 'the-library'

// The library we've imported has its own lognow instance:
greet('world')

// In our application, we can use the default logger:
log.info('Hello from application!')

// We can create and attach a child logger to the default logger,
// and then inject it into the library to override its internal transports.
setLogger(getChildLogger(log, 'child'))

// Now the library logs run through the application's logger,
// with the chain of inheritance in the context object.
greet('world')
```

If the library consumer doesn't want to use `lognow` or `LogLayer`, they can still inject a `Console`- or `WritableStream`-like logger instance into the library to receive basic messages _without_ additional dependencies:

`the-application.ts`:

```ts
import { greet, setLogger } from 'the-library'

setLogger(console)

// Now the library's logs go straight to the passed `console` instance:
greet('world')
```

Or, since LogLayer provides [many additional transport adapters](https://loglayer.dev/transports/), it's easy for library consumers to integrate with their existing logging infrastructure of choice by defining a LogLayer instance to their liking:

`the-application.ts`:

```ts
import { PinoTransport } from '@loglayer/transport-pino'
import { LogLayer } from 'loglayer'
import { pino } from 'pino'
import { greet, setLogger } from 'the-library'

const pinoLogger = pino({
  level: 'trace',
})

const log = new LogLayer({
  transport: new PinoTransport({
    logger: pinoLogger,
  }),
})

setLogger(log)

// Now the library's logs are passed to the pino logger:
greet('world')
// Logs: "Greeting user world"
```

## Background

### Implementation notes

#### Why free functions

Why do we have to use free functions to manipulate the default log instance instead of calling `log.options()` or something?

Lognow exposes a standard LogLayer instance so you can trivially ditch lognow without modifying any of your logging call sites.

This brings a slight compromise in discoverability: Additional configuration management and convenience functions must be provided via procedural-style free functions instead of extensions of the `LogLayer` class itself.

#### Pretty printing objects

In the browser, you can pass objects directly to the console, but logging to a stream requires object serialization, formatting, and colorization.

Many strategies were evaluated for pretty printing: [node:util inspect](https://nodejs.org/api/util.html#utilinspectobject-options), [node-inspect-extracted](https://github.com/hildjj/node-inspect-extracted), [json-stringify-pretty-compact](https://github.com/lydell/json-stringify-pretty-compact), [pretty-format](https://github.com/jestjs/jest/tree/main/packages/pretty-format), [stringify-object](https://github.com/sindresorhus/stringify-object), [loupe](https://github.com/chaijs/loupe), [object-inspect](https://github.com/inspect-js/object-inspect), and [tslog](https://github.com/fullstack-build/tslog).

I found that it's hard to improve on node's native inspect implementation for handling unusual object types. A universal port of `inspect` is used for serialization to stream targets in the browser environment.

#### Serializing complex objects for file logs

Many packages exist for serializing complex JavaScript objects into valid JSON, but few are equipped to handle esoteric data types and fewer still emphasize human readability of the output over being evaluable as JavaScript.

Human readability seems more important than perfect round-trip evaluation for the kind of context and metadata objects we're likely to want to log. (Of course the logs remain parsable, but complex objects like functions and circular references are rendered as strings.)

I found that [safe-stable-stringify](https://github.com/BridgeAR/safe-stable-stringify) does a nice job of this in combination with the [serialize-error](https://github.com/sindresorhus/serialize-error) package for Error object serialization.

#### Serializing complex objects for Electron IPC

Log objects must be serialized for transport between processes in Electron. Here, we _do_ care about parsability, since the log object must be deserialized before it's passed into the main process' log instance. [SuperJson](https://github.com/flightcontrolhq/superjson), [devalue](https://github.com/sveltejs/devalue), and [next-json](https://github.com/iccicci/next-json) were evaluated.

Only next-json successfully round-tripped the [nightmare object](https://github.com/kitschpatrol/lognow/blob/main/test/assets/nightmare-object.ts) used in testing.

#### Forked dependencies

Lognow uses two forks to support direct ESM imports in browsers:

- [@kitschpatrol/node-inspect-extracted](https://github.com/kitschpatrol/node-inspect-extracted) adds an ESM build without CommonJS wrappers, allowing the `inspect` implementation used for pretty printing to load directly in browsers.
- [@kitschpatrol/safe-stable-stringify](https://github.com/kitschpatrol/safe-stable-stringify) fixes upstream browser import issues by publishing the JSON serializer as ESM only.

## Maintainers

[kitschpatrol](https://github.com/kitschpatrol)

## Acknowledgments

Thanks to [Theo Gravity](https://theogravity.notion.site/About-Theo-Gravity-698b208a1e314f31ab7fc67fd166fd54) for developing [LogLayer](https://loglayer.dev), and for responding to my questions so quickly and helpfully.

<!-- contributing -->

## Contributing

[Issues](https://github.com/kitschpatrol/lognow/issues) are welcome and appreciated.

Please open an issue to discuss changes before submitting a pull request. Unsolicited PRs are unlikely to be merged.

This repository uses [ksc](https://github.com/kitschpatrol/shared-config) to handle linting and formatting with the usual tools, plus [mdat](https://github.com/kitschpatrol/mdat) for readme placeholder expansion, and [chagent](https://github.com/kitschpatrol/chagent) to maintain the [changelog](changelog.md).

<!-- /contributing -->

<!-- license -->

## License

[MIT](license.txt) © [Eric Mika](https://ericmika.com)

<!-- /license -->
