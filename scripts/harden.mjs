import { flipFuses, FuseVersion, FuseV1Options as F, getCurrentFuseWire, FuseState } from '@electron/fuses'

export async function harden(path, integration = false) {
  const settings = {
    [F.RunAsNode]: false,
    [F.EnableNodeOptionsEnvironmentVariable]: false,
    [F.EnableNodeCliInspectArguments]: integration,
    [F.EnableEmbeddedAsarIntegrityValidation]: true,
    [F.OnlyLoadAppFromAsar]: true,
    [F.GrantFileProtocolExtraPrivileges]: false,
  }
  if (!(await flipFuses(path, { version: FuseVersion.V1, ...settings })))
    throw Error('Missing Electron switches')
  const wire = await getCurrentFuseWire(path)
  for (const [key, enabled] of Object.entries(settings))
    if (wire[key] !== (enabled ? FuseState.ENABLE : FuseState.DISABLE))
      throw Error('Unexpected Electron setting ' + F[key])
}
