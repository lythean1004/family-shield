// Run on VM as fsops with PHONE_HMAC_SECRET and DATABASE_* loaded by the operator.
// Writes one-time participation codes (one per line) to a new owner-only file; never logs them.
// Default: 1 code, 10 minutes. Reviewer codes: --count 3 --until 2026-12-14T23:59:00+09:00
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createDatabase } from '../src/database.js'
import { loadConfig } from '../src/config.js'
import { hashCode, newCode } from '../src/auth.js'
import { parseIssueOptions } from '../src/issue-options.js'

let options
try { options = parseIssueOptions(process.argv.slice(2)) } catch (error) {
  console.error(`Option error: ${error.message}`)
  console.error('Usage: node skill/scripts/issue-demo-code.mjs /absolute/private/output-file [--count 1-5] [--until ISO-time-with-zone]')
  process.exit(1)
}
const cfg = loadConfig()
if (!cfg.ok || !cfg.config.database || !cfg.config.hmacKey) {
  console.error('Server environment required (database and HMAC key).')
  process.exit(1)
}
const db = createDatabase(cfg.config.database)
try {
  const codes = Array.from({ length: options.count }, () => newCode())
  await db.service(async tx => {
    for (const code of codes) {
      await tx.query('insert into private.demo_codes(code_hash, expires_at) values ($1, $2)',
        [hashCode(code, cfg.config.hmacKey), options.expiresAt])
    }
    writeFileSync(resolve(options.output), `${codes.join('\n')}\n`, { mode:0o600, flag:'wx' })
  })
  console.log(`Created ${options.count} one-time code(s). Each works once. Expires ${options.expiresAt.toISOString()}. Do not commit or share publicly.`)
} catch {
  console.error('Code issuance failed. Check the output path and server configuration.')
  process.exitCode = 1
} finally { await db.close() }
