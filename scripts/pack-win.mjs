import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import electron from 'electron';
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';

if (process.platform !== 'win32') throw new Error('请在 Windows 上打包。');
const { productName, version } = JSON.parse(await readFile('package.json', 'utf8'));
const filename = productName + '.exe';
const release = resolve('release');
const zip = process.argv.includes('--zip');
const basename = [productName, version, 'win', process.arch].join('-');
const archive = basename + (zip ? '.zip' : '-Setup.exe');

function buildInstaller(source, staging) {
  const architectures = { x64: 'x64compatible', arm64: 'arm64', ia32: 'x86compatible' };
  const arch = architectures[process.arch];
  if (!arch) throw new Error('不支持的 Windows 架构。');
  execFileSync(
    resolve('node_modules/innosetup-compiler/bin/ISCC.exe'),
    [
      '/Qp',
      '/O' + staging,
      '/F' + basename + '-Setup',
      '/DAppVersion=' + version,
      '/DAppSource=' + source,
      '/DAppArch=' + arch,
      resolve('scripts/setup.iss'),
    ],
    { windowsHide: true, stdio: 'inherit' },
  );
}

function buildZip(target, staging) {
  // 显式写入 ZIP UTF-8 标记，避免不同系统代码页下中文文件名乱码。
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      [
        "$ErrorActionPreference = 'Stop'",
        'Add-Type -AssemblyName System.IO.Compression.FileSystem',
        '[IO.Compression.ZipFile]::CreateFromDirectory($env:PACK_SOURCE, $env:PACK_ZIP, [IO.Compression.CompressionLevel]::Fastest, $true, [Text.Encoding]::UTF8)',
      ].join('; '),
    ],
    {
      windowsHide: true,
      env: { ...process.env, PACK_SOURCE: target, PACK_ZIP: join(staging, archive) },
    },
  );
}

async function makeExecutable(target) {
  // 改写副本的资源后原有签名不再有效，发布包不沿用 Electron 的签名。
  const exe = NtExecutable.from(await readFile(electron), { ignoreCert: true });
  const resources = NtExecutableResource.from(exe);
  const icons = Data.IconFile.from(await readFile('dist/icon.ico')).icons.map(item => item.data);
  const [group] = Resource.IconGroupEntry.fromEntries(resources.entries);
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons);
  const [info] = Resource.VersionInfo.fromEntries(resources.entries);
  for (const language of info.getAllLanguagesForStringValues()) {
    info.setStringValues(language, {
      ProductName: productName,
      FileDescription: productName,
      CompanyName: '',
      InternalName: filename,
      OriginalFilename: filename,
    });
    info.setFileVersion(version, language.lang);
    info.setProductVersion(version, language.lang);
  }
  info.outputToResourceEntries(resources.entries);
  resources.outputResource(exe);
  await writeFile(target, new Uint8Array(exe.generate()));
}

await mkdir(release, { recursive: true });
const staging = await mkdtemp(join(release, '.pack-'));
try {
  const target = join(staging, productName);
  const runtime = dirname(electron);
  await cp(runtime, target, {
    recursive: true,
    filter: path => path !== electron && path !== join(runtime, 'resources'),
  });
  await makeExecutable(join(target, filename));
  // JS 依赖已由 esbuild 打包，只复制运行文件。
  const app = join(target, 'resources', 'app');
  await mkdir(app, { recursive: true });
  if (!zip && process.arch === 'x64') await writeFile(join(app, 'installed-x64'), '1');
  await writeFile(
    join(app, 'package.json'),
    JSON.stringify({ name: 'suijian', productName, version, main: 'main.js' }),
  );
  for (const file of [
    'main.js',
    'preload.js',
    'index.html',
    'renderer.js',
    'renderer.css',
    'icon.png',
    'icon.ico',
  ]) {
    await cp(join('dist', file), join(app, file));
  }
  await cp('dist/fonts', join(app, 'fonts'), { recursive: true });
  if (zip) buildZip(target, staging);
  else buildInstaller(target, staging);
  await rename(join(staging, archive), join(release, archive));
  console.log('已生成 ' + join(release, archive));
} finally {
  await rm(staging, { recursive: true, force: true, maxRetries: 3 });
}
