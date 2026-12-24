/** The name of a new project's folder, from the sentence that says what to build. */

const MOST = 40;
const MOST_WORDS = 3;

const words = (text: string) => new Set(text.split(/\s+/).filter(Boolean));

/** Words that don't say what it is. */
const FILLERS = words(`
  a an the this that these those it its is are be been being was were i im id me my we our us you your he she they
  them their his her who whom whose which what where when why how there here
  and or but so if then than as at by for from in into of off on onto out over per to up via with within without about
  around between through under while also just only really very quite some any all each every both more most many much
  few several one two other another own same such etc not no yes
  want wants wanted need needs needed like would could should can cannot may might must will shall do does did done
  have has had get gets got let lets go goes please hello hi hey thanks help helps
  make makes made making build builds building built create creates creating created write writing written develop
  design code coding implement generate give show shows use uses used using work works working run runs
  simple simply basic new small little tiny big large great good nice cool awesome beautiful pretty modern clean easy
  easily quick quickly fast minimal lightweight full complete whole fully functional custom personal
  style styled styles kind sort type inspired similar based something anything thing things stuff
  app apps application applications program software project projects system solution platform
  people person user users someone somebody everyone
`);

/** They say what it is, but not which: "a game about cats" is `cats-game`. */
const GENERIC = words("game games site website webpage page tool service server api library bot cli script plugin");

/** What follows says what it is like, not what it is. */
const LIKENESS = /\b(?:in the style of|styled after|style of|inspired by|similar to|based on|looks like|like)\b/;

/** What a description in Chinese most often names; the longest one that fits is taken. */
const CHINESE: Record<string, string> = {
  平台跳跃: "platformer",
  横版过关: "platformer",
  俄罗斯方块: "tetris",
  贪吃蛇: "snake",
  扫雷: "minesweeper",
  五子棋: "gomoku",
  象棋: "chess",
  围棋: "go-board",
  数独: "sudoku",
  迷宫: "maze",
  赛车: "racing",
  射击: "shooter",
  解谜: "puzzle",
  拼图: "puzzle",
  塔防: "tower-defense",
  卡牌: "card",
  游戏: "game",
  网站: "site",
  网页: "page",
  网店: "shop",
  商店: "shop",
  商城: "shop",
  餐厅: "restaurant",
  餐馆: "restaurant",
  咖啡: "coffee",
  菜单: "menu",
  预订: "booking",
  预约: "booking",
  订单: "orders",
  库存: "inventory",
  博客: "blog",
  论坛: "forum",
  聊天: "chat",
  笔记: "notes",
  日记: "diary",
  待办: "todo",
  任务: "tasks",
  日历: "calendar",
  天气: "weather",
  音乐: "music",
  视频: "video",
  照片: "photo",
  图片: "image",
  新闻: "news",
  食谱: "recipe",
  记账: "expenses",
  账单: "bills",
  支付: "payment",
  地图: "map",
  旅行: "travel",
  健身: "fitness",
  学习: "learning",
  单词: "vocabulary",
  考试: "exam",
  翻译: "translator",
  计算器: "calculator",
  计时器: "timer",
  搜索: "search",
  邮件: "mail",
  文件: "files",
  数据: "data",
  仪表盘: "dashboard",
  机器人: "bot",
  命令行: "cli",
  工具: "tool",
  服务: "service",
};
const LONGEST = Math.max(...Object.keys(CHINESE).map((w) => w.length));

/** Letters that have no plain one below their accent. */
const LETTERS: Record<string, string> = { ß: "ss", æ: "ae", œ: "oe", ø: "o", đ: "d", ð: "d", ł: "l", þ: "th", ı: "i" };

const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[ßæœøđðłþı]/g, (c) => LETTERS[c] ?? "")
    .replace(/['’]s\b/g, "")
    .replace(/['’]/g, "");

function chinese(run: string): string[] {
  const out: string[] = [];
  for (let at = 0; at < run.length;) {
    let size = Math.min(LONGEST, run.length - at);
    while (size > 0 && !(run.slice(at, at + size) in CHINESE)) size--;
    if (size) out.push(CHINESE[run.slice(at, at + size)]!);
    at += size || 1;
  }
  return out;
}

/** A word in Latin letters, or with a digit in it ("2d"); a number alone only when it is a name ("2048"). */
const says = (word: string) =>
  word.length > 1 &&
  !FILLERS.has(word) &&
  (/[a-z]/.test(word) || word.length === 4) &&
  !/^\d+(?:st|nd|rd|th)$/.test(word);

function keyWords(text: string): string[] {
  const all = (text.match(/\p{Script=Han}+|[\p{L}\p{N}]+/gu) ?? []).flatMap((part) =>
    /^\p{Script=Han}/u.test(part) ? chinese(part) : /^[a-z0-9]+$/.test(part) && says(part) ? [part] : [],
  );
  return [...new Set(all)];
}

/** The key words of a clause, without what it is only compared with, unless that is all it says. */
function wordsOf(clause: string): string[] {
  const like = LIKENESS.exec(clause);
  if (!like) return keyWords(clause);
  const before = keyWords(clause.slice(0, like.index));
  return before.length ? before : keyWords(clause.slice(like.index + like[0].length));
}

/** What a kind adds to a single word, and its name when the sentence gives none. */
const KINDS: Record<string, [added: string, alone: string]> = {
  web: ["app", "web-app"],
  library: ["tool", "tool"],
};

/** Names Windows keeps for itself. */
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)$/;

/**
 * "A simple platformer in the style of the old ones", a game → `platformer-game`. Lower-case ASCII in two or three
 * words, at most 40 characters and never empty. `kind` is a kind's id.
 */
export function folderName(idea: string, kind: string | null): string {
  const slug =
    kind
      ?.toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, MOST) ?? "";
  const [added, alone] = KINDS[slug] ?? [slug, slug];
  const clauses = plain(idea)
    .split(/[.!?;:,]+(?=\s|$)|[。！？；：，、\n]+/)
    .map(wordsOf)
    .filter((w) => w.length);
  // A clause that names more than "a game" comes first.
  let key = clauses.find((c) => c.some((w) => !GENERIC.has(w))) ?? clauses[0] ?? [];
  if (GENERIC.has(key[0] ?? "") && key.length > 1) key = [...key.slice(1, MOST_WORDS), key[0]!];
  key = key.slice(0, MOST_WORDS);
  if (key.length === 1 && added && key[0] !== added) key.push(added);
  let name = "";
  for (const word of key) {
    const longer = name ? `${name}-${word}` : word.slice(0, MOST);
    if (longer.length <= MOST) name = longer;
  }
  if (RESERVED.test(name)) name += "-project";
  return name || alone || "factory-project";
}

/** The `n`th name for the same folder: `platformer-game`, `platformer-game-2`. */
export function numbered(name: string, n: number): string {
  if (n < 2) return name;
  const end = `-${n}`;
  return name.slice(0, MOST - end.length).replace(/-+$/, "") + end;
}
