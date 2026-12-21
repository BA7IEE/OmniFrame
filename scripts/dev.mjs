import { spawn } from 'node:child_process'
import { build } from 'vite'
import electron from 'electron'
import './bundle.mjs'
await build()
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(electron, ['.'], { env, stdio: 'inherit' })
child.on('exit', (c) => process.exit(c ?? 1))
