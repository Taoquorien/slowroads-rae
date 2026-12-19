#!/usr/bin/env node
// Convert the literal parts of the recovered bH scene configuration to JSON.
// Only literal/array/object nodes are accepted; anything else is reported.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const ORIGINALS = process.env.SLOWROADS_ORIGINALS || "../slowroads-rae-originals";
const SRC = path.resolve(process.argv[2] || path.join(ORIGINALS, "reverse-engineering/recovered/heuristic-standard/chunks/DevMidlineGenerator.7013ef99/entry.js"));
const OUT = path.resolve(process.argv[3] || path.join(ORIGINALS, "reverse-engineering/semantic/scene-config.json"));
const WIDTHS = [3.2, 1.8, 3.2, 4];
const ROAD_WIDTH = { AUTO: 0, NARROW: 1, REGULAR: 2, WIDE: 3 };
const unsupported = [];

function convert(node) {
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken) {
    return -convert(node.operand);
  }
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(convert);
  if (ts.isObjectLiteralExpression(node)) {
    const out = {};
    for (const prop of node.properties) {
      if (!ts.isPropertyAssignment(prop) || !prop.name) {
        unsupported.push(prop.getText().slice(0, 60));
        continue;
      }
      out[prop.name.getText().replace(/^['"]|['"]$/g, "")] = convert(prop.initializer);
    }
    return out;
  }
  // `_i[aY_1.NARROW]` style width references.
  if (ts.isElementAccessExpression(node)) {
    const arg = node.argumentExpression;
    if (arg && ts.isPropertyAccessExpression(arg) && arg.expression.getText() === "aY_1") {
      const index = ROAD_WIDTH[arg.name.text];
      if (index !== undefined) return WIDTHS[index];
    }
  }
  unsupported.push(node.getText().slice(0, 80));
  return null;
}

const sf = ts.createSourceFile(SRC, fs.readFileSync(SRC, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
let result = null;
for (const stmt of sf.statements) {
  if (!ts.isVariableStatement(stmt)) continue;
  for (const decl of stmt.declarationList.declarations) {
    if (decl.name.getText() !== "bH" || !decl.initializer || !ts.isObjectLiteralExpression(decl.initializer)) continue;
    result = convert(decl.initializer);
  }
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(JSON.stringify({
  out: OUT,
  roadStyles: result?.roadStyle?.length ?? 0,
  viewDistances: result?.graphics?.viewDistance?.length ?? 0,
  details: result?.graphics?.detail?.length ?? 0,
  unsupported: [...new Set(unsupported)].slice(0, 20),
}, null, 2));
