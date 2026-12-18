#!/usr/bin/env python3
"""Translate the extracted Maglev UI strings with the local Argos en->zh model.

Outputs i18n/zh-raw.json: {"strings": {en: zh}, "templates": {tpl: zh}}. Safe to re-run: finished
batches are cached in i18n/zh-raw.json.
"""
import json, os, re, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, 'i18n', 'extracted.json')
OUT = os.path.join(ROOT, 'i18n', 'zh-raw.json')

# argostranslate 1.9 ships a Stanza sentencizer checkpoint that the installed torch refuses to
# unpickle; splitting per line ourselves keeps the model usable and makes batching predictable.
import argostranslate.sbd as sbd
sbd.StanzaSentencizer.split_sentences = lambda self, text: [text]
import argostranslate.translate as tr

BAD = re.compile(r'^(M|m)[0-9 .a-zA-Z-]{30,}$|^<|^<!|^SELECT |^\(last_|^## |^[A-Za-z0-9+/=]{80,}$')
PLACEHOLDER = '\u0000'

def wanted(en):
    if BAD.search(en) or any(c in en for c in '\n\r\t'):
        return False
    if not re.search(r'[A-Za-z]', en):
        return False
    if re.fullmatch(r'[A-Z0-9_./:+ -]+', en) and not re.search(r'[a-z]{2,}', en):
        return False
    return True

def translate_batch(lines):
    joined = '\n'.join(lines)
    out = tr.translate(joined, 'en', 'zh')
    parts = [p.strip() for p in out.split('\n') if p.strip() != '']
    if len(parts) != len(lines):
        raise ValueError('line count %d != %d' % (len(parts), len(lines)))
    return parts

def main():
    data = json.load(open(SRC, encoding='utf-8'))
    done = {'strings': {}, 'templates': {}}
    if os.path.exists(OUT):
        done = json.load(open(OUT, encoding='utf-8'))
    strings = [x['en'] for x in data['strings'] if wanted(x['en'])]
    pending = [s for s in strings if s not in done['strings']]
    print('strings', len(strings), 'pending', len(pending), flush=True)
    B = 16
    t0 = time.time()
    for i in range(0, len(pending), B):
        chunk = pending[i:i + B]
        try:
            outs = translate_batch(chunk)
        except Exception:
            outs = []
            for s in chunk:
                try:
                    outs.append(tr.translate(s, 'en', 'zh').replace('\n', ' ').strip())
                except Exception as e:
                    print('FAIL', repr(s), e, flush=True)
                    outs.append('')
        for s, o in zip(chunk, outs):
            if o:
                done['strings'][s] = o
        if (i // B) % 20 == 0:
            json.dump(done, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
            el = time.time() - t0
            print('%d/%d  %.0fs' % (i + len(chunk), len(pending), el), flush=True)
    # templates: placeholder N -> XN
    tpls = [x['tpl'] for x in data['templates'] if any(c.isalpha() for c in x['tpl'].replace(PLACEHOLDER, ''))]
    pt = [t for t in tpls if t not in done['templates']]
    print('templates', len(tpls), 'pending', len(pt), flush=True)
    for i in range(0, len(pt), B):
        chunk = pt[i:i + B]
        marked = []
        for t in chunk:
            m = re.sub(PLACEHOLDER + r'(\d+)' + PLACEHOLDER, lambda mo: 'X' + mo.group(1), t)
            marked.append(m)
        try:
            outs = translate_batch(marked)
        except Exception:
            outs = []
            for s in marked:
                try:
                    outs.append(tr.translate(s, 'en', 'zh').replace('\n', ' ').strip())
                except Exception:
                    outs.append('')
        for t, m, o in zip(chunk, marked, outs):
            need = re.findall(r'X(\d+)', m)
            if not o or any(o.count('X' + n) != 1 for n in set(need)) or len(re.findall(r'X\d+', o)) != len(need):
                print('SKIP template', repr(m), '=>', repr(o), flush=True)
                continue
            done['templates'][t] = o
        if (i // B) % 10 == 0:
            json.dump(done, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    json.dump(done, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    print('DONE strings', len(done['strings']), 'templates', len(done['templates']), 'in %.0fs' % (time.time() - t0), flush=True)

if __name__ == '__main__':
    main()
