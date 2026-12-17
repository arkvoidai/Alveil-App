import esbuild from 'esbuild';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const espree = require('espree');

const TYPE_IMPORT_LINE_RE = /^\s*import\s+type\b[^;]+from\s+(['"][^'"]+['"])\s*;?/gm;

/**
 * Minimal zero-dependency TypeScript-to-AST parser for ESLint v10 using esbuild + espree.
 * Preserves `import type` statements as empty side-effect imports before transpiling so
 * `no-restricted-imports` catches even type-only forbidden dependencies.
 */
export function parseForESLint(code, options) {
  const preservedTypeImports = [];
  let match;
  TYPE_IMPORT_LINE_RE.lastIndex = 0;
  while ((match = TYPE_IMPORT_LINE_RE.exec(code)) !== null) {
    preservedTypeImports.push(`import ${match[1]};`);
  }

  const transformed = esbuild.transformSync(code, {
    loader: 'ts',
    format: 'esm',
    target: 'es2022',
    sourcemap: false,
  });

  const jsCode =
    preservedTypeImports.length > 0
      ? `${preservedTypeImports.join('\n')}\n${transformed.code}`
      : transformed.code;

  const ast = espree.parse(jsCode, {
    ecmaVersion: 2022,
    sourceType: 'module',
    loc: true,
    range: true,
    tokens: true,
    comment: true,
  });

  return {
    ast,
    services: {},
    scopeManager: null,
    visitorKeys: null,
  };
}

export default { parseForESLint };
