# News in the status bar

The block to paste. `PopNews` is the model. It takes the place of `.pgs`, `.pge` and `.stb.nb` in POPKIT and of the table in STANDARD 3.10.

## The rule

1. News is a card in the status bar and never leaves the bar: no balloon, no deck, no column. Nothing opens over the editor.
2. The card is 24 high in the bar's 32, so 4 above and 4 below. It is 480 wide, always the same, and flush with the window's right end. In a narrow window its words give way first, then its name.
3. In it: mark, name, words, place in the code, one action (Undo first), "1 of 3", Dismiss.
4. Several lie behind it as pages, side by side. Each shows an edge of 8 at the left with a mark in its level's colour and no text. One waiting: no edge. Two: 1. Three: 2. Six or more: 5, and the count says how many ("1 of 12").
5. Worst first, then newest. One that arrives goes behind; the front page stays. Dismiss, or its action, brings the next forward. A click on an edge, on the count, or the wheel turns the pages.
6. Information goes after 8 s, with Undo after 12 s. The clock stops under the pointer, with the keyboard on it, and while the window is not active. Warnings and errors stay until handled; an error in code leaves when it is fixed.
7. News never takes the focus. Clicking the words opens the code at the line, or the Notifications window.
8. Past news is in the Notifications tool window, opened from the bell in the right stripe, as today. There is no bell in the status bar.

## Sizes

| Part | Size |
| --- | --- |
| Bar | 32 high |
| Card | 24 high, 480 wide, at least 4 from the bar's top and bottom; left corners 6, right side open |
| Edge | 8 seen of 14, 24 high; mark 2 × 10; at most 5, so 40 |
| Mark | 14, with 7 before it and 6 after |
| Action, count | 18 high, 6 at each side |
| Dismiss | 18, with a cross of 12 |
| Text | 12; the place in `--mono` |

## Style

```css
.stb.nb{position:absolute;left:0;right:0;bottom:0;border-radius:0 0 10px 10px;background:var(--bg-frame);overflow:hidden}
.stb.nb>.path{flex:0 1 auto;min-width:0;padding:0 8px}
.stb.nb>.end{flex:none;margin-left:auto;display:flex;align-items:center;gap:2px}
.pgs{flex:0 1 auto;display:flex;align-items:center;min-width:0;height:32px;margin:0 -8px 0 8px}
.pgs .eg{flex:none;position:relative;width:14px;height:24px;margin-right:-6px;border:1px solid var(--border-strong);border-right:0;border-radius:6px 0 0 6px;background:var(--bg-island)}
.pgs .eg i{position:absolute;left:3px;top:6px;width:2px;height:10px;border-radius:1px}
.pgs .eg:hover{background:var(--bg-hover)}
.pge{position:relative;flex:0 1 auto;width:480px;min-width:0;display:flex;align-items:center;height:24px;padding:0 4px 0 0;border:1px solid var(--border-strong);border-right:0;border-radius:6px 0 0 6px;background:var(--bg-island);color:var(--fg);font-size:12px;white-space:nowrap;overflow:hidden}
.pge>*{flex:none}
.pge>.nm{flex:1 1 0;display:flex;align-items:center;gap:6px;min-width:51px;height:22px;padding:0 8px 0 7px;overflow:hidden;color:var(--fg);text-align:left}
.pge .nm>*{flex:none}
.pge .nm b{flex:0 1 auto;min-width:40px;overflow:hidden;text-overflow:ellipsis;font-weight:600;color:var(--fg-strong)}
.pge .nm .w{flex:0 1000 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--fg-secondary)}
.pge>.at{padding:0 6px 0 0;font-family:var(--mono);color:var(--link)}
.pge>.go,.pge>.st{height:18px;padding:0 6px;border-radius:4px;font-size:12px;font-variant-numeric:tabular-nums}
.pge>.go{color:var(--link)}
.pge>.st{color:var(--fg-muted)}
.pge>.go:hover,.pge>.st:hover{background:var(--bg-hover)}
.pge>.at:hover{text-decoration:underline}
.pge>.ib{width:18px;height:18px;border-radius:4px;color:var(--fg-muted)}
```

## One card

The bar goes last in a `.srf` or a window that is `position: relative`. The path and the status items stay at its left.

```html
<div class="stb nb"><span class="path clip">Orders <span aria-hidden="true">›</span> Certificates <span aria-hidden="true">›</span> <span style="color: var(--fg-strong)">ExpiryRow.cs</span></span><span class="end"><span class="bi">17:24</span><span class="bi">UTF-8</span></span><div class="pgs"><div class="pge" role="status"><button class="nm" title="ExpiryRow.cs moved: to Certificates, 3 files updated"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="color: var(--success)"><path d="m3.5 8.5 3 3 6-7"></path></svg><b>ExpiryRow.cs moved</b><span class="w">to Certificates, 3 files updated</span></button><button class="go">Undo</button><button class="ib" aria-label="Dismiss" title="Dismiss"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg></button></div></div></div>
```

## Pages behind it

The same bar with this in place of `.pgs`. Put one `.eg` before the card for each that waits, the next one nearest to the card.

```html
<div class="pgs"><button class="eg" aria-label="Show main was updated" title="main was updated"><i style="background: var(--info)"></i></button><button class="eg" aria-label="Show Build has 2 warnings" title="Build has 2 warnings"><i style="background: var(--warning)"></i></button><div class="pge" role="alert"><button class="nm" title="CS0029: cannot convert DateTimeOffset to string"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="color: var(--danger)"><path d="M8 1.75a6.25 6.25 0 1 0 0 12.5 6.25 6.25 0 0 0 0-12.5M8 4.75v4M8 11.2v.01"></path></svg><b>CS0029</b><span class="w">cannot convert DateTimeOffset to string</span></button><button class="at" title="Open ExpiryRow.cs:16">ExpiryRow.cs:16</button><button class="go">Fix with Claude</button><button class="st" aria-label="1 of 3. Show the next" title="Show the next one. All of them are in Notifications">1 of 3</button><button class="ib" aria-label="Dismiss" title="Dismiss"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"></path></svg></button></div></div>
```

## What a board passes in

| Value | Is |
| --- | --- |
| `.eg` label and title | the name of that page |
| `.eg i` background | `--danger`, `--warning`, `--info` or `--success` |
| mark | `error`, `warn`, `info` or `check` in the same colour; `<span class="busy" aria-hidden="true"></span>` while Claude is fixing |
| `role` | `alert` for an error, else `status` |
| `.at` | the place in the code, only for a problem in code |
| `.go` | one action; leave it out if there is none |
| `.st` | "1 of 3"; leave it out for one alone |

A still board needs no script. For pages that turn, paste this method beside `list`, call `N: this.pages('N', items)` in `renderVals`, and copy the markup of one bar from `PopNews`. `past` is the state of a board that also shows the Notifications window.

```js
  // Pages of news. key: where they are · all: [{ id, t, b, c, i, a, p }] worst first · front: the page at first.
  pages(key, all, front = 0) {
    const s = this.state || {}, me = s[key] || {}, left = all.filter((n) => !(me.off || []).includes(n.id)), n = left.length;
    if (!n) return { on: false, edges: [] };
    const had = left.findIndex((x) => x.id === me.id), at = had >= 0 ? had : Math.min(me.at === undefined ? front : me.at, n - 1), was = left[at], fix = was.p && me.fix === was.id, cur = fix ? { ...was, t: 'Claude is fixing', a: '', busy: true } : was;
    const put = (o) => this.setState({ [key]: { ...me, ...o } }), show = (k) => () => put({ id: left[k % n].id, at: k % n });
    const leave = () => put({ off: [...(me.off || []), cur.id], id: undefined, at });
    const behind = Array.from({ length: Math.min(n - 1, 5) }, (_, k) => (at + k + 1) % n).reverse();
    return { ...cur, on: true, busy: !!cur.busy, still: !cur.busy, p: cur.p || '', a: cur.a || '', pt: 'Open ' + cur.p, tip: cur.t + ': ' + cur.b, role: cur.c === 'var(--danger)' ? 'alert' : 'status', many: n > 1, at: (at + 1) + ' of ' + n, sl: (at + 1) + ' of ' + n + '. Show the next',
      edges: behind.map((k) => ({ c: left[k].c, t: left[k].t, l: 'Show ' + left[k].t, go: show(k) })), next: show(at + 1), off: leave, act: cur.p ? () => put({ fix: cur.id }) : leave,
      open: () => { if (!cur.p) this.setState({ past: true, [key]: { ...me, off: [...(me.off || []), cur.id], id: undefined, at } }); } };
  }
```
