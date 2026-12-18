/**
 * UI language runtime. The app's source strings stay English; when the language is `zh` every
 * string that reaches a Text node or a display prop is looked up here and replaced at render
 * time. English is a no-op so the existing screens keep their exact copy.
 */
import zh from './zh-CN.json' with { type: 'json' };

export type AppLanguage = 'en' | 'zh';

interface TemplateEntry {
  source: string;
  target: string;
}

interface Dictionary {
  strings: Record<string, string>;
  templates: TemplateEntry[];
}

const dict = zh as unknown as Dictionary;

let language: AppLanguage = 'en';
const listeners = new Set<() => void>();

/** Maps a props object created by the JSX runtime back to the original, untranslated props. */
const sourceProps = new WeakMap<object, object>();
/** Small result cache for runtime strings (file names, counts, mixed sentences). */
const cache = new Map<string, string>();
const CACHE_LIMIT = 4000;

interface CompiledTemplate {
  re: RegExp;
  target: string;
  source: string;
  literalLength: number;
  slotIndexes: number[];
}

let compiled = false;
let byFirst: Map<string, CompiledTemplate[]> = new Map();
let loose: CompiledTemplate[] = [];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileTemplates(): void {
  if (compiled) return;
  compiled = true;
  const list: CompiledTemplate[] = [];
  for (const t of dict.templates) {
    // The extractor writes expressions as \u0000N\u0000; the translator script rewrites them to XN.
    const source = t.source.replace(/\u0000(\d+)\u0000/g, 'X$1');
    if (!/X\d+/.test(source) || !/X\d+/.test(t.target)) continue;
    const needed = new Set(source.match(/X\d+/g) ?? []);
    const targetSlots = t.target.match(/X\d+/g) ?? [];
    if (targetSlots.length !== needed.size || targetSlots.some((n) => !needed.has(n))) continue;
    // Build the pattern from the English source so capture group N is always XN.
    let re = '^';
    let literalLength = 0;
    const slotIndexes: number[] = [];
    for (const part of source.split(/(X\d+)/)) {
      if (!part) continue;
      if (/^X\d+$/.test(part)) {
        re += '([\\s\\S]+?)';
        slotIndexes.push(Number(part.slice(1)));
      } else {
        re += escapeRegExp(part);
        literalLength += part.length;
      }
    }
    re += '$';
    if (literalLength < 2) continue;
    try {
      list.push({ re: new RegExp(re), target: t.target, source, literalLength, slotIndexes });
    } catch {
      // A malformed pattern is skipped; the caller falls back to English.
    }
  }
  // More literal text first: "Saved to X0. Opens the folder." must win over "Saved to X0.".
  list.sort((a, b) => b.literalLength - a.literalLength);
  byFirst = new Map();
  loose = [];
  for (const c of list) {
    if (/^X\d/.test(c.source)) {
      loose.push(c);
    } else {
      const ch = c.source[0];
      const bucket = byFirst.get(ch) ?? [];
      bucket.push(c);
      byFirst.set(ch, bucket);
    }
  }
}

function interpolate(target: string, values: readonly string[]): string {
  return target.replace(/X(\d+)/g, (_m, n: string) => values[Number(n)] ?? '');
}

/** Translate one complete UI string. Unknown strings and non-English input pass through untouched. */
export function translate(input: string): string {
  if (language === 'en' || !input) return input;
  const exact = dict.strings[input];
  if (exact !== undefined) return exact;
  const hit = cache.get(input);
  if (hit !== undefined) return hit;
  // Only sentences with Latin letters can be in the English dictionary/templates.
  if (!/[A-Za-z]/.test(input)) return input;
  compileTemplates();
  let result = input;
  const candidates = [...(byFirst.get(input[0]) ?? []), ...loose];
  for (const t of candidates) {
    const m = t.re.exec(input);
    if (m) {
      const values: string[] = [];
      t.slotIndexes.forEach((sourceIndex, captureIndex) => { values[sourceIndex] = m[captureIndex + 1] ?? ''; });
      result = interpolate(t.target, values);
      break;
    }
  }
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(input, result);
  return result;
}

export function getLanguage(): AppLanguage {
  return language;
}

export function setLanguage(next: AppLanguage): void {
  const clean: AppLanguage = next === 'zh' ? 'zh' : 'en';
  if (clean === language) return;
  language = clean;
  cache.clear();
  for (const fn of listeners) fn();
}

export function subscribeLanguage(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function rememberSourceProps(translated: object, original: object): void {
  sourceProps.set(translated, original);
}

/** The value a prop had before the JSX runtime translated it (used for FocusAnchor keys). */
export function sourceValue<T>(props: object, key: string, fallback: T): T {
  const original = sourceProps.get(props) as Record<string, unknown> | undefined;
  const v = original?.[key];
  return (v === undefined ? fallback : v) as T;
}

export function isEnglish(lang: AppLanguage): boolean {
  return lang === 'en';
}
