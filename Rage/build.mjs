import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function parseExportList(str) {
  return str
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((item) => {
      const m = item.match(/^(\S+)\s+as\s+(\S+)$/);
      return m ? { local: m[1], exported: m[2] } : { local: item, exported: item };
    });
}

// 1. Wrap vendored three.core.min.js
const core = fs.readFileSync(path.join(rootDir, 'ApexAirborne/vendor/three.core.min.js'), 'utf8');
const coreExpMatch = core.match(/export\{([^}]+)\};?\s*$/);
if (!coreExpMatch) throw new Error('three.core export not found');
const coreExports = parseExportList(coreExpMatch[1]);
const coreBody = core.slice(0, coreExpMatch.index);
const coreReturn = `return {${coreExports.map((e) => `${e.exported}:${e.local}`).join(',')}};`;
const coreIife = `const __THREE_CORE__ = (function(){\n${coreBody}\n${coreReturn}\n})();\n`;

// 2. Wrap vendored three.module.min.js
let mod = fs.readFileSync(path.join(rootDir, 'ApexAirborne/vendor/three.module.min.js'), 'utf8');
const modImpMatch = mod.match(/import\{([^}]+)\}from"\.\/three\.core\.min\.js";/);
if (!modImpMatch) throw new Error('three.module import not found');
const modImports = parseExportList(modImpMatch[1]);
mod = mod.slice(modImpMatch.index + modImpMatch[0].length);
// Strip re-export from three.core (already merged via Object.assign below)
mod = mod.replace(/export\{[^}]+\}from"\.\/three\.core\.min\.js";/g, '');
const modExpMatch = mod.match(/export\{([^}]+)\};?\s*$/);
if (!modExpMatch) throw new Error('three.module export not found');
const modExports = parseExportList(modExpMatch[1]);
const modImportDecl = `const {${modImports.map((e) => `${e.local}:${e.exported}`).join(',')}} = __THREE_CORE__;\n`;
const modBody = mod.slice(0, modExpMatch.index);
const modReturn = `return Object.assign({}, __THREE_CORE__, {${modExports.map((e) => `${e.exported}:${e.local}`).join(',')}});`;
const threeIife = `const THREE = (function(){\n${modImportDecl}${modBody}\n${modReturn}\n})();\n`;

// 3. Inline Rage ES modules in dependency order
function stripEsm(code) {
  return code
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^export\s+(const|let|var|function|class)\s+/gm, '$1 ');
}

const files = ['src/engine.js', 'src/audio.js', 'src/cards.js', 'src/scene3d.js', 'src/main.js'];
const appCode = files
  .map((f) => `// === ${f} ===\n${stripEsm(fs.readFileSync(path.join(__dirname, f), 'utf8'))}`)
  .join('\n\n');

const bundle = `(function(){\n"use strict";\n${coreIife}${threeIife}${appCode}\n})();\n`;
const outPath = path.join(__dirname, 'game.bundle.js');
fs.writeFileSync(outPath, bundle, 'utf8');
console.log(`Built ${outPath} (${bundle.length} bytes)`);
