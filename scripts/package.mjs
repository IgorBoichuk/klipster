/**
 * Збірка магазину для розгортання: npm run package
 *
 * Результат — release/lite-store-<версія>.zip з готовим сервером (Next.js standalone):
 * на хостингу не потрібні ні npm install, ні збірка — лише Node.js і база MySQL.
 * Усередині: server.js, .next, public, node_modules (лише потрібне), драйвери бази
 * й sharp для Windows та Linux, порожня папка storage, start.sh / start.bat, readme.txt.
 *
 *   --skip-build   не збирати заново (взяти наявну .next/standalone)
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const releaseDir = path.join(root, 'release');
const name = 'lite-store';
const out = path.join(releaseDir, name);
const zipFile = path.join(releaseDir, `${name}-${pkg.version}.zip`);

const run = (command, cwd = root) => execSync(command, { cwd, stdio: 'inherit' });
const copy = (from, to) => fs.cpSync(from, to, { recursive: true, dereference: true });
const step = text => console.log(`\n▸ ${text}`);
// На Windows — системний tar (bsdtar, вміє zip); tar з Git Bash не розуміє шляхи на кшталт E:\\
const TAR = process.platform === 'win32' ? `"${path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')}"` : 'tar';

// sharp під Linux (x64, звичайний і Alpine) — на Windows його збирати нема звідки, тож беремо з npm
const SHARP_VERSION = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/sharp/package.json'), 'utf8')).version;
const sharpDeps = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/sharp/package.json'), 'utf8')).optionalDependencies;
const LINUX_SHARP = ['@img/sharp-linux-x64', '@img/sharp-libvips-linux-x64', '@img/sharp-linuxmusl-x64', '@img/sharp-libvips-linuxmusl-x64'];

if (!process.argv.includes('--skip-build')) {
	step('Збірка Next.js');
	run('npx prisma generate');
	run('npx next build');
}
if (!fs.existsSync(path.join(root, '.next/standalone/server.js'))) {
	throw new Error('Немає .next/standalone/server.js — перевірте output: "standalone" у next.config.ts');
}

step(`Пакування в ${path.relative(root, out)}`);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
copy(path.join(root, '.next/standalone'), out);
copy(path.join(root, '.next/static'), path.join(out, '.next/static'));
copy(path.join(root, 'public'), path.join(out, 'public'));

// Жодних локальних налаштувань і даних розробника: доступи до бази, завантажені файли
for (const entry of fs.readdirSync(out)) {
	if (entry.startsWith('.env')) fs.rmSync(path.join(out, entry), { force: true });
}
fs.rmSync(path.join(out, 'storage'), { recursive: true, force: true });
for (const folder of ['images', 'import', 'feeds']) {
	fs.mkdirSync(path.join(out, 'storage', folder), { recursive: true });
	fs.writeFileSync(path.join(out, 'storage', folder, '.keep'), '');
}

step('Повні копії пакетів');
// Next.js кладе в збірку лише файли, потрібні на машині збирання. Інша версія Node.js може взяти
// інший файл пакета (умови exports, напр. module-sync) — тож копіюємо пакети цілком.
// Крім самого Next.js: він великий, а його потрібні файли вже відібрано.
const SKIP = new Set(['next', '@next', '.prisma', 'typescript']);
const packagesIn = dir =>
	fs
		.readdirSync(dir)
		.flatMap(entry =>
			entry.startsWith('@') ? fs.readdirSync(path.join(dir, entry)).map(sub => `${entry}/${sub}`) : entry.startsWith('.') ? [] : [entry]
		);
let completed = 0;
for (const name of packagesIn(path.join(out, 'node_modules'))) {
	const source = path.join(root, 'node_modules', name);
	if (SKIP.has(name) || SKIP.has(name.split('/')[0]) || !fs.existsSync(source)) continue;
	copy(source, path.join(out, 'node_modules', name));
	completed += 1;
}
console.log(`  пакетів: ${completed}`);

step('Драйвери бази для всіх платформ');
const engines = path.join(root, 'node_modules/.prisma/client');
const enginesOut = path.join(out, 'node_modules/.prisma/client');
fs.mkdirSync(enginesOut, { recursive: true });
for (const file of fs.readdirSync(engines)) {
	if (file.endsWith('.node')) fs.copyFileSync(path.join(engines, file), path.join(enginesOut, file));
}

step('sharp для Linux');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lite-store-sharp-'));
try {
	for (const dep of LINUX_SHARP) {
		const version = sharpDeps[dep] ?? SHARP_VERSION;
		const tgz = execSync(`npm pack ${dep}@${version} --silent`, { cwd: tmp }).toString().trim().split('\n').pop();
		const target = path.join(out, 'node_modules', dep);
		fs.mkdirSync(target, { recursive: true });
		// Розпаковуємо в самій папці — без абсолютних шляхів у команді
		fs.copyFileSync(path.join(tmp, tgz), path.join(target, tgz));
		run(`${TAR} -xzf "${tgz}" --strip-components=1`, target);
		fs.rmSync(path.join(target, tgz));
	}
} finally {
	fs.rmSync(tmp, { recursive: true, force: true });
}

step('Скрипти запуску й інструкція');
// package.json збірки без скриптів розробки: npm start і панелі хостингу запускають server.js (він бере порт
// із PORT), а не next start. У dependencies — точні версії всіх пакетів збірки: інакше «npm install» на хостингу
// вважав би їх зайвими й видалив
const bundled = {};
const platformOnly = {}; // пакети під одну ОС/процесор (sharp, движки): optional — npm пропустить чужі
const modulesDir = path.join(out, 'node_modules');
for (const entry of fs.readdirSync(modulesDir)) {
	if (entry.startsWith('.')) continue;
	const names = entry.startsWith('@') ? fs.readdirSync(path.join(modulesDir, entry)).map(sub => `${entry}/${sub}`) : [entry];
	for (const name of names) {
		const file = path.join(modulesDir, name, 'package.json');
		if (!fs.existsSync(file)) continue;
		const meta = JSON.parse(fs.readFileSync(file, 'utf8'));
		(meta.os || meta.cpu || meta.libc ? platformOnly : bundled)[name] = meta.version;
	}
}
fs.writeFileSync(
	path.join(out, 'package.json'),
	`${JSON.stringify(
		{
			name: pkg.name,
			version: pkg.version,
			private: true,
			main: 'server.js',
			scripts: { start: 'node server.js' },
			engines: { node: '>=20' },
			dependencies: bundled,
			optionalDependencies: platformOnly,
		},
		null,
		2
	)}
`
);
fs.writeFileSync(
	path.join(out, 'start.sh'),
	`#!/bin/sh
# Запуск магазину на Linux / macOS. Порт: PORT=8080 ./start.sh
cd "$(dirname "$0")"
export NODE_ENV=production
export PORT="\${PORT:-3000}"
# HOSTNAME у Linux — назва машини; сервер має слухати всі адреси
export HOSTNAME=0.0.0.0
echo "Магазин: http://localhost:$PORT"
exec node server.js
`,
	{ mode: 0o755 }
);
fs.writeFileSync(
	path.join(out, 'start.bat'),
	[
		'@echo off',
		'chcp 65001 > nul',
		'rem Запуск магазину на Windows. Інший порт: set PORT=8080 перед запуском',
		'cd /d "%~dp0"',
		'set NODE_ENV=production',
		'if "%PORT%"=="" set PORT=3000',
		'set HOSTNAME=0.0.0.0',
		'echo Магазин: http://localhost:%PORT%',
		'echo Щоб зупинити — закрийте це вікно або натисніть Ctrl+C',
		'node server.js',
		'pause',
		'',
	].join('\r\n')
);
// Інструкція — звичайний текст для Блокнота: UTF-8 з BOM і переносами рядків Windows
const readme = fs
	.readFileSync(path.join(root, 'docs/readme.txt'), 'utf8')
	.replace(/^\uFEFF/, '')
	.replace(/\r?\n/g, '\r\n');
fs.writeFileSync(path.join(out, 'readme.txt'), `\uFEFF${readme}`);
fs.copyFileSync(path.join(root, 'docs/env.example'), path.join(out, '.env.example'));

step(`Архів ${path.relative(root, zipFile)}`);
fs.rmSync(zipFile, { force: true });
if (process.platform === 'win32') run(`${TAR} -a -c -f "${path.basename(zipFile)}" ${name}`, releaseDir);
else run(`zip -qr "${zipFile}" ${name}`, releaseDir);

const size = (fs.statSync(zipFile).size / 1024 / 1024).toFixed(1);
console.log(`\n✔ Готово: ${path.relative(root, zipFile)} (${size} МБ). Інструкція — readme.txt в архіві`);
