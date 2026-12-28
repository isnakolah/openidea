#!/usr/bin/env python3
"""Find CSS rules that hit the spans of coloured code (token spans made in an sc-for) by accident,
and token loops that sit directly in a flex or grid box. Read-only. usage: python3 tokcheck.py [Board ...]  (no names: every board; exit 1 when something is found)"""
import re, sys, os, glob
from html.parser import HTMLParser
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'project', '')
VOID = {'area','base','br','col','embed','hr','img','input','link','meta','source','track','wbr'}
GHOST = {'sc-for','sc-if','x-dc','helmet','body','html'}
HOLE = re.compile(r'\{\{[^}]*\}\}')

class N:
    def __init__(s, tag, attrs, parent, line): s.tag, s.attrs, s.parent, s.kids, s.line, s.text = tag, attrs, parent, [], line, ''
class P(HTMLParser):
    def __init__(s):
        super().__init__(convert_charrefs=True); s.root = N('#root', {}, None, 0); s.cur = s.root; s.css = []; s.instyle = False
    def handle_starttag(s, tag, attrs):
        n = N(tag, {k: (v or '') for k, v in attrs}, s.cur, s.getpos()[0]); s.cur.kids.append(n)
        if tag == 'style': s.instyle = True
        if tag not in VOID: s.cur = n
    def handle_startendtag(s, tag, attrs):
        s.cur.kids.append(N(tag, {k: (v or '') for k, v in attrs}, s.cur, s.getpos()[0]))
    def handle_endtag(s, tag):
        if tag == 'style': s.instyle = False
        n = s.cur
        while n is not s.root and n.tag != tag: n = n.parent
        if n is not s.root: s.cur = n.parent
    def handle_data(s, d):
        if s.instyle: s.css.append(d)
        else: s.cur.text += d

def rparent(n):
    p = n.parent
    while p is not None and p.tag in GHOST: p = p.parent
    return p
def rkids(n):
    out = []
    for k in n.kids:
        if k.tag in ('sc-for', 'sc-if'): out += rkids(k)
        else: out.append(k)
    return out

def split_top(s, seps):
    out, cur, d = [], '', 0
    for ch in s:
        if ch in '([': d += 1
        elif ch in ')]': d -= 1
        if d == 0 and ch in seps: out.append(cur); cur = ''
        else: cur += ch
    out.append(cur); return out

def rules(css):
    css = re.sub(r'/\*.*?\*/', '', css, flags=re.S); out = []; i = 0; n = len(css)
    def block(i):
        d = 0; j = i
        while j < n:
            if css[j] == '{': d += 1
            elif css[j] == '}':
                d -= 1
                if d == 0: return j
            j += 1
        return n
    def walk(a, z):
        i = a
        while i < z:
            j = css.find('{', i, z)
            if j < 0: break
            pre = css[i:j].strip(); e = block(j)
            if pre.startswith('@'):
                if re.match(r'@(media|supports|layer|container)', pre): walk(j + 1, e)
            else:
                out.append((pre, css[j + 1:e].strip()))
            i = e + 1
    walk(0, n); return out

COMB = re.compile(r'\s*([>+~])\s*|\s+')
def complex_parts(sel):
    parts, cur, d, i = [], '', 0, 0; sel = sel.strip(); comb = None; res = []
    while i < len(sel):
        ch = sel[i]
        if ch in '([': d += 1
        elif ch in ')]': d -= 1
        if d == 0:
            m = COMB.match(sel, i)
            if m and m.end() > i:
                res.append((cur, comb)); cur = ''; comb = m.group(1) or ' '; i = m.end(); continue
        cur += ch; i += 1
    res.append((cur, comb)); return [(c, k) for c, k in res if c]

SIMPLE = re.compile(r'(::?[\w-]+(?:\((?:[^()]|\([^()]*\))*\))?)|(\.[\w-]+)|(#[\w-]+)|(\[[^\]]*\])|(\*|[a-zA-Z][\w-]*)')
def parse_compound(c):
    tag, cls, ids, attrs, pse = None, [], [], [], []
    for m in SIMPLE.finditer(c):
        if m.group(1): pse.append(m.group(1))
        elif m.group(2): cls.append(m.group(2)[1:])
        elif m.group(3): ids.append(m.group(3)[1:])
        elif m.group(4): attrs.append(m.group(4)[1:-1])
        elif m.group(5): tag = m.group(5)
    return tag, cls, ids, attrs, pse

def attr_ok(el, a):
    m = re.match(r'\s*([\w:-]+)\s*(?:([~|^$*]?=)\s*["\']?(.*?)["\']?\s*(?:[is])?)?$', a)
    if not m: return True
    name, op, val = m.group(1), m.group(2), m.group(3)
    if name not in el.attrs: return False
    v = el.attrs[name]
    if HOLE.search(v): return True
    if not op: return True
    return {'=': v == val, '~=': val in v.split(), '^=': v.startswith(val), '$=': v.endswith(val), '*=': val in v, '|=': v == val or v.startswith(val + '-')}[op]

def el_match(el, c):
    if getattr(el, 'token', False): return tok_match(c)
    tag, cls, ids, attrs, pse = parse_compound(c)
    if tag and tag != '*' and tag != el.tag: return False
    ec = el.attrs.get('class', ''); dyn = bool(HOLE.search(ec)); have = set(HOLE.sub(' ', ec).split())
    if any(x not in have for x in cls): return False
    if ids and el.attrs.get('id') not in ids and not HOLE.search(el.attrs.get('id', '')): return False
    if any(not attr_ok(el, a) for a in attrs): return False
    for p in pse:
        m = re.match(r':not\((.*)\)$', p)
        if m and all(' ' not in x.strip() and el_match(el, x.strip()) for x in split_top(m.group(1), ',')) and len(split_top(m.group(1), ',')) == 1: return False
        m = re.match(r':(?:is|where)\((.*)\)$', p)
        if m and not any(el_match(el, x.strip()) for x in split_top(m.group(1), ',') if ' ' not in x.strip()): return False
        if p.startswith('::') or p in (':before', ':after'): return False
        if p in (':empty',) : return False
    return True

def tok_match(c):
    tag, cls, ids, attrs, pse = parse_compound(c)
    if tag and tag not in ('*', 'span'): return False
    if cls or ids or attrs: return False
    for p in pse:
        if p.startswith('::') or p in (':before', ':after', ':empty'): return False
        m = re.match(r':(?:is|where)\((.*)\)$', p)
        if m and not any(tok_match(x.strip()) for x in split_top(m.group(1), ',') if ' ' not in x.strip()): return False
    return True

def prevs(el):
    p = rparent(el)
    if p is None: return []
    ks = rkids(p); i = ks.index(el) if el in ks else 0
    out = ks[:i]
    if getattr(el, 'token', False): out = out + [el]   # a token has tokens before it
    return out

def match(el, parts, i):
    c, comb = parts[i]
    if not el_match(el, c): return False
    if i == 0: return True
    if comb == '>':
        p = rparent(el); return p is not None and p.tag != '#root' and match(p, parts, i - 1)
    if comb == ' ':
        p = rparent(el)
        while p is not None and p.tag != '#root':
            if match(p, parts, i - 1): return True
            p = rparent(p)
        return False
    if comb == '+':
        ps = prevs(el); return bool(ps) and match(ps[-1], parts, i - 1)
    if comb == '~':
        return any(match(s, parts, i - 1) for s in prevs(el))
    return False

def spec(sel):
    a = len(re.findall(r'#[\w-]+', sel)); x = re.sub(r'::[\w-]+', '', sel)
    b = len(re.findall(r'\.[\w-]+|\[[^\]]*\]|:(?!not|is|where)[\w-]+', x))
    c = len(re.findall(r'(?:^|[\s>+~(,])([a-zA-Z][\w-]*)', re.sub(r'\[[^\]]*\]', '', x)))
    return (a, b, c)

def chain(el):
    out = []; p = el
    while p is not None and p.tag != '#root':
        if p.tag not in GHOST:
            c = p.attrs.get('class', ''); out.append(p.tag + ('.' + '.'.join(HOLE.sub('{}', c).split()) if c else ''))
        p = p.parent
    return ' < '.join(out[:5])

LAYOUT = re.compile(r'(?:^|;)\s*(display|padding[\w-]*|margin[\w-]*|width|min-width|max-width|height|flex[\w-]*|position|float|overflow[\w-]*|border[\w-]*|gap|font-size|font-weight|font-family|color|background[\w-]*|opacity|line-height|text-transform|letter-spacing)\s*:', re.I)

def board(path):
    src = open(path, encoding='utf-8').read(); p = P(); p.feed(src); rs = rules('\n'.join(p.css)); found = []
    toks = []
    def walk(n, loopvars):
        lv = loopvars
        if n.tag == 'sc-for': lv = loopvars + [n.attrs.get('as', '').strip()]
        if n.tag == 'span' and n.parent is not None and n.parent.tag == 'sc-for':
            v = n.parent.attrs.get('as', '').strip(); c = n.attrs.get('class', '')
            if re.fullmatch(r'\{\{\s*' + re.escape(v) + r'\.\w+\s*\}\}', c.strip()) and re.fullmatch(r'\s*\{\{\s*' + re.escape(v) + r'\.\w+\s*\}\}\s*', n.text) and not n.kids and set(n.attrs) <= {'class'}:
                n.token = True; toks.append(n)
        for k in n.kids: walk(k, lv)
    walk(p.root, [])
    seen = set()
    for t in toks:
        key = chain(t)
        par = rparent(t)
        # rules that hit the token itself: per property the winning rule (specificity, then order)
        win = {}
        for order, (sel, decl) in enumerate(rs):
            for s in split_top(sel, ','):
                parts = complex_parts(s)
                if not parts or '::' in parts[-1][0] or re.search(r':(before|after)\b', parts[-1][0]): continue
                if match(t, parts, len(parts) - 1):
                    sp = spec(s)
                    for d in decl.split(';'):
                        if ':' not in d: continue
                        k, v = d.split(':', 1); k = k.strip().lower(); v = v.strip()
                        if k not in win or (sp, order) >= win[k][0]: win[k] = ((sp, order), v, s.strip())
        for k, (_, v, s) in sorted(win.items()):
            bad = (k == 'display' and v.split()[0] not in ('inline', 'contents', 'inline-block')) \
                or (re.match(r'(padding|margin)', k) and not re.fullmatch(r'(0(px)?\s*)+', v)) \
                or k in ('width', 'min-width', 'height', 'float', 'font-size', 'font-weight', 'font-family', 'letter-spacing', 'text-transform', 'opacity') \
                or (k == 'position' and v != 'static') or (k.startswith('border') and v not in ('0', 'none')) \
                or (k == 'color' and spec(s) >= (0, 1, 0)) or (k.startswith('background') and v not in ('none', 'transparent'))
            if bad and (key, s, k) not in seen:
                seen.add((key, s, k)); found.append(('HIT', t.line, key, s, k + ': ' + v))
        # the box the tokens sit in: a grid, or a flex box with a gap, pulls the words apart
        if par is not None and par.tag != '#root':
            st = par.attrs.get('style', ''); disp = None; gap = None
            m = re.search(r'display\s*:\s*([\w-]+)', st)
            if m: disp = m.group(1)
            m = re.search(r'(?:^|;)\s*(?:column-)?gap\s*:\s*([^;]+)', st)
            if m: gap = m.group(1).strip()
            for sel, decl in rs:
                for s in split_top(sel, ','):
                    parts = complex_parts(s)
                    if parts and '::' not in parts[-1][0] and not re.search(r':(before|after)\b', parts[-1][0]) and match(par, parts, len(parts) - 1):
                        m = re.search(r'(?:^|;)\s*display\s*:\s*([\w-]+)', decl)
                        if m: disp = m.group(1)
                        m = re.search(r'(?:^|;)\s*(?:column-)?gap\s*:\s*([^;]+)', decl)
                        if m: gap = m.group(1).strip()
            if disp in ('grid', 'inline-grid') or (disp in ('flex', 'inline-flex') and gap and not re.fullmatch(r'0(px)?(\s+0(px)?)?', gap)):
                if (key, 'box') not in seen:
                    seen.add((key, 'box')); found.append(('BOX', t.line, key, 'the words are items of a ' + disp + ' box', 'gap ' + str(gap)))
    return len(toks), found

names = sys.argv[1:] or sorted(os.path.basename(f)[:-8] for f in glob.glob(ROOT + '*.dc.html'))
tot = 0; bad = 0
for nme in names:
    try: n, f = board(ROOT + nme + '.dc.html')
    except Exception as e: print(nme, 'ERROR', e); continue
    tot += n
    if f:
        bad += 1; print(f'== {nme}: {n} token loops, {len(f)} findings')
        for kind, line, key, sel, decl in f: print(f'  {kind} line {line}: [{key}]\n       {sel}  {{ {decl} }}')
print(f'-- coloured code: {len(names)} boards, {tot} loops, {bad} boards with findings')
sys.exit(1 if bad else 0)
