const number = new Intl.NumberFormat("en-US");
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2, minimumFractionDigits: 0 });
function compact(value) {
  const unit = value >= 1e9 ? [1e9, "B"] : value >= 1e6 ? [1e6, "M"] : value >= 1e3 ? [1e3, "K"] : null;
  return unit ? (value / unit[0]).toFixed(1) + unit[1] : number.format(value);
}
const pageSize = 20;
const mobile = matchMedia("(max-width: 670px)");

const cards = document.querySelector("#cards");
const template = document.querySelector("#card");
const search = document.querySelector("#search");
const sorts = [...document.querySelectorAll("[data-sort]")];
const counter = document.querySelector("#results-count");
const empty = document.querySelector("#empty");
const categoryGroup = document.querySelector("#categories");
const pagination = document.querySelector("#pagination");
const previous = document.querySelector("#prev-page");
const next = document.querySelector("#next-page");
const pageLabel = document.querySelector("#page-label");
let entries = [];
let categories = [];
let order = "views";
let market = "US";
const groups = {
  "手机与数码": ["phone-case", "mobile", "local-case", "local-bank", "power", "tablet", "audio"],
  "美妆个护": ["oral", "care", "beauty"],
  "汽车与摩托车": ["car-interior", "car-electronics"],
  "箱包": ["bag-accessories", "bag"],
  "时尚配件": ["fashion"],
};
const usCategories = [
  "手机与数码", "美妆个护", "女装与女士内衣", "男装与男士内衣", "居家日用", "时尚配件",
  "穆斯林时尚", "箱包", "鞋靴", "母婴用品", "厨房用品", "运动与户外", "食品饮料",
  "电脑办公", "玩具和爱好", "儿童时尚", "汽车与摩托车", "宠物用品", "家电",
  "家纺布艺", "家装建材", "五金工具", "图书&杂志&音频", "保健", "珠宝与衍生品",
  "家具", "收藏品", "虚拟商品", "二手", "其他", "票务与代金劵",
];
const selected = (id) => document.querySelector("#" + id).value;
const marketRows = () => entries.filter((row) => (row.region || "US") === market);

// Compare like markets. A new observation must be present for any growth label.
function classifyVideos(rows, date) {
  const days = (end, start) => (Date.parse(end) - Date.parse(start)) / 86400000;
  for (const region of ["US", "JP"]) {
    const group = rows.filter(r => r.region === region);
    const percentile = (values, p) => {
      const sorted = values.filter(Number.isFinite).sort((a,b) => a-b);
      return sorted[Math.ceil(sorted.length * p)-1] ?? Infinity;
    };
    const cutoff = key => percentile(group.map(r => r[key]), .9);
    const sales = cutoff("sales"), gmv = cutoff("gmv");
    const eligible = r => r.views >= 1000 && r.sales >= 5;
    const rate = r => r.sales / r.views;
    const conversion = percentile(group.filter(eligible).map(rate), .9);
    const daily = r => r.views / Math.max(1, days(r.observedDate, r.publishedDate));
    const speed = percentile(group.filter(r => r.views > 0 && days(r.observedDate,r.publishedDate) >= 1).map(daily), .9);
    const delta = (r, key) => {
      const prev = r.previousMetrics;
      if (r.observedDate !== date || !prev || days(date,prev.date) !== 1 ||
          !Number.isFinite(prev[key]) || !Number.isFinite(r[key])) return null;
      return r[key] - prev[key];
    };
    const gains = group.map(r => delta(r,"views")).filter(v => v > 0);
    const growth = Math.max(1000, percentile(gains,.8));
    for (const r of group) {
      const age = days(date,r.publishedDate);
      const gain = delta(r,"views");
      r.types = [];
      if (age >= 1 && age <= 2 && r.observedDate === date && daily(r) >= speed) r.types.push("new");
      if (gain >= growth) r.types.push("growth");
      if ((r.sales > 0 && r.sales >= sales) || (r.gmv > 0 && r.gmv >= gmv)) r.types.push("commerce");
      if (eligible(r) && rate(r) >= conversion) r.types.push("conversion");
      if (age >= 14 && (gain >= 1000 || delta(r,"sales") >= 3)) r.types.push("evergreen");
    }
  }
}

const typeNotes = {
  new: "新晋爆款 · 近两个完整自然日发布，按发布天数估算的日均播放进入本站前 10%。",
  growth: "持续增长 · 连续两天都有采样，新增播放至少 1,000，且位于本站正增长样本前 20%。",
  commerce: "带货爆款 · 累计销量或 GMV 进入本站前 10%，按最近一次采样统计。",
  conversion: "高转化视频 · 至少 1,000 播放、5 件销量，销量与播放量之比进入本站合格样本前 10%。仅供估算。",
  evergreen: "长青爆款 · 发布满 14 天，连续两天采样新增至少 1,000 播放或 3 件销量。"
};
let scope, localNote;
function matchesFilters(row) {
  if (scope && scope.value !== "all" && (scope.value === "local") !== !!row.local) return false;
  const type = selected("type-filter");
  if (type !== "all" && !row.types.includes(type)) return false;
  const duration = selected("duration-filter");
  if (duration !== "all") {
    if (!Number.isFinite(row.duration)) return false;
    const band = row.duration <= 30 ? "short" : row.duration <= 60 ? "medium" : "long";
    if (band !== duration) return false;
  }
  const minimum = Number(selected("view-filter"));
  if (minimum && !(row.views >= minimum)) return false;
  const promotion = selected("promotion-filter");
  if (promotion !== "all" && String(row.isAd) !== promotion) return false;
  const source = selected("source-filter");
  if (source !== "all" && String(row.isAI) !== source) return false;
  const from = selected("date-from"), through = selected("date-through");
  return !(from && (!row.publishedDate || row.publishedDate < from)
    || through && (!row.publishedDate || row.publishedDate > through));
}
let page = 1;

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return null;
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function addMetric(card, field, value) {
  const node = card.querySelector(`.${field}`);
  if (!Number.isFinite(value)) {
    node.textContent = "—";
    return;
  }
  const isMoney = field === "gmv" && market === "US";
  const exact = (isMoney ? money : number).format(value);
  node.textContent = isMoney && value < 1000 ? exact : (isMoney ? "$" : "") + compact(value);
  node.title = exact;
  node.setAttribute("aria-label", exact);
}

// Read only the visible cards from this browser's optional thumbnail store.
let thumbnailDB;
async function showLocalCover(id, image, fallback) {
  try {
    thumbnailDB ??= new Promise((resolve, reject) => {
      const open = indexedDB.open("us-trend-board.thumbs.v1", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("jpg");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const db = await thumbnailDB;
    const request = db.transaction("jpg").objectStore("jpg").get(id);
    request.onsuccess = () => {
      const src = request.result;
      if (!image.isConnected || typeof src !== "string" || !src.startsWith("data:image/jpeg;base64,")) return;
      image.onload = () => { image.hidden = false; fallback.hidden = true; };
      image.src = src;
    };
  } catch { /* Keep the original link when local storage is unavailable. */ }
}

function makeCard(row, position) {
  const card = template.content.firstElementChild.cloneNode(true);
  card.dataset.rank = row.rank;
  const cover = card.querySelector(".cover");
  cover.href = row.url;
  cover.setAttribute("aria-label", `查看 ${row.author} 的 TikTok 原视频`);
  const image = card.querySelector("img");
  const fallback = card.querySelector(".thumb-fallback");
  const showFallback = () => {
    image.hidden = true;
    fallback.hidden = false;
  };
  if (row.cover) {
    image.addEventListener("error", showFallback, { once: true });
    if (position >= 5) image.loading = "lazy";
    image.src = `covers/${row.cover}`;
    image.hidden = false;
  } else {
    showFallback();
  }
  card.querySelector(".rank").textContent = `#${row.rank}`;
  card.querySelector(".rank").title = "全部作品中的播放量排名";
  if (row.local) {
    const rank = card.querySelector(".rank");
    rank.textContent = "本机 · 7天";
    rank.title = "近 7 天榜单快照 · " + row.observedDate;
    fallback.textContent = "在 TikTok 查看原片 ↗";
    showLocalCover(row.id, image, fallback);
    const stats = document.createElement("p");
    stats.className = "creator";
    stats.style.lineHeight = "1.6";
    stats.style.whiteSpace = "pre-line";
    stats.textContent = "粉丝 " + compact(row.followers) + " · 评论 " + compact(row.comments)
      + "\n转化 " + row.cvr + " · 互动 " + row.engagement;
    card.querySelector(".metrics").after(stats);
    card.querySelector(".video-date").append(" · " + row.format);
  }
  const duration = card.querySelector(".duration");
  const formattedDuration = formatDuration(row.duration);
  if (formattedDuration) duration.textContent = formattedDuration;
  else duration.style.display = "none";
  const title = card.querySelector("h3");
  title.textContent = row.title;
  title.title = row.caption || row.title;
  card.querySelector(".card-category").textContent = row.categoryLabel;
  card.querySelector(".creator").textContent = row.author;
  const likes = card.querySelector(".likes");
  likes.textContent = Number.isFinite(row.likes) ? "♡ " + compact(row.likes) : "♡ —";
  likes.title = Number.isFinite(row.likes) ? "点赞 " + number.format(row.likes) : "点赞数暂无";
  likes.setAttribute("aria-label", likes.title);
  const publication = card.querySelector(".video-date");
  if (row.publishedDate) {
    const date = publication.querySelector("time");
    date.dateTime = row.publishedDate;
    date.textContent = row.publishedDate;
    publication.title = "作品发布日期（香港时间）";
  } else {
    publication.hidden = true;
  }
  addMetric(card, "views", row.views);
  addMetric(card, "sales", row.sales);
  addMetric(card, "gmv", row.gmv);
  const link = card.querySelector(".original");
  link.href = row.url;
  link.setAttribute("aria-label", `查看 ${row.author} 的 TikTok 原视频`);
  return card;
}

function render() {
  const query = search.value.trim().toLowerCase();
  const type = selected("type-filter");
  const note = document.querySelector("#type-note");
  note.hidden = type === "all";
  note.textContent = typeNotes[type] || "";
  empty.textContent = type !== "all" && !marketRows().some(r => r.types.includes(type))
    ? "本站暂无符合条件的样本，等待后续采样。"
    : "没有匹配的视频，试试其他筛选条件。";
  const category = categoryGroup.value;
  const group = category.startsWith("group:") ? (groups[category.slice(6)] || []) : null;
  const visible = marketRows()
    .filter((row) => category === "all" || category === row.category || group?.includes(row.category))
    .filter(matchesFilters)
    .filter((row) => `${row.title} ${row.caption} ${row.author} ${row.categoryLabel}`.toLowerCase().includes(query))
    .sort((a, b) => ((b[order] ?? -1) - (a[order] ?? -1)) || a.rank - b.rank);
  const totalPages = Math.max(1, Math.ceil(visible.length / pageSize));
  page = Math.min(page, totalPages);
  const offset = (page - 1) * pageSize;
  cards.replaceChildren(...visible.slice(offset, offset + pageSize).map(makeCard));
  counter.textContent = `${visible.length} 条`;
  empty.hidden = visible.length > 0;
  pagination.hidden = totalPages === 1;
  pageLabel.textContent = `第 ${page} / ${totalPages} 页`;
  previous.disabled = page === 1;
  next.disabled = page === totalPages;
}

function renderCategories() {
  const counts = new Map();
  const rows = marketRows();
  for (const row of rows) counts.set(row.category, 1 + (counts.get(row.category) || 0));
  categoryGroup.replaceChildren(new Option(`全部分类（${rows.length}）`, "all"));
  const grouped = new Set();
  for (const label of market === "US" ? usCategories : Object.keys(groups)) {
    const keys = groups[label] || [];
    const current = categories.filter((c) => keys.includes(c.key) && counts.has(c.key));
    const direct = categories.find(c => c.label === label && counts.has(c.key));
    if (!current.length && direct) {
      categoryGroup.append(new Option(label + "（" + counts.get(direct.key) + "）", direct.key));
      grouped.add(direct.key);
      continue;
    }
    if (!current.length) {
      if (market === "US") categoryGroup.append(new Option(`${label}（0）`, "group:" + label));
      continue;
    }
    const group = document.createElement("optgroup");
    group.label = label;
    group.append(new Option(`全部${label}（${current.reduce((n, c) => n + counts.get(c.key), 0)}）`, "group:" + label));
    for (const c of current) {
      group.append(new Option(`${c.label}（${counts.get(c.key)}）`, c.key));
      grouped.add(c.key);
    }
    categoryGroup.append(group);
  }
  for (const c of categories) {
    if (counts.has(c.key) && !grouped.has(c.key)) categoryGroup.append(new Option(`${c.label}（${counts.get(c.key)}）`, c.key));
  }
}

function renderSummary() {
  if (scope) {
    const n = marketRows().filter(r => r.local).length;
    scope.options[1].textContent = "本机补充（" + n + "）";
  }
  for (const field of ["views", "sales", "gmv"]) {
    const values = marketRows().filter(r => !r.local).map((row) => row[field]).filter(Number.isFinite);
    const sum = values.reduce((total, value) => total + value, 0);
    const exact = (field === "gmv" && market === "US" ? money : number).format(sum);
    const node = document.querySelector(`#total-${field}`);
    node.textContent = (field === "gmv" && market === "US" ? "$" : "") + compact(sum);
    node.title = exact;
  }
}

function browse(delta) {
  page += delta;
  render();
  document.querySelector("#results-title").scrollIntoView({ block: "start" });
}

try {
  const response = await fetch("trends.json");
  if (!response.ok) throw new Error(`Unable to load trends (${response.status})`);
  const snapshot = await response.json();
  ({ items: entries, categories } = snapshot);
  classifyVideos(entries, snapshot.snapshotDate);
  // Keep rolling-window observations separate from public totals and percentiles.
  try {
    const packed = localStorage.getItem("us-trend-board.local.v1");
    if (packed) {
      const bytes = Uint8Array.from(atob(packed), c => c.charCodeAt(0));
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      const rows = await new Response(stream).json();
      const known = new Set(entries.map(r => r.id));
      const extras = [];
      for (const r of rows) {
        if (known.has(r.id) || !["US","JP"].includes(r.region) ||
          !/^https:\/\/www\.tiktok\.com\/@[^/]+\/(video|photo)\/\d+$/.test(r.url) ||
          r.url.split("/").pop() !== r.id) continue;
        known.add(r.id);
        extras.push({...r, local:true, cover:null, isAd:null, types:[], rank:entries.length+extras.length+1});
      }
      if (extras.length) {
        entries.push(...extras);
        categories.push({key:"local-case",label:"手机壳、贴膜及贴纸"},{key:"local-bank",label:"充电宝"});
        localNote = document.createElement("label");
        localNote.style.cssText = "display:flex;align-items:center;flex-wrap:wrap;gap:10px;font-size:13px;color:inherit;margin:0 0 16px;line-height:1.6";
        scope = document.createElement("select");
        scope.setAttribute("aria-label","数据范围");
        scope.style.cssText = "font:inherit;color:inherit;background:transparent;border:1px solid #9299af;border-radius:8px;padding:6px";
        scope.append(new Option("全部作品","all"),new Option("本机补充","local"),new Option("公开库","public"));
        scope.onchange = () => { page=1; render(); };
        localNote.append(scope,"本机补充为近 7 天榜单快照，参与列表排序。顶部合计和爆款类型仅统计公开库。");
        document.querySelector(".toolbar").before(localNote);
      }
    }
  } catch (err) { console.warn("本机补充未载入", err); }
  const from = snapshot.publishedFrom.replaceAll("-", ".");
  const through = snapshot.publishedThrough.slice(5).replaceAll("-", ".");
  document.querySelector("#published-window").textContent = `${from} – ${through}`;
  if (snapshot.snapshotDate) {
    const [, month, day] = snapshot.snapshotDate.split("-").map(Number);
    const asOf = document.querySelector("#snapshot-date");
    asOf.dateTime = snapshot.snapshotDate;
    asOf.textContent = `${month} 月 ${day} 日数据快照`;
  }
  renderCategories();
  renderSummary();
  document.querySelectorAll("[data-region]").forEach(button => {
    button.addEventListener("click", () => {
      if (market === button.dataset.region) return;
      market = button.dataset.region;
      document.querySelectorAll("[data-region]").forEach(item =>
        item.setAttribute("aria-pressed", String(item === button)));
      renderCategories();
      renderSummary();
      page = 1;
      render();
    });
  });
  document.querySelector("#trend-filters").addEventListener("change", () => {
    page = 1;
    render();
  });
  search.addEventListener("input", () => {
    page = 1;
    render();
  });
  sorts.forEach((button) => {
    button.addEventListener("click", () => {
      order = button.dataset.sort;
      page = 1;
      sorts.forEach((option) => option.setAttribute("aria-pressed", String(option === button)));
      render();
    });
  });
  previous.addEventListener("click", () => browse(-1));
  next.addEventListener("click", () => browse(1));
  mobile.addEventListener("change", () => {
    renderSummary();
    render();
  });
  render();
} catch (error) {
  document.querySelector("#failure").hidden = false;
  counter.textContent = "加载失败";
  console.error(error);
}
