export type CheckId = 'hash' | 'ots-hash' | 'meta' | 'bitcoin' | 'pdf-seal'
export type Check = { id: CheckId; status: 'ok' | 'warn' | 'fail'; label: string; detail?: string }
