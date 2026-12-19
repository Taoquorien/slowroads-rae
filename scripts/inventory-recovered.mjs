#!/usr/bin/env node
// Phase 3 inventory: parse Wakaru-recovered modules (data only, never execute)
// and emit imports/exports/classes/functions plus semantic anchors.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const ORIGINALS = process.env.SLOWROADS_ORIGINALS || "../slowroads-rae-originals";
const ROOT = path.resolve(process.argv[2] || path.join(ORIGINALS, "reverse-engineering/recovered/heuristic-standard"));
const OUT = path.resolve(process.argv[3] || path.join(ORIGINALS, "reverse-engineering/module-graphs/recovered-inventory.json"));

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (p.endsWith(".js") || p.endsWith(".ts") || p.endsWith(".mjs")) out.push(p);
  }
  return out;
}

function str(node) {
  return node.getText().slice(0, 160);
}

function collectStrings(node, out, limit = 400) {
  if (out.length >= limit) return;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    if (node.text.length >= 2 && node.text.length <= 80) out.push(node.text);
    return;
  }
  ts.forEachChild(node, (c) => collectStrings(c, out, limit));
}

const modules = [];
for (const file of walk(ROOT).sort()) {
  const text = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const rel = path.relative(ROOT, file);
  const mod = {
    path: rel,
    bytes: Buffer.byteLength(text),
    lines: text.split("\n").length,
    imports: [],
    exports: [],
    classes: [],
    functions: [],
    topStrings: [],
    flags: {},
  };
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const names = [];
      const clause = stmt.importClause;
      if (clause?.name) names.push({ imported: "default", local: clause.name.text });
      const nb = clause?.namedBindings;
      if (nb && ts.isNamedImports(nb)) {
        for (const el of nb.elements) {
          names.push({ imported: (el.propertyName || el.name).text, local: el.name.text });
        }
      } else if (nb && ts.isNamespaceImport(nb)) {
        names.push({ imported: "*", local: nb.name.text });
      }
      mod.imports.push({ source: stmt.moduleSpecifier.text, names });
    } else if (ts.isExportDeclaration(stmt)) {
      const source = stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier) ? stmt.moduleSpecifier.text : null;
      if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        for (const el of stmt.exportClause.elements) {
          mod.exports.push({ exported: el.name.text, local: (el.propertyName || el.name).text, source });
        }
      } else if (stmt.exportClause && ts.isNamespaceExport(stmt.exportClause)) {
        mod.exports.push({ exported: "*", local: stmt.exportClause.name.text, source });
      } else if (!stmt.exportClause) {
        mod.exports.push({ exported: "*", local: "*", source });
      }
    } else if (ts.isExportAssignment(stmt)) {
      mod.exports.push({ exported: "default", local: str(stmt.expression), source: null });
    } else if (ts.isClassDeclaration(stmt) && stmt.name) {
      const strings = [];
      collectStrings(stmt, strings);
      mod.classes.push({
        name: stmt.name.text,
        heritage: stmt.heritageClauses?.flatMap((h) => h.types.map((t) => t.getText())).join(", ") || null,
        methods: stmt.members.filter(ts.isMethodDeclaration).map((m) => ({
          name: m.name?.getText?.() || null,
          params: m.parameters.map((p) => p.name.getText()),
        })),
        properties: stmt.members.filter(ts.isPropertyDeclaration).map((p) => p.name?.getText?.() || null),
        strings: [...new Set(strings)].slice(0, 120),
      });
    } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      mod.functions.push({ name: stmt.name.text, params: stmt.parameters.map((p) => p.name.getText()) });
    }
  }
  // Export clauses that name local classes/functions.
  mod.exportedLocalNames = [...new Set(mod.exports.map((e) => e.local))];
  collectStrings(sf, mod.topStrings);
  mod.topStrings = [...new Set(mod.topStrings)].slice(0, 300);
  const hay = text.slice(0, 200000);
  mod.flags = {
    three: /WebGLRenderer|BufferGeometry|PerspectiveCamera|ShaderMaterial|Object3D/.test(hay),
    svelte: /createElementNode|claimElementNode|mountComponent|getStoreValue|safeNotEqual/.test(hay),
    socketio: /socket\.io|engine\.io|websocket/i.test(hay),
    wasm: /WebAssembly|\.wasm/.test(hay),
    worker: /new Worker|Worker\(/.test(hay),
    shader: /gl_Position|gl_FragColor|varying |uniform /.test(hay),
  };
  modules.push(mod);
}

const summary = {
  root: ROOT,
  modules: modules.length,
  bytes: modules.reduce((a, m) => a + m.bytes, 0),
  classes: modules.reduce((a, m) => a + m.classes.length, 0),
  exportedNames: modules.reduce((a, m) => a + m.exports.length, 0),
  importEdges: modules.reduce((a, m) => a + m.imports.length, 0),
  thirdParty: {
    three: modules.filter((m) => m.flags.three).map((m) => m.path),
    svelte: modules.filter((m) => m.flags.svelte).map((m) => m.path),
    socketio: modules.filter((m) => m.flags.socketio).map((m) => m.path),
    shader: modules.filter((m) => m.flags.shader).map((m) => m.path),
  },
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ summary, modules }, null, 2));
console.log(JSON.stringify(summary, null, 2));
