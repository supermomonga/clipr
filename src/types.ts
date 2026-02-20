export interface Status {
  available: boolean
  reason?: string
}

export interface ClipContext {
  env: Record<string, string | undefined>
  attachmentsDir?: string
}

export interface ClipData {
  title: string
  content: string
  metadata?: Record<string, unknown>
}

export interface Handler {
  name: string
  priority?: number
  status?: Status
  match(url: string): boolean
  fetch(url: string, ctx: ClipContext): Promise<ClipData>
}
