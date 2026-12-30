import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { readFile, writeFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

export async function signUpdate(directory, version, encodedKey, expectedPublicKey) {
  if (!encodedKey) throw new Error('缺少发布环境签名密钥。');
  const key = createPrivateKey({ key: Buffer.from(encodedKey, 'base64'), format: 'der', type: 'pkcs8' });
  const actual = createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64');
  if (key.asymmetricKeyType !== 'ed25519' || expectedPublicKey !== actual)
    throw new Error('签名密钥与客户端公钥不一致。');
  const path = join(directory, 'Suijian-' + version + '-win-x64-Setup.exe');
  const size = (await stat(path)).size;
  const sha256 = createHash('sha256')
    .update(await readFile(path))
    .digest('hex');
  const notes = (await readFile(join(directory, 'release-notes.md'), 'utf8')).trim();
  if (!notes || notes.length > 16000) throw new Error('更新说明长度无效。');
  const data = { version, size, sha256, notes };
  const signature = sign(null, Buffer.from(JSON.stringify(data)), key).toString('base64');
  await writeFile(join(directory, 'update.json'), JSON.stringify({ ...data, signature }));
}
