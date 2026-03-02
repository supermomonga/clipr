// Core function
export { clipContent } from './commands/clip.js'
export type { ClipResult, ClipContentOptions } from './commands/clip.js'

// Handler system
export { selectHandler, getAllHandlers, testHandlerSelection } from './handlers/index.js'
export type { HandlerTestResult } from './handlers/index.js'

// Template system
export { renderTemplate } from './templates/index.js'

// Logger
export { createLogger } from './logger.js'

// Config
export { createHandlerConfig } from './config/index.js'

// Types
export type {
  Status,
  LogLevel,
  Logger,
  ConfigItem,
  HandlerConfig,
  ClipContext,
  ClipData,
  Handler,
} from './types.js'

// Builtin handlers
export { default as genericHandler } from './handlers/generic.js'
export { default as xPostHandler } from './handlers/x-post.js'
export { default as xPostExperimentalHandler } from './handlers/x-post-experimental.js'
export { default as githubRepoHandler } from './handlers/github-repo.js'
export { default as noteHandler } from './handlers/note.js'
