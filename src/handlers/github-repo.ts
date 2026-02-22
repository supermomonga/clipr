import type { Handler, ClipContext, ClipData } from '../types.js'

const githubRepoHandler: Handler = {
  name: 'github-repo',
  envPrefix: 'GITHUB',
  configSchema: [
    { key: 'token', description: 'GitHub Personal Access Token', secret: true },
  ],

  status(ctx: ClipContext) {
    const token = ctx.config.get('token')
    return {
      available: true,
      reason: !token ? 'token が未設定のため Rate Limit が低くなります' : undefined,
    }
  },

  match(url: string): boolean {
    const m = url.match(/^https:\/\/github\.com\/([^/]+)\/([^/?#]+)\/?$/)
    return !!m
  },

  async fetch(url: string, ctx: ClipContext): Promise<ClipData> {
    const m = url.match(/^https:\/\/github\.com\/([^/]+)\/([^/?#]+)\/?$/)
    if (!m) throw new Error(`Invalid GitHub repo URL: ${url}`)
    const [, owner, repo] = m

    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
    }
    const token = ctx.config.get('token')
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }

    ctx.logger.info('GitHub API からリポジトリ情報を取得中...')
    const [repoRes, readmeRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers }),
      fetch(`https://api.github.com/repos/${owner}/${repo}/readme`, {
        headers: { ...headers, Accept: 'application/vnd.github.raw+json' },
      }),
    ])

    if (!repoRes.ok) {
      throw new Error(`GitHub API error: ${repoRes.status} ${repoRes.statusText}`)
    }

    const repoData = await repoRes.json() as {
      full_name: string
      description: string | null
      stargazers_count: number
      forks_count: number
      open_issues_count: number
      language: string | null
      topics: string[]
      license: { name: string } | null
      default_branch: string
      created_at: string
      updated_at: string
      homepage: string | null
      owner: { login: string }
      name: string
    }

    if (readmeRes.ok) ctx.logger.debug('README を取得しました')
    const readmeContent = readmeRes.ok ? await readmeRes.text() : ''

    return {
      title: repoData.full_name,
      content: readmeContent,
      filename: `github-${repoData.owner.login}-${repoData.name}`,
      metadata: {
        owner: repoData.owner.login,
        repo: repoData.name,
        fullName: repoData.full_name,
        description: repoData.description ?? '',
        stars: repoData.stargazers_count,
        forks: repoData.forks_count,
        openIssues: repoData.open_issues_count,
        language: repoData.language ?? '',
        topics: repoData.topics ?? [],
        license: repoData.license?.name ?? '',
        defaultBranch: repoData.default_branch,
        createdAt: repoData.created_at,
        updatedAt: repoData.updated_at,
        homepage: repoData.homepage ?? '',
      },
    }
  },
}

export default githubRepoHandler
