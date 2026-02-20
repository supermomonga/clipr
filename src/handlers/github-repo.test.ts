import { describe, it, expect } from 'bun:test'
import githubRepoHandler from './github-repo.js'

describe('githubRepoHandler.match()', () => {
  it.each([
    'https://github.com/user/repo',
    'https://github.com/user/repo/',
    'https://github.com/supermomonga/clipr',
  ])('マッチする: %s', (url) => {
    expect(githubRepoHandler.match(url)).toBe(true)
  })

  it.each([
    'https://github.com/user',
    'https://github.com/user/repo/blob/main/README.md',
    'https://github.com/user/repo/issues',
    'https://gitlab.com/user/repo',
    'https://example.com/',
  ])('マッチしない: %s', (url) => {
    expect(githubRepoHandler.match(url)).toBe(false)
  })
})
