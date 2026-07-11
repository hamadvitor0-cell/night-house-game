import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const required = [
  'index.html',
  'src/main.js',
  'src/core/Game.js',
  'src/world/House.js',
  'src/player/Player.js',
  'src/enemy/KillerAI.js',
  'src/gameplay/ObjectiveManager.js',
  'src/effects/VHSShader.js',
  'src/ui/HUD.js',
];

const missing = required.filter((file) => !existsSync(join(root, file)));
if (missing.length) {
  console.error(`Arquivos obrigatórios ausentes:\n- ${missing.join('\n- ')}`);
  process.exit(1);
}

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') return [];
    return entry.isDirectory() ? walk(path) : [path];
  });
}

const files = walk(root);
const sourceFiles = files.filter((file) => extname(file) === '.js' || extname(file) === '.mjs');
for (const file of sourceFiles) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
}

const unsafePattern = /(?:file:\/\/|localhost:\d+|C:\\Users\\)/i;
const unsafeFiles = files
  .filter((file) => ['.js', '.html', '.css', '.json'].includes(extname(file)))
  .filter((file) => unsafePattern.test(readFileSync(file, 'utf8')))
  .map((file) => relative(root, file));

if (unsafeFiles.length) {
  console.error(`Caminhos locais incompatíveis com produção:\n- ${unsafeFiles.join('\n- ')}`);
  process.exit(1);
}

console.log(`Night House: ${sourceFiles.length} módulos válidos; estrutura e caminhos aprovados.`);
await import('./check-gameplay.mjs');
