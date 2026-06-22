#!/usr/bin/env node
/**
 * Migrate an existing D1 database from plaintext tokens to SHA-256 token hashes.
 *
 * Usage:
 *   node scripts/migrate-token-hash.mjs --local
 *   node scripts/migrate-token-hash.mjs --remote
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
const remote = args.includes('--remote');
const local = args.includes('--local') || !remote;
const target = remote ? '--remote' : '--local';
const configArgIndex = args.findIndex((a) => a.startsWith('--config='));
const config = configArgIndex >= 0 ? args[configArgIndex].slice('--config='.length) : 'wrangler.example.toml';

function wrangler(...commandArgs) {
  const out = execFileSync(
    'npx',
    ['wrangler', '--config', config, 'd1', 'execute', 'DB', target, '--json', ...commandArgs],
    {
      encoding: 'utf8',
      cwd: resolve(__dirname, '..'),
      stdio: ['pipe', 'pipe', 'inherit'],
    }
  );
  return JSON.parse(out);
}

function sha256Hex(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function tableColumns() {
  const [result] = wrangler('--command=PRAGMA table_info(tokens)');
  if (!result || !result.results) {
    throw new Error('Could not read tokens table schema');
  }
  return result.results.map((row) => row.name);
}

function hashExistingTokens() {
  // Ensure token_hash column exists (idempotent on newer schemas, but newer schemas have no token column).
  try {
    wrangler('--command=ALTER TABLE tokens ADD COLUMN token_hash TEXT');
  } catch {
    // Column may already exist.
  }

  const [selectResult] = wrangler('--command=SELECT id, token FROM tokens WHERE token_hash IS NULL AND token IS NOT NULL');
  const rows = selectResult?.results ?? [];
  if (rows.length === 0) {
    console.log('  - no plaintext tokens to hash');
    return;
  }

  console.log(`  - hashing ${rows.length} plaintext token(s)`);
  for (const { id, token } of rows) {
    const hash = sha256Hex(token);
    wrangler(`--command=UPDATE tokens SET token_hash = '${hash}' WHERE id = '${id}'`);
  }
}

function recreateTable() {
  const sqlPath = resolve(__dirname, '..', 'src', 'db', 'migrations', '001_hash_tokens.sql');
  const sql = readFileSync(sqlPath, 'utf8');
  const [result] = wrangler(`--command=${sql}`);
  if (result && result.success === false) {
    throw new Error('Migration SQL failed');
  }
}

function main() {
  console.log(`Migrating D1 database (${local ? 'local' : 'remote'})...`);

  let columns;
  try {
    columns = tableColumns();
  } catch (err) {
    console.error('Failed to read tokens schema:', err instanceof Error ? err.message : err);
    process.exit(1);
  }

  if (!columns.includes('token')) {
    console.log('tokens table is already using the hashed schema, nothing to do.');
    process.exit(0);
  }

  console.log('Legacy plaintext token column detected.');
  hashExistingTokens();
  console.log('  - recreating tokens table without plaintext token column');
  recreateTable();
  console.log('Migration complete.');
}

main();
