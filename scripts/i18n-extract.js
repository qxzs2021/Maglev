#!/usr/bin/env node
/**
 * Scans the app's JS/TS sources for user-facing English text and writes it to
 * i18n/extracted.json. The Chinese dictionary is built from this list; rerun
 * after adding new UI copy:  node scripts/i18n-extract.js
 */
const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');

const root = path.join(__dirname, '..');
const OUT = path.join(root, 'i18n', 'extracted.json');
const SCAN_DIRS = ['app', 'components', 'constants', 'utils', 'context'];
const TEXT_PROPS = new Set([
  'title', 'subtitle', 'label', 'caption', 'description', 'message', 'text', 'body',
  'placeholder', 'hint', 'helper', 'note', 'detail', 'details', 'footer', 'header',
  'heading', 'tooltip', 'eyebrow', 'confirmLabel', 'cancelLabel', 'confirmText',
  'cancelText', 'okLabel', 'actionLabel', 'emptyText', 'searchPlaceholder', 'prompt',
  'accessibilityLabel', 'accessibilityHint', 'spoken', 'reason', 'statusText',
  'errorText', 'successText', 'unit', 'prefix', 'suffix', 'sample', 'titleText',
]);
const SKIP_PROPS = new Set(['testID', 'key', 'id', 'name', 'href', 'path', 'icon', 'source', 'type', 'mode', 'variant', 'size', 'color', 'style', 'font', 'fontFamily', 'route', 'url', 'uri', 'value', 'accessibilityRole', 'className']);

const strings = new Map(); // english -> { files: Set, count }
const templates = new Map(); // sentinel template -> { files: Set, count }

function add(map, text, file) {
  const s = text.replace(/\s+/g, ' ').trim();
  if (!s) return;
  let e = map.get(s);
  if (!e) { e = { files: new Set(), count: 0 }; map.set(s, e); }
  e.files.add(file); e.count++;
}

function human(s) {
  if (typeof s !== 'string') return false;
  const t = s.trim();
  if (t.length < 2 || t.length > 320) return false;
  if (!/[A-Za-z]{2}/.test(t)) return false;
  if (/^(https?:|mailto:|file:|data:|content:|magnet:|[./])/i.test(t)) return false;
  if (/^[#0-9a-f]{3,8}$/i.test(t)) return false;
  if (/^[\w-]+(\.[\w-]+)+$/.test(t) && !/\s/.test(t)) return false; // dotted identifiers / domains
  if (/^[a-z0-9_]+$/.test(t)) return false; // identifiers and lowercase keys
  if (/^[A-Z0-9_]+$/.test(t)) return false; // constants
  if (/\b(px|dp|rgba?|hsla?)\(/.test(t)) return false;
  // Template fragments or regex-looking strings
  if (/[\\^$*+?()[\]{}|]/.test(t) && t.includes('\\')) return false;
  return true;
}

function walk(node, file, inCopy) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const n of node) walk(n, file, inCopy); return; }
  if (!node.type) return;

  if (node.type === 'JSXText') {
    const t = node.value.replace(/\s+/g, ' ').trim();
    if (t && /[A-Za-z]{2}/.test(t)) add(strings, t, file);
  }

  if (node.type === 'JSXAttribute' && node.name && node.name.type === 'JSXIdentifier') {
    const prop = node.name.name;
    if (TEXT_PROPS.has(prop) && node.value) {
      if (node.value.type === 'StringLiteral') {
        if (human(node.value.value)) add(strings, node.value.value, file);
      } else if (node.value.type === 'JSXExpressionContainer') {
        const e = node.value.expression;
        if (e.type === 'StringLiteral' && human(e.value)) add(strings, e.value, file);
        if (e.type === 'TemplateLiteral') collectTemplate(e, file);
      }
    }
  }

  if (node.type === 'StringLiteral') {
    const v = node.value;
    if (inCopy && human(v)) add(strings, v, file);
    else if (!inCopy && human(v) && (/[A-Z]/.test(v[0]) || /\s/.test(v)) && !SKIP_PROPS.has(v)) add(strings, v, file);
  }

  if (node.type === 'TemplateLiteral') {
    if (inCopy || inCopyLike(file)) collectTemplate(node, file);
  }

  for (const k of Object.keys(node)) {
    if (k === 'loc' || k === 'start' || k === 'end' || k === 'extra' || k === 'comments' || k === 'tokens') continue;
    const v = node[k];
    if (v && typeof v === 'object') walk(v, file, inCopy);
  }
}

function inCopyLike(file) {
  return /constants[\\/](copy|.*Copy)\.ts$/.test(file);
}

function collectTemplate(node, file) {
  const parts = [];
  let literal = '';
  for (let i = 0; i < node.quasis.length; i++) {
    const q = node.quasis[i].value.cooked;
    literal += q;
    parts.push(q);
    if (i < node.expressions.length) parts.push(`\u0000${i}\u0000`);
  }
  if (!/[A-Za-z]{2}/.test(literal)) return;
  // Only keep templates with real prose, not paths / selectors / format strings.
  if (/\n/.test(literal) && literal.length > 300) return;
  const s = parts.join('');
  let e = templates.get(s);
  if (!e) { e = { files: new Set(), count: 0 }; templates.set(s, e); }
  e.files.add(file); e.count++;
}

function filesIn(dir) {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs)) return [];
  const out = [];
  const walkDir = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.name === '__tests__') continue;
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walkDir(p);
      else if (/\.(ts|tsx)$/.test(ent.name) && !/\.d\.ts$/.test(ent.name)) out.push(p);
    }
  };
  walkDir(abs);
  return out;
}

for (const dir of SCAN_DIRS) {
  for (const file of filesIn(dir)) {
    const rel = path.relative(root, file).replace(/\\/g, '/');
    const code = fs.readFileSync(file, 'utf8');
    let ast;
    try {
      ast = parser.parse(code, { sourceType: 'module', errorRecovery: true, plugins: ['jsx', 'typescript', 'decorators-legacy', 'classProperties', 'importMeta'] });
    } catch (e) {
      console.error('parse failed', rel, e.message);
      continue;
    }
    walk(ast.program, rel, inCopyLike(rel));
  }
}

const strList = [...strings.entries()].map(([en, meta]) => ({ en, count: meta.count, files: [...meta.files].slice(0, 4) }))
  .sort((a, b) => b.count - a.count || a.en.localeCompare(b.en));
const tplList = [...templates.entries()].map(([tpl, meta]) => ({ tpl, count: meta.count, files: [...meta.files].slice(0, 4) }))
  .sort((a, b) => b.count - a.count);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ strings: strList, templates: tplList }, null, 1));
console.log(`strings: ${strList.length}, templates: ${tplList.length} -> ${path.relative(root, OUT)}`);
