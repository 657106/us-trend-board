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
let category = "all";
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
  const isMoney = field === "gmv";
  const exact = (isMoney ? money : number).format(value);
  node.textContent = isMoney && value < 1000 ? exact : (isMoney ? "$" : "") + compact(value);
  node.title = exact;
  node.setAttribute("aria-label", exact);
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
  const visible = entries
    .filter((row) => category === "all" || category === row.category)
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
  const options = [{ key: "all", label: "全部", count: entries.length }, ...categories];
  for (const option of options) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.category = option.key;
    button.setAttribute("aria-pressed", String(category === option.key));
    button.append(option.label);
    const count = document.createElement("span");
    count.className = "category-count";
    count.textContent = option.count;
    button.append(count);
    button.addEventListener("click", () => {
      category = option.key;
      page = 1;
      for (const tab of categoryGroup.querySelectorAll("button")) {
        tab.setAttribute("aria-pressed", String(tab === button));
      }
      render();
    });
    categoryGroup.append(button);
  }
}

function renderSummary() {
  for (const field of ["views", "sales", "gmv"]) {
    const values = entries.map((row) => row[field]).filter(Number.isFinite);
    const sum = values.reduce((total, value) => total + value, 0);
    const exact = (field === "gmv" ? money : number).format(sum);
    const node = document.querySelector(`#total-${field}`);
    node.textContent = (field === "gmv" ? "$" : "") + compact(sum);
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
