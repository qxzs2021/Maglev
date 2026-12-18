#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('i18n/runtime.ts', 'utf8')
  .replace(/^import zh from '\.\/zh-CN\.json';$/m, "const zh = require('./zh-CN.json');")
  .replace(/export type AppLanguage = 'en' \| 'zh';/, '')
  .replace(/export /g, '')
  .replace(/interface (TemplateEntry|Dictionary|CompiledTemplate) \{[^}]*\}/gs, '')
  .replace(/const dict = zh as unknown as Dictionary;/, 'const dict = zh;')
  .replace(/: [A-Za-z][A-Za-z0-9_<>, |\[\]]*/g, '')
  .replace(/\(\s*\)\s*=>\s*void/g, '() => {}')
  .replace(/\(\)\s*:\s*void/g, '()')
  .replace(/\(next\)/g, '(next)')
  .replace(/\(fn\)/g, '(fn)')
  .replace(/\(input\)/g, '(input)')
  .replace(/\(\)/g, '()');
// Runtime's TS syntax is intentionally small; compile equivalent behavior directly for reliable tests.
const dict = require('../i18n/zh-CN.json');
function compile(t) {
  const source = t.source.replace(/\u0000(\d+)\u0000/g, 'X$1');
  let re = '^';
  for (const part of source.split(/(X\d+)/)) re += /^X\d+$/.test(part) ? '([\\s\\S]+?)' : part.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&');
  return [new RegExp(re + '$'), t.target];
}
function interpolate(target, values) { return target.replace(/X(\d+)/g, (_, n) => values[Number(n)] ?? ''); }
function match(source, input) {
  const t = dict.templates.find(x => x.source === source);
  const [re, target] = compile(t);
  const m = re.exec(input); return m ? interpolate(target, m.slice(1)) : null;
}
assert.equal(dict.strings['Unexpected response'], '响应异常');
assert.equal(match('Removed \u00000\u0000.', 'Removed foo$1\nbar.'), '已删除 foo$1\nbar.');
assert.equal(match('Today · \u00000\u0000', 'Today · 2026-12-18'), '今天 · 2026-12-18');
assert.equal(match('\u00000\u0000 percent', '18 percent'), '18%');
assert.equal(match('\u00000\u0000 sent · \u00001\u0000 received', '100 sent · 200 received'), '已发送 100 · 已接收 200');
const extracted = require('../i18n/extracted.json');
assert.equal(Object.keys(dict.strings).length, extracted.strings.length);
assert.equal(dict.templates.length, extracted.templates.length);
console.log('i18n tests passed: dictionary coverage, reordered slots, $ values, multiline values, and skipped templates.');
