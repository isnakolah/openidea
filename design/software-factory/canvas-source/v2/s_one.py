"""One way for agents: one list, one conversation, one tab. Replaces every other place an agent showed up.

The rule on every screen: pick on the right, see it in the middle. The list is the same list everywhere, the tab is the
same tab everywhere, and the files you open yourself are never touched.
Several tasks run at the same time under one Lead, each in its own worktree. Looking at one changes only the middle: the
window, your branch, your files and the list stay where they are. Going into a worktree to edit there is a button of its own."""
import re

import kit
import s_auto
import s_coin
import s_task
import s_work
from kit import *

USES = ["s_auto", "s_coin", "s_task", "s_work"]

EXTRA_CSS = """
.o-ls{flex:none;display:flex;flex-direction:column;gap:1px;padding:0 6px 8px;border-bottom:1px solid var(--bd)}
.o-r{display:flex;align-items:center;gap:7px;height:28px;padding:0 8px 0 6px;border-radius:6px;font-size:13px;width:100%;min-width:0;white-space:nowrap}
.o-r:hover{background:var(--hv)}.o-r.on,.o-r.on:hover{background:var(--sel)}
.o-r .n{overflow:hidden;text-overflow:ellipsis;min-width:0;flex:0 1 auto}.o-r .d{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;font-size:12px;color:var(--f2)}
.o-r .tm{font-size:11px;color:var(--f2);font-variant-numeric:tabular-nums;flex:none}
.o-r.nd{background:var(--bwn)}.o-r.nd .d{color:var(--wn)}.o-r.nd .n{font-weight:600}.o-r.nd.on{background:var(--bwn);box-shadow:inset 0 0 0 1px var(--bdwn)}
.o-r.on .d,.o-r.on .tm{color:var(--fg)}
.o-g{display:flex;align-items:center;gap:6px;height:22px;padding:2px 8px 0 6px;font-size:11px;color:var(--f2)}
.o-vb{height:38px;flex:none;display:flex;align-items:center;gap:8px;padding:0 8px;border-bottom:1px solid var(--bd);font-size:12px;white-space:nowrap;min-width:0}
.o-up{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px 0 4px;border-radius:6px;color:var(--f2);font-size:12px}.o-up:hover{background:var(--hv);color:var(--fg)}
.o-vb .o-w{color:var(--f2);overflow:hidden;text-overflow:ellipsis;min-width:0}
.o-ct{flex:none;display:flex;align-items:center;gap:6px;padding:9px 12px 8px;min-width:0}.o-ct h3{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.tab .live{width:6px;height:6px;border-radius:50%;background:var(--ac);flex:none}
.o-to{left:10px;bottom:96px;width:330px;gap:1px;padding:8px;background:var(--is)}
.o-to .rmi b{font-weight:600}.o-to .rmh{margin-top:6px;padding-top:6px;border-top:1px solid var(--bd)}
.o-map{display:grid;grid-template-columns:210px 1fr 24px 420px;column-gap:16px;font-size:12px;line-height:17px}
.o-map>*{padding:8px 0;border-top:1px solid var(--bd)}.o-map .h{border-top:0;padding:0 0 6px;font-size:11px;color:var(--f2)}
.o-map .q{font-weight:600;font-size:13px;line-height:20px}.o-map .to{font-size:13px;line-height:20px}.o-map .to b{font-weight:600}.o-map .ar{color:var(--f3);padding-top:10px}
.o-old{display:flex;flex-wrap:wrap;gap:4px}.o-old span{height:20px;padding:0 7px;border-radius:5px;background:var(--el);box-shadow:inset 0 0 0 1px var(--bd);font-size:12px;line-height:20px;white-space:nowrap;color:var(--f2)}
.o-old span.w2{background:none;border-radius:5px;box-shadow:inset 0 0 0 1px var(--ce)}
.o-3{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.o-3>div{border-radius:8px;background:var(--el);padding:12px 14px;display:flex;flex-direction:column;gap:3px;font-size:12px;line-height:17px;color:var(--f2)}
.o-3 b{font-size:13px;line-height:18px;color:var(--fg);font-weight:600}
.tab.o-one{width:228px;flex:none}.small .tab.o-one{width:206px}.tab.o-one>.n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
.o-hb{display:inline-flex;align-items:center;gap:5px;height:26px;margin-left:-6px;padding:0 6px;border-radius:6px;font-weight:600}.o-hb:hover{background:var(--hv)}.o-hb svg{color:var(--f2)}
.o-menu{right:74px;top:38px;width:400px;padding:8px 2px 0;background:var(--is);gap:0;z-index:9}.o-menu .o-ls{border-bottom:0}
.o-kids{display:flex;flex-direction:column;gap:1px;margin-left:12px;padding-left:4px;border-left:1px solid var(--ce)}
.o-in{flex:none;border-top:1px solid var(--bd)}.o-in>*{margin:0!important;border-radius:0!important;box-shadow:none!important;border:0!important;outline:0!important}
.o-gr{flex:1;min-height:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:repeat(2,minmax(0,1fr));gap:8px;padding:8px;background:var(--el)}
.o-t{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;border-radius:8px;background:var(--is);box-shadow:inset 0 0 0 1px var(--ce)}
.o-t:hover{box-shadow:inset 0 0 0 1px var(--ac)}.o-t.nd{box-shadow:inset 0 0 0 1px var(--bdwn)}
.o-t .h{flex:none;display:flex;align-items:center;gap:6px;height:32px;padding:0 8px;font-size:12px;font-weight:600;min-width:0}.o-t.nd .h{background:var(--bwn)}
.o-t .f{flex:none;display:flex;flex-direction:column;padding:6px 10px 8px;border-top:1px solid var(--bd);font-size:12px;line-height:16px;min-width:0}
.o-t .f .wt{display:flex;align-items:center;gap:4px;font-size:11px;color:var(--f2)}
.o-t .bd2{flex:1;min-height:0;overflow:hidden;border-top:1px solid var(--bd);display:flex;flex-direction:column}
.o-t .ed{font-size:11px;line-height:18px;padding:4px 0}.o-t .ed .no{width:28px;padding-right:6px}.o-t .ed .gu{margin-right:6px}
.o-t .ed .ag{height:13px}.o-t .ed .ag.q::after{content:none}.o-t .px{flex:1;background:var(--el);display:flex;justify-content:center;align-items:flex-start;padding-top:10px;zoom:.72}
.o-t .kvs{padding:10px;display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:17px}.o-ms{display:flex;justify-content:space-between;gap:8px}.o-ms b{font-weight:600;font-variant-numeric:tabular-nums}
.v-st{display:flex;flex-direction:column;gap:12px;font-size:13px;line-height:18px}
.v-say{display:flex;flex-direction:column;gap:4px;align-items:flex-start;padding-right:18px}.v-say p{text-wrap:pretty}.v-say p+p{margin-top:4px}.v-say p b{font-weight:600}
.v-t{font-size:12px;line-height:18px;color:var(--f2);font-variant-numeric:tabular-nums}
.v-you{display:flex;flex-direction:column;gap:4px;align-items:flex-end}.v-you p{background:var(--el);border-radius:6px;padding:6px 10px;max-width:86%;text-wrap:pretty}
.v-now{display:flex;align-items:center;gap:8px;color:var(--f2);min-width:0}
.v-ans{display:flex;gap:8px;align-items:flex-start;color:var(--f2);font-size:12px;line-height:18px}.v-ans b{color:var(--fg);font-weight:600}.v-ans svg{margin-top:2px;flex:none;color:var(--ok)}
.v-day{font-size:11px;color:var(--f2);text-align:center}
.v-pic{height:150px;width:240px;overflow:hidden;border-radius:8px;box-shadow:inset 0 0 0 1px var(--ce);background:var(--el);display:flex;justify-content:center;position:relative}
.v-pic.sm{height:112px}.v-pic.low{align-items:flex-end}.v-pic>*{zoom:.62;flex:none;margin:12px 0}
.v-box{flex:none;margin:0 10px 10px;border-radius:10px;background:var(--is);box-shadow:inset 0 0 0 1px var(--ce);display:flex;flex-direction:column;overflow:hidden}
.v-q{padding:12px 12px 10px;display:flex;flex-direction:column;gap:6px;border-bottom:1px solid var(--bd)}.v-q h4{font-size:13px;line-height:18px;font-weight:600;margin:0 0 2px;text-wrap:pretty}
.v-o{display:grid;grid-template-columns:14px 1fr auto;column-gap:10px;row-gap:1px;padding:7px 10px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--bd);text-align:left;font-size:13px;line-height:18px;width:100%}
.v-o:hover{background:var(--hv)}.v-o>i{width:12px;height:12px;border-radius:50%;box-shadow:inset 0 0 0 1px var(--f2);margin-top:3px}
.v-o.on{background:var(--sel)}.v-o.on>i{box-shadow:inset 0 0 0 4px var(--ac)}
.v-o .kbd{align-self:start}.v-o .v-w{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.v-o .s2{grid-column:2/4;font-size:12px;line-height:17px;color:var(--f2)}
.v-a{display:flex;align-items:center;gap:8px;padding-top:4px}
.v-in{padding:10px 12px 6px;min-height:36px;color:var(--f3);font-size:13px;line-height:18px}.v-in.d{color:var(--fg)}
.v-in .cr{display:inline-block;width:1px;height:14px;background:var(--fg);vertical-align:-2px;margin-left:1px}
.v-tl{display:flex;align-items:center;gap:4px;padding:0 6px 6px}.v-snd{display:inline-flex;border-radius:6px;background:var(--el);color:var(--f2)}.v-box.foc{box-shadow:inset 0 0 0 1px var(--ac),0 0 0 1px var(--ac)}.v-box.foc .v-snd{background:var(--ac);color:white}
.v-4{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}.v-4>section{display:flex;flex-direction:column;gap:8px;min-width:0}.v-4 h2{font-size:13px;font-weight:600;line-height:18px}.v-4 h2+p{font-size:12px;line-height:17px;color:var(--f2);margin-top:-6px;min-height:34px}
.v-c{height:496px;border-radius:10px;background:var(--is);box-shadow:inset 0 0 0 1px var(--ce);display:flex;flex-direction:column;overflow:hidden}.v-c .v-st{flex:1;min-height:0;padding:12px;justify-content:flex-end;overflow:hidden}
.v-map{display:grid;grid-template-columns:1fr 24px 1fr;column-gap:16px;font-size:12px;line-height:17px}.v-map>*{padding:8px 0;border-top:1px solid var(--bd)}.v-map .h{border-top:0;padding:0 0 6px;font-size:11px;color:var(--f2)}.v-map .o{color:var(--f2)}.v-map .n{font-size:13px;line-height:18px}.v-map .ar{color:var(--f3)}
.t-p{flex:1;min-height:0;overflow:hidden;padding:20px 32px 24px}.t-c{max-width:840px;margin:0 auto;display:flex;flex-direction:column;gap:16px}
.t-w{display:flex;align-items:center;font-size:12px;line-height:18px;color:var(--f2)}.t-w>span{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}.t-w>i{flex:1;height:1px;background:var(--bs);margin:0 10px;min-width:16px}
.t-w>i.d{background:var(--ok)}.t-w .dn svg{color:var(--ok)}.t-w .nw{color:var(--fg);font-weight:600}.t-w .nw svg{color:var(--ac)}.t-w .as{color:var(--wn);font-weight:600}.t-w u{text-decoration:none;color:var(--f2);font-weight:400;font-variant-numeric:tabular-nums}
.t-w .o{width:8px;height:8px;border-radius:50%;box-shadow:inset 0 0 0 1px var(--f3)}
.t-h{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:24px;row-gap:4px}.t-h .t-act{grid-column:2;grid-row:1;align-self:center;display:flex;gap:6px}.t-h p{grid-column:1/-1}.t-h h1{font-size:15px;line-height:22px;font-weight:600;letter-spacing:-.01em;text-wrap:balance}.t-h h1 span{color:var(--f2);font-weight:400}.t-h p{font-size:13px;line-height:19px;max-width:640px;text-wrap:pretty}
.t-s{position:relative;height:344px;border-radius:12px;overflow:hidden;background:var(--el);display:flex;justify-content:center;gap:56px;padding-top:24px}.t-s.low{align-items:flex-end;padding:0 0 24px}.t-s>.t-cap{position:absolute;left:14px;bottom:12px}.t-s>:first-child:not(.t-q){flex:none}.t-s .zz{zoom:.86;flex:none}
.t-cap{font-size:12px;line-height:18px;color:var(--f2)}
.t-v{display:flex;flex-direction:column;align-items:center;gap:8px}.t-v>b{font-size:12px;font-weight:600;line-height:18px}.t-v>div{zoom:.86}
.t-2{display:grid;grid-template-columns:minmax(0,1fr) 264px;gap:40px}.t-2 h2{font-size:13px;line-height:18px;font-weight:600;margin-bottom:8px;display:flex;gap:8px}.t-2 h2 u{text-decoration:none;color:var(--f2);font-weight:400}
.t-l{display:flex;flex-direction:column;gap:9px;font-size:13px;line-height:18px}.t-l>div{display:grid;grid-template-columns:16px 1fr;gap:8px}.t-l svg{margin-top:2px}.t-l .t-ok svg{color:var(--ok)}.t-l .t-no svg{color:var(--er)}.t-l .n{color:var(--fg)}.t-l .n>i{width:10px;height:10px;margin:4px 2px;border-radius:50%;box-shadow:inset 0 0 0 1px var(--f3)}
.t-l small{display:block;font-size:12px;line-height:17px;color:var(--f2)}.t-l .t-no small{color:var(--er)}
.t-f{display:flex;flex-direction:column;gap:0;font-size:12px;line-height:18px}.t-f>*{display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-bottom:1px solid var(--bd);text-align:left}.t-f>*:last-child{border:0}.t-f span{color:var(--f2)}.t-f b{font-weight:400;font-variant-numeric:tabular-nums}
.t-q{flex:1;display:flex;flex-direction:column;gap:6px;padding:20px 22px;font-size:13px;line-height:19px}.t-q+.t-q{border-left:1px solid var(--bs)}.t-q b{font-size:13px;font-weight:600}.t-q .m{font-size:12px;line-height:18px}.t-q .big{font-size:15px;line-height:22px;font-weight:600;margin-bottom:4px;text-wrap:balance}
.t-ask{height:auto;padding:0;gap:0;background:var(--el)}
.o-bk{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px 0 7px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--ce);font-size:12px;color:var(--fg);background:var(--is)}.o-bk:hover{background:var(--hv)}.o-bk svg{color:var(--f2)}
.ed .ag.q::after{content:none!important}.o-ch{display:inline-flex;align-items:center;gap:4px;color:var(--f2);min-width:0;overflow:hidden;text-overflow:ellipsis}
"""

H = lambda n: n + ".dc.html"
OLD_STRIPE = lambda on, n: (sbtn("chat", "Lead", on == "lead", count=n if (n and on != "lead") else None) + sbtn("board", "Task", on == "task")
                            + sbtn("users", "Team", on == "team") + sbtn("note", "Comments", on == "comments"))


# ---------------------------------------------------------------- the one voice
# The chat OpenIDEA already has for its agents (Session: reply, bubble, question joined to the message box), used for the
# Lead. Only the Lead speaks here. It says "I", in plain words. Who on the team did what stays with the team.
def say(text, time="", below=""):
    """The Lead speaks. text: one or more paragraphs."""
    ps = "".join(f"<p>{x}</p>" for x in ([text] if isinstance(text, str) else text))
    return f'<div class="v-say">{ps}{below}{f"""<span class="v-t">{time}</span>""" if time else ""}</div>'


def you(text, time=""):
    return f'<div class="v-you">{f"""<span class="v-t">{time}</span>""" if time else ""}<p>{text}</p></div>'


def now_line(text, took=""):
    """The chat's working row, with what is being done in place of 'Working...'."""
    return f'<div class="v-now" role="status">{ic("spin", 12)}<span class="el">{text}</span><span class="v-t">{took}</span></div>'


def answered(q, a):
    return f'<div class="v-ans">{ic("check", 14)}<span>{q}<br><b>{a}</b></span></div>'


def talk(*rows):
    return f'<div class="v-st">{"".join(rows)}</div>'


def box(placeholder="Message the Lead", ask="", draft="", to=""):
    """The chat's message box; an open question is joined to its top."""
    tx = f'<div class="v-in d">{draft}<span class="cr"></span></div>' if draft else f'<div class="v-in">{placeholder}</div>'
    return (f'<div class="v-box {"foc" if draft else ""}" role="group" aria-label="Message">{ask}{tx}<div class="v-tl">{ib("plus", "Add a file or a picture", size=24)}{to}'
            f'<span class="grow"></span><span class="v-snd">{ib("send", "Send", size=24)}</span></div></div>')


def question(text, options, on=None, later="Later"):
    """options: (answer, what it means, recommended). The question form of the chat, as it is."""
    out = ""
    for i, (a, d, rec) in enumerate(options):
        out += (f'<button class="v-o {"on" if on == i else ""}" role="radio" aria-checked="{"true" if on == i else "false"}"><i></i><span class="v-w">{a}{tag("Recommended", "g") if rec else ""}</span>'
                f'{kbd(str(i + 1))}{f"""<span class="s2">{d}</span>""" if d else ""}</button>')
    return (f'<div class="v-q" role="radiogroup" aria-label="{text}"><h4>{text}</h4>{out}'
            f'<div class="v-a">{btn("Send Answer", "p" if on is not None else "sc", key="⏎", small=True, disabled=False)}<span class="grow"></span>{btn(later, "gh", key="esc", small=True)}</div></div>')


CARD_Q = question("Should I check the card earlier?", [
    ("Yes, when they pick a table", "They find out while there is still time. Their bank shows $20 as held until they confirm.", True),
    ("No, leave it at the end", "Nothing changes. A declined card still costs them ten minutes.", False)])


def nobody(h):
    """No initials and no team names on a screen: the Lead answers for all of it."""
    h = re.sub(r'<span class="avs">(?:<span class="av[^>]*>[^<]*</span>)+</span>', "", h)
    h = re.sub(r'<span class="av(?: [^"]*)?"[^>]*>(?:<svg.*?</svg>|[^<])*</span>', "", h, flags=re.S)
    for a, b in (("Starts when a Builder is free.", "Next, as soon as there is room."), ("A fourth Builder waits for memory", "The next one waits for memory"),
                 ("Candidate A. One check failed, one still running.", "Pay was hidden on a small phone. Being fixed."), ("ordered by the Lead", "in order"),
                 ("Changes a payment rule. The Lead cannot approve that.", "About money, so it is your call.")):
        h = h.replace(a, b)
    return h


# ---------------------------------------------------------------- the one list
def row(key, mk, name, does="", time="", on=None, href=None, need=False, who=""):
    """One conversation in the list: its state mark, its name, what happens in it now, since when."""
    c = "o-r" + (" nd" if need else "") + (" on" if on == key else "")
    cur = ' aria-current="true"' if on == key else ""
    inner = f'{mark(mk)}<span class="n">{name}</span><span class="d">{does}</span><span class="tm">{time}</span>'
    return f'<a class="{c}" href="{H(href)}"{cur}>{inner}</a>' if href else f'<button class="{c}"{cur}>{inner}</button>'


def grp(text, tail=""):
    return f'<div class="o-g"><span>{text}</span><span class="grow"></span>{tail}</div>'


def the_list(on, *, needs=True, t42="Testing", more=True):
    """The same rows on every Table for Two screen. What needs you is first; then the Lead, the tasks, your own chats."""
    out = ""
    if needs:
        out += row("50", "need", "#50 Authorise the card", "asks you", "12 min", on, "OneNeeds", need=True)
    out += row("L", "work", "Lead", "5 tasks, 5 worktrees" if t42 != "Building" else "4 working, 1 waiting", "10:10", on, "OneHome")
    kids = row("42", "work", "#42 Finish mobile checkout", "", t42, on, "OneLive" if t42 == "Building" else "OneResult")
    kids += row("43", "work", "#43 Table plan drag", "", "Building", on, "OneOther")
    kids += row("44", "work", "#44 Payment recovery copy", "", "Building", on)
    kids += row("45", "work", "#45 Menu photos load fast", "", "Testing", on)
    kids += row("46", "ready" if t42 == "Building" else "work", "#46 Phone layout polish", "", "Waiting" if t42 == "Building" else "Building", on)
    out += f'<div class="o-kids" role="group" aria-label="The Lead\'s tasks, each in its own worktree">{kids}</div>'
    if more:
        out += row("chat", "unread", "Why is the date a day off?", "your chat", "09:40", on)
    out += grp("6 finished", '<button class="lk">Show</button>')
    return out


def fold(mk, name, does="", time="", *, needs=True):
    """The list folded: the row you are on, and what needs you. The same form the small window uses."""
    out = (f'<button class="o-r on" aria-haspopup="menu" aria-label="Choose a conversation">{mark(mk)}<span class="n">{name}</span><span class="d">{does}</span>'
           f'<span class="tm">{time}</span>{ic("chev", 12, "color:var(--f2)")}</button>')
    return out + (row("50", "need", "#50 Authorise the card", "asks you", "12 min", "", "OneNeeds", need=True) if needs else "")


def agents(lst_, title, body, *, facts="", people="", foot="", width=400, end=True, tools="", pop="", new=False, folded=False):
    """The one panel. The list is above, the conversation you picked is below. Nothing opens anywhere else."""
    head = (f'<div class="ch"><h2 class="grow"><button class="o-hb" aria-expanded="{"false" if folded else "true"}" title="{"Show the whole list" if folded else "Fold the list to one row"}">Agents{ic("right" if folded else "chev", 12)}</button></h2>{ib("search", "Find a conversation", size=24)}'
            f'{ib("plus", "New: ask the Lead, or chat on your own", size=24, on=new)}{ib("dots", "Automations, usage, limits, skills", size=24)}</div>')
    f = f'<div class="facts" style="padding-bottom:8px">{facts}</div>' if facts else ""
    return (f'<aside class="isl rp" style="width:{width}px;position:relative" aria-label="Agents">{head}<nav class="o-ls" aria-label="Conversations">{lst_}</nav>'
            f'<div class="o-ct"><h3 class="grow">{title}</h3>{tools}</div>{f}{people}<div class="cb {"end" if end else ""}">{body}</div>{foot}{pop}</aside>')


# ---------------------------------------------------------------- the one tab
def one_tab(label, files=(), on=True, live=True, icon="users", stage_=False, href=None):
    """The tab row: the agents' one tab, then the files you opened yourself. on: True, or the name of your file."""
    lv = '<span class="live" title="Working"></span>' if live else ""
    if on is True:
        out = f'<span class="tab on o-one" aria-current="page">{ic(icon, 14, "color:var(--lk)")}<span class="n">{label}</span>{lv}</span>'
    else:
        out = f'<a class="tab o-one" href="{H(href)}" title="What the agents do. It goes on while you are here.">{ic(icon, 14)}<span class="n">{label}</span>{lv}</a>'
    if files:
        out += '<span class="tsep"></span>'
        for name, mod in files:
            d = '<span class="dotm" title="Unsaved changes"></span>' if mod else ic("x", 12)
            out += f'<span class="tab {"cur" if on == name else ""}">{ic("code", 14)}{name}{d}</span>'
    sg = ""
    if stage_:
        t = tabs("work")
        i = t.find('<button class="sg"')
        sg = t[i:t.rfind("</div>")] if i >= 0 else ""
    return f'<div class="tabs" role="tablist">{out}{sg}</div>'


def views(names, on, tail="", up=True, mid=""):
    """The one row under the tab: back to Work, the views of what you picked, and where you are."""
    b = f'<a class="o-bk" href="{H("OneHome")}" title="Back to the board, as you left it (Esc)">{ic("back", 14)}Board</a>' if up else ""
    return f'<div class="o-vb" role="toolbar" aria-label="Views">{b}{seg(names, on, "View")}{mid}<span class="grow"></span>{tail}</div>'


TASK = [("Overview", H("OneResult")), ("Live", H("OneLive")), "Changes", "History"]
WORK = [("Board", H("OneHome")), ("All Live", H("OneAll")), "Plan", "Design", "Browser"]


def wt(name):
    """Whose files these are: the task's own worktree. A label, not a switch."""
    return f'<span class="o-ch" title="These files are in the worktree {name}. Your own checkout stays on main.">{ic("branch", 12)}{name}</span>'


EDIT = f'<button class="btn gh sm" title="Go into this worktree to edit there yourself. The window switches, as it does today.">{ic("pencil", 14) if "pencil" in P else ""}Edit There</button>'

P42 = lambda t="work": place("#42 Finish mobile checkout", "run", on=True) + place("#50 Authorise the card", "need", href=H("OneNeeds")) + place("Lead", "run", href=H("OneHome"))
MINE = [("keyboardInset.ts", True)]
TOOLS = ib("dots", "More about this task", size=24)


def inside(step):
    """The step line as the last row of the one tab, so the frame keeps its size from one pick to the next."""
    step = re.sub(r'<span class="discs".*?</span>(?=<span class="sn">)', ic("spin", 14, "color:var(--ac)"), step, flags=re.S)
    return f'<div class="o-in">{re.sub("Following [A-Z][a-z]+ ?[0-9]?", "What happens now", step)}</div>'


def win(main, right, *, needs=1, on="task", stripe_on=True, **kw):
    """An IDE window whose right stripe holds one button."""
    if "crumbs" not in kw:
        leaf = re.search(r'o-one" aria-current="page">.*?<span class="n">([^<]+)<', main, flags=re.S)
        kw["crumbs"] = [CUR["p"]["slug"]] + ([leaf.group(1)] if leaf else [])
    main = re.sub(r'(<span class="ag[^"]*") data-n="[^"]*"', lambda m: m.group(1).replace('"ag"', '"ag q"'), main)  # the caret has no name on it
    if right:
        kw.pop("places", None)  # the list is in the Agents window; the title bar's control stands in for it when that is closed
    h = app(main, right, right_on=on, needs=needs, **kw)
    old = OLD_STRIPE(on, needs)
    assert h.count(old) == 1, "the stripe changed in kit.py"
    h = h.replace('<span class="cn" style="max-width:220px">', '<span class="cn" style="width:' + ("40px" if kw.get("small") else "164px") + '">')  # one width, so the bar does not move
    return h.replace(old, sbtn("users", "Agents", stripe_on, count=needs if (needs and not stripe_on) else None))


# ---------------------------------------------------------------- screens
def the_map():
    """What there is today and where each of it goes."""
    use(TFT)
    t = lambda *n: "".join(f"<span>{x}</span>" for x in n)
    w = lambda *n: "".join(f'<span class="w2" title="A window at the side">{ic("board", 10, "margin:0 4px -1px 0")}{x}</span>' for x in n)
    r = [
        ("See who works on what", t("Work", "Title bar sessions") + w("Agents", "Team"), "<b>The list</b>. It moves to the title bar when Agents is closed"),
        ("Go from task to task", "".join(["<span>The window moves to another worktree</span>"]), "<b>One click in the list.</b> Only the middle changes"),
        ("See all tasks at once", "<span>Not possible</span>", "<b>All Live</b>, next to the Board"),
        ("Talk to an agent", t("Session", "Swarm") + w("Lead", "Task"), "<b>The conversation</b>. Only the Lead speaks to you"),
        ("Comment on a design", w("Design comments", "Game comments"), "<b>The conversation</b>, with the spot you pointed at"),
        ("Watch it work", t("Step", "Task"), "<b>Live</b>"),
        ("Try what it made", t("Game", "Task: candidate"), "<b>Overview</b>, the first page of a task"),
        ("See what changed", t("Changes", "Compare", "Task: changes"), "<b>Changes</b>"),
        ("Check the proof", t("Task: proof", "Task: history", "Task: links"), "<b>History</b>"),
        ("Plan and design", t("Plan", "Design"), "<b>Plan</b> and <b>Design</b>, next to the Board"),
        ("Start something", t("New Agent Task", "Factory setup"), "<b>The message box</b>: the Lead, or a chat of your own"),
        ("Look after it", t("Automations", "Automation prompt", "Observability", "Usage", "Factory", "Runner"), "<b>More</b> at the top of Agents, shown in the same tab"),
    ]
    g = '<span class="h">You want to</span><span class="h">Today: where that is</span><span class="h"></span><span class="h">With one way</span>'
    for q, old, to in r:
        g += f'<span class="q">{q}</span><span class="o-old">{old}</span><span class="ar">{ic("right", 14)}</span><span class="to">{to}</span>'
    inner = ('<h1 style="font-size:15px;font-weight:600;line-height:22px">Pick on the right. See it in the middle. That is all.</h1>'
             '<p class="m" style="max-width:860px;margin-top:-10px">Today agents have 18 kinds of tab and 6 windows at the side, and one task alone can open six tabs. '
             'With one way there is one window and one tab. Design idea, not built.</p>'
             '<div class="o-3"><div><b>One list</b><span>The Lead, its tasks and your own chats. What needs you is on top.</span></div>'
             '<div><b>One conversation</b><span>Under the list. The Lead speaks for the whole team, and asks you there when it is stuck.</span></div>'
             '<div><b>One tab</b><span>It changes to what you picked. Each task runs in its own worktree, all at the same time. Looking at one never moves your window.</span></div></div>'
             f'<div class="o-map">{g}</div>'
             f'<div class="row s m" style="gap:14px"><span class="o-old"><span>Tab</span></span>opens in the middle<span class="o-old">{w("Window")}</span>opens at the side</div>')
    return sheet(inner, 1440, 820)


def lead_body():
    return talk(
        say(["Morning. Checkout is nearly done. On a small phone the footer sat on top of the Pay button, so I'm moving it up.",
             "The table plan, the card messages, the menu photos and the phone layout are all moving too. After that I'll start on the confirmation email."], "10:02"),
        you("Is anything waiting for me?", "10:09"),
        say(f'One thing, and it\'s about money: <a class="lk" href="{H("OneNeeds")}">should I check the card earlier?</a> Take your time, everything else goes on.', "10:10"))


BOX = "Message the Lead"


def board_main():
    use(TFT)
    fl = '<span class="dot g"></span><span class="o-w">Nothing is stuck</span>'
    return (one_tab("Work", MINE, stage_=True, icon="board")
            + views(WORK, 0, tail=fl + ib("filter", "Filter the board", size=24), up=False)
            + nobody(s_work.narrow(board(s_work.cols()))))


def home(**kw):
    right = agents(the_list("L"), "Lead", lead_body(), foot=box(BOX), tools=btn("Pause", "gh", icon="pause", small=True))
    return win(board_main(), right, on="lead", places=place("Lead", "run", on=True) + place("#50 Authorise the card", "need", href=H("OneNeeds"))
               + place("#42 Finish mobile checkout", "run", href=H("OneResult")), **kw)


def live(**kw):
    """You picked #42 while Builder 1 works. Only the middle changed."""
    use(TFT)
    main = (one_tab("#42 Finish mobile checkout", MINE)
            + views(TASK, 1, mid=chip("CheckoutPage.tsx", "code"), tail=wt("42-mobile-checkout") + EDIT)
            + s_task.code(s_task.CHECKOUT_1026, {11: "add", 23: "add", 24: "add", 25: "add", 26: "add cur", 27: "add", 28: "add"}, first=8)
            + inside(stepline("B1", 6, 9, "Keep Pay above the footer and the keyboard", "Editing CheckoutPage.tsx, line 26", "live")))
    right = agents(the_list("42", t42="Building"), "#42 Finish mobile checkout", talk(
        say("I tried it on a small phone and I couldn't pay. The footer sits right on top of the Pay button.", "10:14", f'<div class="v-pic low">{checkout("A")}</div>'),
        you("Can Pay stay right under the order summary?", "10:16"),
        say("Yes. It goes under the summary, and it moves up when the keyboard opens.", "10:18"),
        now_line("Moving Pay above the footer", "8 min")), tools=TOOLS, foot=box())
    return win(main, right, places=P42(),
               factory="Factory running · 3 building · 1 testing · 1 needs you", **kw)


def other(**kw):
    """You picked #43. Compare with the screen before: the frame, your branch, your file and the list have not moved."""
    use(TFT)
    k = lambda t: f'<span class="k">{t}</span>'
    n = lambda t: f'<span class="nu">{t}</span>'
    src = [(18, k("export function") + " TablePlan({ tables, onMove }: Props) {", ""),
           (19, "  " + k("const") + " [held, setHeld] = useState&lt;Held | " + k("null") + "&gt;(" + k("null") + ")", ""), (20, "", ""),
           (21, "  " + k("function") + " drop(at: Point) {", "add"),
           (22, "    " + k("if") + " (!held) " + k("return"), "add"),
           (23, "    " + k("const") + " spot = snap(at, " + n("40") + ")", "add"),
           (24, "    " + k("if") + " (overlaps(tables, held.id, spot)) " + k("return") + " putBack(held)", "add"),
           (25, "    onMove(held.id, spot)<span class=\"ag q\"></span>", "add cur"),
           (26, "  }", "add"), (27, "", ""), (28, "  " + k("return") + " (", ""),
           (29, "    &lt;div className=" + '<span class="st">"plan"</span>' + " onPointerUp={(e) =&gt; drop(pointIn(e))}&gt;", "mod"),
           (30, "      {tables.map((table) =&gt; (", ""), (31, "        &lt;Table key={table.id} table={table} onHold={setHeld} /&gt;", ""),
           (32, "      ))}", ""), (33, "    &lt;/div&gt;", ""), (34, "  )", ""), (35, "}", "")]
    main = (one_tab("#43 Table plan drag", MINE)
            + views(["Overview", "Live", "Changes", "History"], 1, mid=chip("TablePlan.tsx", "code"), tail=wt("43-table-plan") + EDIT) + editor(src)
            + inside(stepline("B3", 5, 8, "Put a dropped table back if it overlaps another", "Editing TablePlan.tsx, line 25", "live")))
    right = agents(the_list("43", t42="Building"), "#43 Table plan drag", talk(
        you("Let staff drag a table onto the floor plan.", "09:05"),
        say("On it. Tables will snap to a grid so the plan stays tidy.", "09:05"),
        you("What if someone drops one on top of another?", "09:51"),
        say("It goes back to where it was. I'm adding that now.", "09:53"),
        now_line("Putting a table back when it would overlap", "17 min")), tools=TOOLS, foot=box())
    return win(main, right, places=place("#43 Table plan drag", "run", on=True) + place("#50 Authorise the card", "need", href=H("OneNeeds"))
               + place("#42 Finish mobile checkout", "run", href=H("OneLive")), factory="Factory running · 3 building · 1 testing · 1 needs you", **kw)


def tile(mk, no, title, who, body, step, tree, href=None, need=False):
    t = "a" if href else "button"
    h = f' href="{H(href)}"' if href else ""
    return (f'<{t} class="o-t{" nd" if need else ""}"{h} title="Look at {no} here"><span class="h">{mark(mk)}<span class="el grow">{no} {title}</span></span>'
            f'<span class="bd2">{body}</span><span class="f"><span class="el">{step}</span><span class="wt">{tree}</span></span></{t}>')


def all_live(**kw):
    """Every task at work, at the same time, in one place. One Lead, five worktrees, one window."""
    use(TFT)
    k = lambda t: f'<span class="k">{t}</span>'
    s_ = lambda t: f'<span class="st">{t}</span>'
    ag = lambda w: '<span class="ag q"></span>'  # the tile's head already names the person
    ed = lambda rows_: editor(rows_).replace('<div class="ed" role="group" aria-label="Editor">', '<span class="ed" style="display:block">').replace("<div", "<span").replace("</div>", "</span>")
    c43 = ed([(21, k("function") + " drop(at: Point) {", "add"), (22, "  " + k("if") + " (!held) " + k("return"), "add"), (23, "  " + k("const") + " spot = snap(at, 40)", "add"), (24, "  onMove(held.id, spot)" + ag("Builder 3"), "add cur"),
              (25, "}", "add"), (26, "", ""), (27, k("return") + " (", ""), (28, "  &lt;div className=" + s_('"plan"') + "&gt;", ""), (29, "    {tables.map(draw)}", ""), (30, "  &lt;/div&gt;", ""), (31, ")", "")])
    c44 = ed([(6, k("export const") + " declined = {", ""), (7, "  title:", ""), (8, "    " + s_('"Your card was declined"') + ",", "del"), (8, "    " + s_('"That card did not work"') + ",", "add"), (9, "  help:", ""),
              (10, "    " + s_('"Your table is still held."') + ag("Builder 2"), "add cur"), (11, "}", ""), (12, "", ""), (13, k("export const") + " retry =", ""), (14, "  " + s_('"Try another card"'), "")])
    c46 = ed([(12, ".header {", ""), (13, "  padding: 0 12px;", "mod"), (14, "  height: 48px;" + ag("Builder 1"), "mod cur"), (15, "}", ""), (16, "", ""), (17, ".title {", ""), (18, "  font-weight: 600;", ""), (19, "  overflow: hidden;", "add"),
              (20, "  text-overflow: ellipsis;", "add"), (21, "}", "")])
    ms = lambda a, b, c="": f'<span class="o-ms"><span>{a}</span><b class="{c}">{b}</b></span>'
    c45 = '<span class="kvs"><span class="m">Menu page on a slow connection</span>' + ms("First picture", "1.9 s", "ok") + ms("All pictures", "measuring") + ms("Downloaded", "640 KB") + ms("Limit for all pictures", "4.0 s") + "</span>"
    phone = f'<span class="px">{checkout("A")}</span>'.replace("<div", "<span").replace("</div>", "</span>")
    phone = phone.replace('<span class="ph"', '<span style="display:flex" class="ph"')
    ask = ('<span class="kvs"><b class="b">Should I check the card earlier?</b><span class="m">Guests would find out while there is still time. Their bank shows $20 as held until they confirm.</span>'
           '<span class="m">I would. Everything else goes on while you think.</span></span>')
    grid = (tile("work", "#42", "Finish mobile checkout", "T1", phone, "Check 6 of 6: the keyboard opens", ic("branch", 11) + "42-mobile-checkout", "OneResult")
            + tile("work", "#43", "Table plan drag", "B3", c43, "Step 5 of 8: drop a table", ic("branch", 11) + "43-table-plan", "OneOther")
            + tile("work", "#44", "Payment recovery copy", "B2", c44, "Step 3 of 4: the declined message", ic("branch", 11) + "44-recovery-copy")
            + tile("work", "#45", "Menu photos load fast", "T2", c45, "Check 2 of 3: slow connection", ic("branch", 11) + "45-menu-photos")
            + tile("work", "#46", "Phone layout polish", "B1", c46, "Step 1 of 3: the page header", ic("branch", 11) + "46-phone-layout")
            + tile("need", "#50", "Authorise the card", "L", ask, "Waiting 12 min for you", "Nothing changed yet", "OneNeeds", need=True))
    main = one_tab("Work", MINE, stage_=True, icon="board") + views(WORK, 1, tail='<span class="o-w">Click one to look closer</span>', up=False) + f'<div class="o-gr">{grid}</div>'
    right = agents(the_list("L"), "Lead", lead_body(), foot=box(BOX), tools=btn("Pause", "gh", icon="pause", small=True))
    return win(main, right, on="lead", places=place("Lead", "run", on=True) + place("#50 Authorise the card", "need", href=H("OneNeeds"))
               + place("#42 Finish mobile checkout", "run", href=H("OneResult")), **kw)


# ---------------------------------------------------------------- the page of a task
# One page, whatever state the task is in, always in this order: how far it is, what it is, how it stands in a sentence,
# the thing itself, what will work when it is done, and a few facts. No banner, no cards in cards, nobody's name.
def way(at, times, ask=False):
    """How far it is. at: 0 planned, 1 being built, 2 being tried, 3 done."""
    names = [("Planned", "Planned"), ("Building", "Built"), ("Trying it out", "Tried"), ("Done", "Done")]
    out = ""
    for i, (now, was) in enumerate(names):
        if i:
            out += f'<i class="{"d" if i <= at else ""}"></i>'
        done = i < at or at == 3
        if ask and i == at:
            out += f'<span class="as">{ic("warn", 14)}Waits for you<u>{times[i]}</u></span>'
        elif done:
            out += f'<span class="dn">{ic("check", 14)}{was}<u>{times[i]}</u></span>'
        elif i == at:
            out += f'<span class="nw">{ic("spin", 14) if at else ic("clock", 14)}{now}<u>{times[i]}</u></span>'
        else:
            out += f'<span><span class="o"></span>{now}</span>'
    return f'<div class="t-w" role="img" aria-label="How far it is">{out}</div>'


def works(rows_):
    """What will be true when it is done. p: works, f: does not yet, r: being tried, n: not tried."""
    m = {"p": ic("check", 14), "f": ic("x", 14), "r": ic("spin", 14, "color:var(--ac)"), "n": "<i></i>"}
    return '<div class="t-l">' + "".join(f'<div class="{dict(p="t-ok", f="t-no").get(k, k)}">{m[k]}<span>{t}{f"<small>{d}</small>" if d else ""}</span></div>' for k, t, d in rows_) + "</div>"


def facts_(*rows_):
    return '<div class="t-f">' + "".join(f"<div><span>{a}</span><b>{b}</b></div>" for a, b in rows_) + "</div>"


def page(no, title, line, track, thing, left, right, acts=""):
    return (f'<div class="t-p"><article class="t-c">{track}<header class="t-h"><h1>{title} <span>#{no}</span></h1>{f"""<span class="t-act">{acts}</span>""" if acts else ""}<p>{line}</p></header>{thing}'
            f'<div class="t-2"><section>{left}</section><section>{right}</section></div></article></div>')


ASK42 = ["The order summary shows the items, the total and the time", "You can see and press Pay on a small phone", "A declined card says so, and the table stays yours",
         "Trying again after a decline charges only once", "You can fill in everything with the keyboard", "Nothing jumps when the phone's keyboard opens"]


def result(**kw):
    """Opening a task that is on its way."""
    use(TFT)
    st = ["p", "f", "p", "p", "p", "r"]
    rows_ = [(k, t, "The footer covers it. I'm moving it up." if k == "f" else "") for k, t in zip(st, ASK42)]
    thing = f'<div class="t-s"><div class="zz">{checkout("A")}</div><span class="t-cap">On a small phone, 11 minutes ago</span></div>'
    main = (one_tab("#42 Finish mobile checkout", MINE) + views(TASK, 0, tail=wt("42-mobile-checkout") + EDIT)
            + page(42, "Finish mobile checkout", "Nearly there. You can't press Pay on a small phone yet, so I'm moving it up.",
                   way(2, ["08:55", "09:59", "11 min", ""]), thing,
                   "<h2>When this is done <u>4 of 6 work</u></h2>" + works(rows_),
                   "<h2>About it</h2>" + facts_(("Size", size("Medium")), ("Priority", prio("High")), ("Changed so far", '<button class="lk">5 files</button>'), ("Not part of it", "Saving a card")),
                   btn("Play the Recording", "sc", icon="film", small=True) + btn("Try It Yourself", "p", icon="play", small=True)))
    right = agents(the_list("42"), "#42 Finish mobile checkout", talk(
        say("It's built. I'm trying it on a small phone now.", "09:59"),
        you("Does Pay work?", "10:09"),
        say("Not on a small phone yet: the footer covers it. Everything else I tried is fine. One more to go, then I'll fix it.", "10:09"),
        now_line("Trying it with the keyboard open", "3 min")), tools=TOOLS, foot=box())
    return win(main, right, places=P42(), **kw)


def done(**kw):
    """Opening a task that is finished: the thing first."""
    use(TFT)
    thing = f'<div class="t-s"><div class="zz">{checkout("B")}</div><span class="t-cap">On a small phone, from Version 7</span></div>'
    main = (one_tab("#42 Finish mobile checkout", MINE, live=False) + views(["Overview", "Changes", "History"], 0)
            + page(42, "Finish mobile checkout", "You can pay on a small phone now. It is in Version 7.",
                   way(3, ["08:55", "10:41", "10:56", "10:58"]), thing,
                   "<h2>What works now <u>all 6, tried on a small phone</u></h2>" + works([("p", t, "") for t in ASK42]),
                   "<h2>About it</h2>" + facts_(("Version", "7"), ("Took", "2 h 3 min"), ("Cost", "$4.20"), ("Changed", '<button class="lk">6 files</button>'), ("Makes room for", '<button class="lk">#47 Email confirmation</button>')),
                   btn("Compare with Before", "sc", small=True) + btn("Try It Yourself", "p", icon="play", small=True)))
    ls = the_list("", t42="Testing").replace("6 finished", "7 finished").replace("5 tasks, 5 worktrees", "4 tasks, 4 worktrees")
    ls = re.sub(r'<a class="o-r"[^>]*><[^>]*>(?:(?!</a>).)*?#42 Finish mobile checkout.*?</a>', "", ls, count=1, flags=re.S)
    ls = ls.replace('<div class="o-g">', row("42", "unread", "#42 Finish mobile checkout", "", "Version 7", "42") + '<div class="o-g">')
    right = agents(ls, "#42 Finish mobile checkout", talk(
        say("Pay sits above the footer now. I tried it again on a small phone, with the keyboard open and with a declined card.", "10:56"),
        say("It's in. You have it in Version 7.", "10:58")), tools=TOOLS, foot=box())
    return win(main, right, places=place("#42 Finish mobile checkout", "", on=True) + place("Lead", "run", href=H("OneHome")), **kw)


def planned(**kw):
    """Opening a task that has not started: what you will get, and the three things you can still do."""
    use(TFT)
    mail = ('<div style="width:380px;background:var(--is);border-radius:10px 10px 0 0;box-shadow:0 0 0 1px var(--ce);padding:18px 20px;display:flex;flex-direction:column;gap:9px;font-size:13px;line-height:19px;zoom:1">'
            '<span class="m s">From Table for Two</span><b style="font-size:15px;font-weight:600">Your table is booked</b><span>Saturday 9 January, 19:30, for 2 at the window.</span>'
            '<span>Your $20.00 deposit comes off the bill.</span><span class="row g6" style="padding-top:4px">' + btn("Add to Calendar", "sc", small=True) + btn("Change the Booking", "gh", small=True)
            + '</span><span class="m s" style="padding-top:8px">Questions? Call 555 0142</span></div>')
    thing = (f'<div class="t-s low" style="padding-bottom:0;height:290px">{mail}<span class="t-cap">The design you agreed to</span></div>')
    acts = btn("Not Now", "gh", small=True) + btn("Change It", "sc", small=True)
    main = (one_tab("#47 Email confirmation", MINE, live=False) + views(["Overview", "History"], 0)
            + page(47, "Email confirmation", "I start this as soon as there is room. It is the next one.",
                   way(0, ["next"]), thing,
                   "<h2>When this is done</h2>" + works([("n", t, "") for t in ["You get an email within a minute of booking", "It has the date, the table and the deposit", "Changing the booking works from the email", "It reads well on a phone"]]),
                   "<h2>About it</h2>" + facts_(("Size", size("Medium")), ("Priority", "Normal"), ("Needs first", '<button class="lk">#41 Booking form</button>'), ("Not part of it", "Reminders")), acts))
    right = agents(the_list("47").replace('<div class="o-g">', row("47", "ready", "#47 Email confirmation", "", "Next", "47") + '<div class="o-g">'), "#47 Email confirmation", talk(
        you("Send people an email when they book.", "Yesterday"),
        say("I've planned it. One email with the date, the table and the deposit. I left reminders out for now, tell me if you want them.", "Yesterday")), tools=TOOLS, foot=box())
    return win(main, right, places=place("#47 Email confirmation", "", on=True) + place("Lead", "run", href=H("OneHome")), **kw)


def needs(**kw):
    """The one amber row. The question is in the conversation; the same page shows what each answer means."""
    use(TFT)
    thing = ('<div class="t-s t-ask"><div class="t-q"><b class="m">Today</b><span class="big">Checked at the very end</span><span>The table is theirs for ten minutes. The card is checked when they confirm.</span>'
             '<span class="m">If it is declined then, they have lost the ten minutes.</span></div>'
             '<div class="t-q"><b class="m">With this change</b><span class="big">Checked when they pick a table</span><span>The bank sets $20 aside first. Then the table is theirs.</span>'
             '<span class="m">If they never confirm, the $20 is let go after ten minutes. Nothing is charged.</span></div></div>')
    main = (one_tab("#50 Authorise the card", MINE, live=False) + views(["Overview", "Changes", "History"], 0, tail=chip("Nothing has been changed yet", "info"))
            + page(50, "Authorise the card when the table is held", "This one is about money, so it's your call. I would check the card earlier.",
                   way(1, ["09:20", "12 min", "", ""], ask=True), thing,
                   "<h2>When this is done</h2>" + works([("n", t, "") for t in ["A declined card is found before the table is held", "The $20 is let go after ten minutes without a booking", "Nobody is charged twice"]]),
                   "<h2>What else it touches</h2>" + '<div class="t-f"><div><button class="lk">#44 Payment recovery copy</button></div><div><button class="lk">#47 Email confirmation</button></div><div><button class="lk">See the proposed change</button><b class="m">1 file</b></div></div>'))
    right = agents(the_list("50"), "#50 Authorise the card when the table is held", talk(
        say("I'm stuck on one thing, and it's about money, so it's your call. If a card is declined today, the guest has already lost ten minutes. "
            "Everything else goes on while you think.", "09:58")), foot=box("Or tell me what you want instead", CARD_Q))
    return win(main, right, places=place("#50 Authorise the card", "need", on=True) + place("#42 Finish mobile checkout", "run", href=H("OneResult")) + place("Lead", "run", href=H("OneHome")), **kw)


def own_file(**kw):
    """You are in your own file. The agents' tab goes on beside it and nothing moves by itself."""
    use(TFT)
    k = lambda t: f'<span class="k">{t}</span>'
    src = [(1, '<span class="cm">// How far the keyboard covers the page, in pixels.</span>', ""),
           (2, k("export function") + " useKeyboardInset() {", ""),
           (3, "  " + k("const") + " [inset, setInset] = useState({ bottom: " + '<span class="nu">0</span>' + " })", ""),
           (4, "", ""),
           (5, "  useEffect(() => {", ""),
           (6, "    " + k("const") + " view = window.visualViewport", ""),
           (7, "    " + k("if") + " (!view) " + k("return") + '<span class="crt"></span>', "cur"),
           (8, "    " + k("const") + " read = () =>", ""),
           (9, "      setInset({ bottom: window.innerHeight - view.height })", "mod"),
           (10, '    view.addEventListener(<span class="st">"resize"</span>, read)', ""),
           (11, '    ' + k("return") + ' () => view.removeEventListener(<span class="st">"resize"</span>, read)', ""),
           (12, "  }, [])", ""), (13, "", ""), (14, "  " + k("return") + " inset", ""), (15, "}", "")]
    main = one_tab("Work", MINE, on="keyboardInset.ts", href="OneHome", icon="board") + editor(src)
    right = agents(fold("unread", "Why is the date a day off?", "", "1 of 8"), "Why is the date a day off?",
                   talk(you("Why does the booking show the day before in New York?", "09:38"), f'<div class="v-now">{ic("right", 12)}Read 3 files</div>',
                        say("The date is kept as midnight in London. In New York that is still the evening before. Keep the day as text, "
                            "or read it in the restaurant's own time zone. I would do the second.", "09:40")),
                   foot=box("Message Claude"), folded=True)
    return win(main, right, places=place("Why is the date a day off?", "", on=True) + place("#50 Authorise the card", "need", href=H("OneNeeds"))
               + place("#42 Finish mobile checkout", "run", href=H("OneLive")), crumbs=["src", "layout", "keyboardInset.ts"], **kw)


def wide(**kw):
    """The Agents window is closed for room. The title bar's session control stands in for it: the same list, one click away."""
    use(TFT)
    main = (one_tab("#42 Finish mobile checkout", MINE)
            + views(TASK, 1, mid=chip("CheckoutPage.tsx", "code"), tail=wt("42-mobile-checkout") + EDIT)
            + s_task.code(s_task.CHECKOUT_1026, {11: "add", 23: "add", 24: "add", 25: "add", 26: "add cur", 27: "add", 28: "add"}, first=8)
            + inside(stepline("B1", 6, 9, "Keep Pay above the footer and the keyboard", "Editing CheckoutPage.tsx, line 26", "live")))
    menu = f'<nav class="pop o-menu" aria-label="Conversations"><div class="o-ls">{the_list("42", t42="Building")}</div></nav>'
    return win(main, "", places=P42(), stripe_on=False, overlay=menu, factory="Factory running · 3 building · 1 testing · 1 needs you", **kw)


def new(**kw):
    """Starting anything: one box, and who gets it. No separate page for a new task."""
    def r(a, name, line, cur=False):
        return (f'<button class="rmi {"cur" if cur else ""}" role="menuitemradio" aria-checked="{"true" if cur else "false"}">{a}'
                f'<span class="col grow"><b>{name}</b><span class="m el">{line}</span></span>{ic("check", 14) if cur else ""}</button>')
    c = '<span class="av s" role="img" aria-label="Claude">C</span>'
    pop = ('<div class="pop o-to" role="menu" aria-label="Who gets this message"><span class="ph2">Who gets this</span>'
           + r(av("L", True), "Lead", "Plans it and gets it done", True)
           + '<span class="ph2 rmh">On your own</span>'
           + r(c, "Claude, in your own files", "A chat of yours. It is not on the board.")
           + r(c, "Claude, in a copy of the project", "Works beside you in a worktree of its own")
           + "</div>")
    cmp_ = box(draft="Guests should be able to add a note for the kitchen", to=f'<button class="btn gh sm" aria-label="Who gets this message">Lead{ic("chev", 12)}</button>')
    right = agents(the_list(""), "New", "", foot=cmp_, end=False, pop=pop, new=True)
    return win(board_main(), right, on="lead", places=place("Lead", "run", on=True) + place("#50 Authorise the card", "need", href=H("OneNeeds")), **kw)


def on_game(**kw):
    """A game: the same list, the same tab. Play runs the game."""
    use(COIN)
    ls = (row("L", "work", "Lead", "2 tasks, 2 worktrees", "14:17", "7") + '<div class="o-kids">' + row("7", "work", "#7 Score 10 per coin", "", "Testing", "7")
          + row("9", "work", "#9 Moving platform", "", "Building", "7") + "</div>" + grp("4 finished", '<button class="lk">Show</button>'))
    main = (one_tab("#7 Score 10 per coin")
            + views(["Overview", "Live", "Play", "Changes", "History"], 2, mid='<span class="b">Playing it now: collecting coins</span>',
                    tail=btn("Play It Yourself", "p", icon="play", small=True))
            + stage(s_coin.game("Score 10", 1, extra=s_coin.label("+10", "28%", "44%")), dark=True))
    right = agents(ls, "#7 Score 10 per coin", talk(
        you("Make every coin worth 10.", "14:02"), say("Done. The first coin gave 10. I'm playing on to collect the other two.", "14:17"),
        now_line("Collecting the last two coins", "1 min")), tools=TOOLS, foot=box("Message the Lead, or pause and point at it"))
    h = win(main, right, needs=0, places=place("#7 Score 10 per coin", "run", on=True) + place("#9 Moving platform", "run") + place("Lead", "run"),
            factory="Factory running · 1 building · 1 testing", res=s_coin.res(2), **kw)
    use(TFT)
    return h


def small(**kw):
    """900 by 600: the list folds to the row you picked, and what needs you stays beside it."""
    use(TFT)
    ls = fold("work", "#42 Finish mobile checkout", "", "1 of 8")
    main = (one_tab("#42 Finish mobile checkout", MINE) + views(["Overview", "Live", "Changes", "History"], 1, tail=wt("42"))
            + s_task.code(s_task.CHECKOUT_1026, {11: "add", 23: "add", 24: "add", 25: "add", 26: "add cur", 27: "add", 28: "add"}, first=8))
    th = talk(you("Can Pay stay right under the order summary?", "10:16"), say("Yes. It goes under the summary, and it moves up when the keyboard opens.", "10:18"),
              now_line("Moving Pay above the footer", "8 min"))
    right = agents(ls, "#42", th, foot=box(), width=310, folded=True)
    return win(main, right, places=P42(), small=True,
               factory="Factory running · 3 building · 1 testing · 1 needs you", **kw)


def voice():
    """How the Lead talks to you. Four moments, each in the chat OpenIDEA already has."""
    use(TFT)
    col = lambda t, d, rows_, foot: f'<section><h2>{t}</h2><p>{d}</p><div class="v-c">{talk(*rows_)}{foot}</div></section>'
    c = (col("Something went wrong", "It tells you what happened and what it does about it. You need to do nothing.", [
            you("How is checkout going?", "10:13"),
            say("Nearly there. On a small phone the footer sits on top of the Pay button, so nobody could pay.", "10:14", f'<div class="v-pic low">{checkout("A")}</div>'),
            now_line("Moving Pay above the footer", "8 min")], box())
         + col("It is stuck and needs you", "One question at a time, with the answers right there. The rest goes on.", [
            say("I'm stuck on one thing, and it's about money, so it's your call. If a card is declined today, the guest has already lost ten minutes.", "09:58")],
            box("Or tell me what you want instead", CARD_Q))
         + col("You ask back, then decide", "Say it your own way, or pick an answer. Your answer stays in the chat.", [
            you("What if they never confirm?", "10:12"),
            say("Their bank lets the $20 go after ten minutes. Nothing is charged.", "10:12"),
            answered("Should I check the card earlier?", "Yes, when they pick a table"),
            say("Good. I'll do that, and I'll make sure the ten minutes really work.", "10:13"),
            now_line("Checking the card first", "1 min")], box())
         + col("It is ready", "It shows the result and says what it tried. Trying it is one click.", [
            say("You can pay on a small phone now. I also tried it with the keyboard open and with a declined card.", "10:58",
                f'<div class="v-pic low sm">{checkout("B")}</div><div class="row g6">{btn("Try It", "sc", icon="play", small=True)}{btn("See What Changed", "gh", small=True)}</div>')],
            box("Message the Lead", question("Shall I put it live?", [("Yes, put it live", "", True), ("Not yet", "", False)]))))
    rows_ = [("Candidate A, check 2 failed at 375 px. Expected: Pay fully visible. Seen: fixed footer, 54 px, covers Pay.", "On a small phone the footer covers the Pay button. I'm moving it up."),
             ("Request to edit src/payments/rules/hold.ts. Protected path. Passed on to the owner.", "This one is about money, so it's your call."),
             ("Handed over candidate B. Picked up 10:31, queued 2 min behind #46.", "Nothing. It is only the team passing work along.")]
    g = '<span class="h">What the team writes to each other</span><span class="h"></span><span class="h">What you hear</span>'
    for a, b in rows_:
        g += f'<span class="o">{a}</span><span class="ar">{ic("right", 14)}</span><span class="n">{b}</span>'
    inner = ('<h1 style="font-size:15px;font-weight:600;line-height:22px">Only the Lead speaks to you</h1>'
             '<p class="m" style="max-width:900px;margin-top:-10px">The same chat as your other agents in OpenIDEA, with one voice in it. It says "I", in plain words: what happened, what it does now, and what it needs from you. '
             'What the team says to each other is kept in History, folded away. Design idea, not built.</p>'
             f'<div class="v-4">{c}</div><div class="v-map">{g}</div>')
    return sheet(inner, 1440, 890)


SCREENS = [
    S("OneMap", "One way for agents: what there is today, and where it goes", the_map(), "one", h=820),
    S("OneVoice", "Only the Lead speaks to you: one voice, in the chat OpenIDEA already has", voice(), "one", h=890),
    S("OneHome", "1. Home: the board, and one Lead with all its tasks in one list", home(), "one"),
    S("OneAll", "2. All Live: every task at work at the same time, each in its own worktree", all_live(), "one"),
    S("OneLive", "3. Pick #42: only the middle changes", live(), "one"),
    S("OneOther", "4. Pick #43: the same window, nothing else moved", other(), "one"),
    S("OneResult", "5. Open a task: one page that says how it stands. Board, top left, takes you back", result(), "one"),
    S("OneNeeds", "6. The same page when something needs you", needs(), "one"),
    S("OneDone", "The same page when the task is done", done(), "one"),
    S("OnePlanned", "The same page before it starts", planned(), "one"),
    S("OneOwn", "7. You in your own file, with the list folded to one row", own_file(), "one"),
    S("OneWide", "8. Agents closed: the title bar control holds the same list", wide(), "one"),
    S("OneNew", "9. Start anything: tell the Lead, or open a chat of your own", new(), "one"),
    S("OneGame", "10. A game: the same list and tab", on_game(), "one"),
    S("OneDark", "The same in the dark theme", all_live(theme="dark"), "one"),
    S("OneSmall", "The same in a 900 × 600 window", small(), "one", w=900, h=600),
]
