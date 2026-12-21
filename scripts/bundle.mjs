import { build } from 'esbuild'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { generateKeyPairSync, createPublicKey } from 'node:crypto'

const official = (await readFile('resources/verification.txt', 'utf8')).trim()
const contact = (await readFile('resources/contact/wechat.txt', 'utf8')).trim()
if (!/^[a-zA-Z][a-zA-Z0-9_-]{5,19}$/.test(contact)) throw Error('Invalid activation contact')
if (
  createPublicKey({ key: Buffer.from(official, 'base64'), type: 'spki', format: 'der' }).asymmetricKeyType !==
  'ed25519'
)
  throw Error('Missing verification key')
let verifier = official
// Integration tests use a new trust root on each runner. It never authorizes
// a shipping build and there is no app flag to select or change this key.
if (process.argv.includes('--integration')) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  verifier = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
  if (verifier === official) throw Error('Tests require an independent key')
  await mkdir('build/test-authority', { recursive: true, mode: 0o700 })
  await writeFile('build/test-authority/temporary.der', privateKey.export({ format: 'der', type: 'pkcs8' }), {
    mode: 0o600,
  })
  console.log('Building a test-only identity. Do not distribute.')
}
for (const name of ['main', 'preload']) {
  await build({
    entryPoints: [`src/${name}/index.ts`],
    bundle: true,
    platform: 'node',
    target: 'node24',
    external: ['electron'],
    format: 'cjs',
    define: {
      OMNIFRAME_VERIFICATION_KEY: JSON.stringify(verifier),
      OMNIFRAME_CONTACT_ID: JSON.stringify(contact),
    },
    outfile: `dist/${name}/index.cjs`,
  })
}
