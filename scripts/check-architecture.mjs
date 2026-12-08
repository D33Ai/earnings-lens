import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtinModules } from 'node:module';
import ts from 'typescript';

const ROOTS = ['src', 'components', 'hooks', 'lib', 'app', 'db'];
const SOURCE_EXTENSION = /\.(?:[cm]?[jt]sx?)$/;
const SERVER_LAYERS = ['src/server/', 'src/infrastructure/', 'src/application/', 'db/'];
const NODE_MODULES = new Set(builtinModules.flatMap(name => [name, `node:${name}`]));
const normalize = value => path.posix.normalize(value.replaceAll('\\', '/'));
const inPath = (file, directory) => file.startsWith(directory);

/** Inspect authored source, not generated artifacts or vendored dependencies. */
export function readArchitectureSources(root) {
  const files = new Map();
  function walk(directory) {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile() && SOURCE_EXTENSION.test(entry.name)) {
        files.set(normalize(path.relative(root, absolute)), fs.readFileSync(absolute, 'utf8'));
      }
    }
  }
  for (const directory of ROOTS) walk(path.join(root, directory));
  return files;
}

function layer(file) {
  return ['core', 'domain', 'application'].find(name => inPath(file, `src/${name}/`)) ?? null;
}

function resolveImport(source, specifier, files) {
  const base = specifier.startsWith('@/') ? specifier.slice(2)
    : specifier.startsWith('.') ? path.posix.join(path.posix.dirname(source), specifier)
      : null;
  if (base === null) return { external: specifier };
  const normalized = normalize(base);
  const candidates = [normalized, ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.json'].map(extension => normalized + extension),
    ...['index.ts', 'index.tsx', 'index.js', 'index.mjs'].map(index => `${normalized}/${index}`)];
  // TypeScript permits a .js import to resolve to its .ts source.
  if (/\.m?js$/.test(normalized)) candidates.push(normalized.replace(/\.js$/, '.ts').replace(/\.mjs$/, '.mts'));
  return { local: candidates.find(candidate => files.has(candidate)) ?? normalized };
}

function importEdges(sourceFile) {
  const edges = [];
  function add(node, specifier, typeOnly = false) {
    edges.push({ node, specifier: specifier && ts.isStringLiteralLike(specifier) ? specifier.text : null, typeOnly });
  }
  function visit(node) {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const onlyTypes = Boolean(clause?.isTypeOnly || (clause && !clause.name && clause.namedBindings && ts.isNamedImports(clause.namedBindings) && clause.namedBindings.elements.length && clause.namedBindings.elements.every(item => item.isTypeOnly)));
      add(node, node.moduleSpecifier, onlyTypes);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      const onlyTypes = Boolean(node.isTypeOnly || (node.exportClause && ts.isNamedExports(node.exportClause) && node.exportClause.elements.length && node.exportClause.elements.every(item => item.isTypeOnly)));
      add(node, node.moduleSpecifier, onlyTypes);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(node, node.argument.literal, true);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      add(node, node.moduleReference.expression, node.isTypeOnly);
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      add(node, node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return edges;
}

function memberName(node) {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return `${memberName(node.expression)}.${node.name.text}`;
  if (ts.isElementAccessExpression(node) && node.argumentExpression && ts.isStringLiteralLike(node.argumentExpression)) return `${memberName(node.expression)}.${node.argumentExpression.text}`;
  return '';
}

/**
 * Enforce dependency direction and recognizable side-effect boundaries using
 * TypeScript syntax trees. This is a review gate, not a JavaScript sandbox or
 * a proof against arbitrary metaprogramming. Tests exercise bypass-prone forms.
 */
export function checkArchitecture(input) {
  const files = new Map([...input].map(([file, content]) => [normalize(file), content]));
  const parsed = new Map([...files].map(([file, content]) => [file, ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)]));
  const edges = new Map([...parsed].map(([file, ast]) => [file, importEdges(ast)]));
  const diagnostics = [];
  const seen = new Set();
  function report(file, node, rule, message) {
    const position = parsed.get(file).getLineAndCharacterOfPosition(node.getStart());
    const key = `${file}:${position.line}:${position.character}:${rule}`;
    if (seen.has(key)) return;
    seen.add(key);
    diagnostics.push({ file, line: position.line + 1, column: position.character + 1, rule, message });
  }

  for (const [file, ast] of parsed) {
    const currentLayer = layer(file);
    if (!currentLayer) continue;
    const allowed = currentLayer === 'core' ? ['core'] : currentLayer === 'domain' ? ['domain', 'core'] : ['application', 'domain', 'core'];
    for (const edge of edges.get(file)) {
      if (!edge.specifier) {
        report(file, edge.node, 'STATIC_IMPORT_REQUIRED', 'Computed imports/require are forbidden in the financial, domain and application layers.');
        continue;
      }
      const target = resolveImport(file, edge.specifier, files);
      if (!target.local || !allowed.some(name => inPath(target.local, `src/${name}/`))) {
        report(file, edge.node, 'DEPENDENCY_DIRECTION', `${currentLayer} may depend only on ${allowed.join(', ')}; received ${edge.specifier}.`);
      }
    }
    function visit(node) {
      const name = memberName(node);
      if (['fetch', 'globalThis.fetch', 'window.fetch', 'self.fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'].includes(name) && (ts.isCallExpression(node.parent) && node.parent.expression === node || ts.isNewExpression(node.parent) && node.parent.expression === node || ts.isVariableDeclaration(node.parent) && node.parent.initializer === node)) {
        report(file, node, 'SIDE_EFFECT_BOUNDARY', 'Network access belongs in an infrastructure adapter, supplied through a port.');
      }
      if (name === 'process.env' || name.startsWith('process.env.') || name === 'import.meta.env' || /^(?:env|bindings)\.DB(?:\.|$)/.test(name)) {
        report(file, node, 'SIDE_EFFECT_BOUNDARY', 'Environment and database bindings belong in the composition root or infrastructure.');
      }
      if (ts.isIdentifier(node) && ['D1Database', 'D1PreparedStatement', 'D1Result'].includes(node.text)) {
        report(file, node, 'SIDE_EFFECT_BOUNDARY', 'Application ports must not expose platform-specific database types.');
      }
      if (ts.isCallExpression(node) && /(?:^|\.)(?:prepare|exec|query)$/.test(memberName(node.expression))) {
        const argument = node.arguments[0];
        if (argument && (ts.isStringLiteralLike(argument) || ts.isNoSubstitutionTemplateLiteral(argument)) && /^\s*(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|PRAGMA|WITH)\b/i.test(argument.text)) {
          report(file, node, 'SIDE_EFFECT_BOUNDARY', 'SQL belongs in the persistence adapter.');
        }
      }
      if (ts.isTaggedTemplateExpression(node) && /(?:^|\.)sql$/.test(memberName(node.tag))) report(file, node, 'SIDE_EFFECT_BOUNDARY', 'SQL belongs in the persistence adapter.');
      if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && ['eval', 'Function'].includes(memberName(node.expression))) report(file, node, 'DYNAMIC_CODE_FORBIDDEN', 'Runtime code generation defeats inspectable application boundaries.');
      if (currentLayer !== 'application') {
        if (ts.isCallExpression(node) && ['Date.now', 'Math.random', 'crypto.randomUUID', 'crypto.getRandomValues', 'globalThis.crypto.randomUUID', 'globalThis.crypto.getRandomValues', 'performance.now'].includes(memberName(node.expression))) report(file, node, 'DETERMINISTIC_DOMAIN', 'Pass time/identifiers in explicitly; domain calculations must not sample clock or randomness.');
        if ((ts.isNewExpression(node) || ts.isCallExpression(node)) && memberName(node.expression) === 'Date' && (!node.arguments || node.arguments.length === 0)) report(file, node, 'DETERMINISTIC_DOMAIN', 'Use an explicit date input rather than the current clock.');
      }
      ts.forEachChild(node, visit);
    }
    visit(ast);
  }

  // A client component can reach a server dependency through an innocent-looking
  // shared barrel. Traverse all local value imports instead of checking direct
  // imports alone. Type-only imports still obey the server boundary, but do not
  // make an otherwise server-only module part of the browser execution graph.
  const browserFiles = new Set();
  const pending = [...files].filter(([file, content]) => inPath(file, 'components/') || inPath(file, 'hooks/') || /^\s*['"]use client['"];?/m.test(content)).map(([file]) => file);
  while (pending.length) {
    const file = pending.pop();
    if (browserFiles.has(file) || !parsed.has(file)) continue;
    browserFiles.add(file);
    for (const edge of edges.get(file)) {
      if (!edge.specifier) {
        report(file, edge.node, 'STATIC_IMPORT_REQUIRED', 'Computed module loading cannot be audited across the browser boundary.');
        continue;
      }
      const target = resolveImport(file, edge.specifier, files);
      const forbidden = target.local ? SERVER_LAYERS.some(directory => inPath(target.local, directory)) || target.local === 'app/chatgpt-auth.ts'
        : NODE_MODULES.has(target.external) || target.external.startsWith('cloudflare:') || ['server-only', 'next/headers'].includes(target.external);
      if (forbidden) report(file, edge.node, 'BROWSER_SERVER_BOUNDARY', `Browser-reachable code may not import ${edge.specifier}, including through shared barrels.`);
      else if (target.local && !edge.typeOnly) pending.push(target.local);
    }
    function visit(node) {
      const name = memberName(node);
      if (name === 'process.env' || name.startsWith('process.env.') || /^(?:env|bindings)\.DB(?:\.|$)/.test(name)) report(file, node, 'BROWSER_SECRET_BOUNDARY', 'Read runtime configuration through the public capability contract, never environment bindings.');
      ts.forEachChild(node, visit);
    }
    visit(parsed.get(file));
  }
  return diagnostics.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column || a.rule.localeCompare(b.rule));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(process.argv[2] || process.cwd());
  const sources = readArchitectureSources(root);
  const diagnostics = checkArchitecture(sources);
  for (const item of diagnostics) process.stderr.write(`${item.file}:${item.line}:${item.column} [${item.rule}] ${item.message}\n`);
  if (diagnostics.length) {
    process.stderr.write(`Architecture check failed: ${diagnostics.length} violation(s).\n`);
    process.exitCode = 1;
  } else process.stdout.write(`Architecture boundaries verified across ${sources.size} authored source files.\n`);
}
