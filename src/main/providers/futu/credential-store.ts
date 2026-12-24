import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { link, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface SavedGrant {
  clientId: string;
  refreshToken: string;
}

export function parseSavedGrant(value: unknown): SavedGrant {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('clientId' in value) ||
    typeof value.clientId !== 'string' ||
    !value.clientId ||
    !('refreshToken' in value) ||
    typeof value.refreshToken !== 'string' ||
    !value.refreshToken
  ) {
    throw new Error('凭据内容无效。');
  }
  return { clientId: value.clientId, refreshToken: value.refreshToken };
}

// Send credentials via stdin. Only the fixed DPAPI command appears in process arguments.
function dpapi(input: Buffer, action: 'Protect' | 'Unprotect'): Promise<Buffer> {
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())
$result = [System.Security.Cryptography.ProtectedData]::${action}(
  $bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[Console]::Out.Write([Convert]::ToBase64String($result))
`;
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const systemRoot = process.env.SystemRoot ?? 'C:\\Windows';
  const powershell = join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve, reject) => {
    const child = execFile(
      powershell,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      {
        windowsHide: true,
        timeout: 10_000,
        maxBuffer: 64 * 1024,
      },
      (error, stdout) => {
        if (error || !stdout.trim()) {
          reject(
            new Error(
              action === 'Protect'
                ? '无法使用 Windows 加密富途授权。'
                : '当前 Windows 用户无法解密富途授权。',
            ),
          );
          return;
        }
        resolve(Buffer.from(stdout.trim(), 'base64'));
      },
    );
    child.stdin?.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') reject(new Error('无法读写 Windows 凭据服务。'));
    });
    child.stdin?.end(input.toString('base64'));
  });
}

export class WindowsGrantStore {
  constructor(private readonly file: string) {}

  async load(): Promise<SavedGrant | undefined> {
    let encrypted: Buffer;
    try {
      encrypted = await readFile(this.file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw new Error('读取本地富途授权失败。');
    }
    const cleartext = await dpapi(encrypted, 'Unprotect');
    try {
      return parseSavedGrant(JSON.parse(cleartext.toString('utf8')));
    } catch {
      throw new Error('本地富途授权内容无效，请重新授权。');
    } finally {
      cleartext.fill(0);
    }
  }

  async save(grant: SavedGrant, onlyIfMissing = false): Promise<SavedGrant> {
    const cleartext = Buffer.from(JSON.stringify(parseSavedGrant(grant)), 'utf8');
    let encrypted: Buffer;
    try {
      encrypted = await dpapi(cleartext, 'Protect');
    } finally {
      cleartext.fill(0);
    }
    const temporary = this.file + '.' + randomUUID() + '.tmp';
    try {
      await mkdir(dirname(this.file), { recursive: true });
      await writeFile(temporary, encrypted, { flag: 'wx' });
      if (!onlyIfMissing) {
        await rename(temporary, this.file);
        return grant;
      }
      // A first-run migration must preserve any authorization saved by another app process.
      try {
        await link(temporary, this.file);
        return grant;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        return (await this.load()) ?? grant;
      }
    } catch {
      throw new Error('无法将富途授权保存到本地。');
    } finally {
      try {
        await unlink(temporary);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          console.warn('未能清理本地授权临时文件。');
        }
      }
    }
  }
}
