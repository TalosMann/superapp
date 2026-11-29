import { test, expect, vi } from 'vitest'

// syncEngine pulls in SQLite/Drive; replace them with controllable fakes.
let releaseFind
let findCalls = 0
vi.mock('./storage.js', () => ({
  Storage: { get: async () => '0', set: async () => {} },
  KEYS: {},
  _setSyncHook: () => {},
}))
vi.mock('./backup.js', () => ({ buildBackup: async () => ({}), restoreBackup: async () => {} }))
vi.mock('./driveSync.js', () => ({
  isConnected: async () => true,
  // Drive lookup hangs until the test releases it -> sync stays in flight.
  driveFindSyncFile: () => { findCalls++; return new Promise(r => { releaseFind = () => r(null) }) },
  driveUploadSyncFile: async () => 'file1',
}))

const { runResumeSync, runExclusive } = await import('./syncEngine.js')

test('runExclusive waits for an in-flight Drive sync before running', async () => {
  const order = []
  const sync = runResumeSync().then(() => order.push('sync-done'))
  await new Promise(r => setTimeout(r, 0))
  const job = runExclusive(async () => { order.push('job'); return 42 })
  await new Promise(r => setTimeout(r, 10))
  expect(order).toEqual([]) // job must not start while the sync is running
  releaseFind()
  expect(await job).toBe(42)
  await sync
  expect(order).toEqual(['sync-done', 'job'])
})

test('a sync triggered during an exclusive job is deferred until the job ends', async () => {
  let finishJob
  const job = runExclusive(() => new Promise(r => { finishJob = r }))
  await new Promise(r => setTimeout(r, 0))
  const callsBefore = findCalls
  runResumeSync()
  await new Promise(r => setTimeout(r, 10))
  expect(findCalls).toBe(callsBefore) // Drive not touched while the job holds the lock
  finishJob()
  await job
  await new Promise(r => setTimeout(r, 10))
  expect(findCalls).toBe(callsBefore + 1) // deferred sync ran afterwards
  releaseFind()
})
