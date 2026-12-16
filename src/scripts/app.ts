import Fuse, { type FuseResultMatch } from "fuse.js";
import { marked } from "marked";

export type ContentFile = {
  id: string;
  slug: string;
  title: string;
  description: string;
  order: number;
  kind: "project" | "experience" | "about";
  filename: string;
  body: string;
  lines: string[];
  assetBase: string;
};

export type SearchRow = {
  fileId: string;
  filename: string;
  title: string;
  description: string;
  line: number;
  text: string;
};

type AppData = {
  files: ContentFile[];
  searchIndex: SearchRow[];
  pluginCount: number;
};

type Folder = "experience" | "projects" | "about";
type Route =
  | { name: "home" }
  | { name: "folder"; folder: Exclude<Folder, "about"> }
  | { name: "note"; id: string };

const THEME_KEY = "portfolio-theme";
const SITE_NAME = "Rómulo García";

marked.setOptions({ gfm: true, breaks: false });

export function bootApp(root: HTMLElement, data: AppData) {
  const filesById = new Map(data.files.map((f) => [f.id, f]));
  const projects = data.files.filter((f) => f.kind === "project");
  const experience = data.files.filter((f) => f.kind === "experience");
  const about = data.files.find((f) => f.kind === "about");

  const folderOf = (f: ContentFile): Folder =>
    f.kind === "about" ? "about" : f.kind === "experience" ? "experience" : "projects";
  const siblingsOf = (f: ContentFile) =>
    f.kind === "project" ? projects : f.kind === "experience" ? experience : about ? [about] : [];
  const hrefOf = (f: ContentFile) => (f.kind === "about" ? "/" : `/${folderOf(f)}/${f.id}/`);

  const backlinks = computeBacklinks(data.files);

  let route: Route = parseRoute();
  if (route.name === "home" && window.location.pathname !== "/") history.replaceState(null, "", "/");
  let prevRoute: Route | null = null;
  let cursor = 0;
  let kbdActive = false;
  let sourceView = false;
  let highlightQuery: string | null = null;
  let highlightLine: number | null = null;
  let searchOpen = false;
  let searchQuery = "";
  let searchSelected = 0;
  let helpOpen = false;
  let pendingKey: string | null = null;
  let pendingTimer: number | null = null;
  const cursorMemory = new Map<string, number>();

  const fuse = new Fuse(data.searchIndex, {
    keys: [
      { name: "text", weight: 0.65 },
      { name: "title", weight: 0.2 },
      { name: "filename", weight: 0.1 },
      { name: "description", weight: 0.05 },
    ],
    threshold: 0.35,
    ignoreLocation: true,
    includeMatches: true,
    minMatchCharLength: 1,
  });

  /* ---------------- routing ---------------- */

  function parseRoute(): Route {
    const h = decodeURIComponent(window.location.pathname).replace(/^\/+|\/+$/g, "");
    if (!h) return { name: "home" };
    const [folder, id] = h.split("/");
    if ((folder === "projects" || folder === "experience") && !id) return { name: "folder", folder };
    if ((folder === "projects" || folder === "experience") && id && filesById.has(id)) return { name: "note", id };
    return { name: "home" };
  }

  function routeKey(r: Route) {
    return r.name === "home" ? "home" : r.name === "folder" ? r.folder : `note:${r.id}`;
  }

  function go(hash: string, opts?: { keepHighlight?: boolean }) {
    if (!opts?.keepHighlight) {
      highlightQuery = null;
      highlightLine = null;
    }
    if (window.location.pathname !== hash) history.pushState(null, "", hash);
    onRoute();
  }

  function onRoute() {
    cursorMemory.set(routeKey(route), cursor);
    prevRoute = route;
    route = parseRoute();
    sourceView = false;
    searchOpen = false;
    helpOpen = false;
    cursor = cursorMemory.get(routeKey(route)) ?? 0;
    render();
    // coming up from a note: put the cursor on that note's row
    if (prevRoute?.name === "note" && route.name !== "note") {
      const idx = getTargets().findIndex((el) => el.dataset.id === (prevRoute as { id: string }).id);
      if (idx >= 0) cursor = idx;
    }
    if (highlightLine === null) window.scrollTo({ top: 0 });
    syncCursor(false);
  }

  function goUp() {
    if (route.name === "note") {
      const f = filesById.get(route.id);
      if (f && f.kind !== "about") return go(`/${folderOf(f)}/`);
      return go("/");
    }
    if (route.name === "folder") return go("/");
  }

  /* ---------------- theme ---------------- */

  function preferredTheme(): "dark" | "light" {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  function getTheme(): "dark" | "light" {
    return (document.documentElement.getAttribute("data-theme") as "dark" | "light") || preferredTheme();
  }
  function setTheme(theme: "dark" | "light", persist = true) {
    document.documentElement.setAttribute("data-theme", theme);
    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, theme);
      } catch {
        /* ignore */
      }
    }
  }
  function toggleTheme() {
    setTheme(getTheme() === "dark" ? "light" : "dark");
  }

  /* ---------------- rendering ---------------- */

  function renderHeader() {
    const crumbs: string[] = [`<a href="/">~</a>`];
    if (route.name === "folder") {
      crumbs.push(`<a href="/${route.folder}/" aria-current="page">${route.folder}</a>`);
    } else if (route.name === "note") {
      const f = filesById.get(route.id)!;
      const folder = folderOf(f);
      crumbs.push(
        folder === "about"
          ? `<span>about</span>`
          : `<a href="/${folder}/">${folder}</a>`,
      );
      crumbs.push(`<a href="${hrefOf(f)}" aria-current="page">${escapeHtml(f.title)}</a>`);
    }
    return `
      <header class="site-header">
        <nav class="breadcrumb" aria-label="breadcrumbs">${crumbs.join(`<span class="sep">/</span>`)}</nav>
        <div class="header-actions">
          <button type="button" class="hbtn" data-action="search" title="Search (/)">search <kbd>/</kbd></button>
          <button type="button" class="hbtn" data-action="theme" title="Toggle theme (t)" aria-label="Toggle theme"><span class="theme-dot"></span></button>
          <button type="button" class="hbtn" data-action="help" title="Keyboard shortcuts (?)"><kbd>?</kbd></button>
        </div>
      </header>`;
  }

  function renderRow(f: ContentFile) {
    return `
      <li>
        <a class="note-row" href="${hrefOf(f)}" data-nav data-id="${f.id}">
          <span class="row-title">${escapeHtml(f.title)}</span>
          <span class="row-desc">${escapeHtml(f.description)}</span>
          <span class="row-meta">${escapeHtml(f.filename)}</span>
        </a>
      </li>`;
  }

  function renderHome() {
    const [intro, rest] = about ? landingHtml(about) : ["", ""];
    const links = [
      { href: "/experience/", label: "experience" },
      { href: "/projects/", label: "projects" },
      { href: "https://github.com/rogarmu8", label: "github", external: true },
    ];
    return `
      <main class="layout home">
        <section class="landing">
          <h1 class="landing-title">${SITE_NAME}</h1>
          <article class="md intro">${intro}</article>
          ${rest ? `<article class="md intro rest">${rest}</article>` : ""}
          <nav class="landing-links">
            ${links
              .map(
                (l) =>
                  `<a href="${l.href}" data-nav ${l.external ? `target="_blank" rel="noopener noreferrer" class="external"` : ""}>${l.label}</a>`,
              )
              .join("")}
          </nav>
        </section>
      </main>`;
  }

  function renderFolder(folder: "experience" | "projects") {
    const items = folder === "projects" ? projects : experience;
    return `
      <main class="layout folder">
        <section class="landing">
          <hgroup class="page-title">
            <div class="title-row">
              <h1 class="article-title">${folder}</h1>
              <span class="file-count">${items.length} files</span>
            </div>
          </hgroup>
          <ul class="notes">${items.map(renderRow).join("")}</ul>
        </section>
      </main>`;
  }

  function renderNote(f: ContentFile) {
    const sibs = siblingsOf(f);
    const pos = sibs.indexOf(f);
    const prev = pos > 0 ? sibs[pos - 1] : undefined;
    const next = pos >= 0 && pos < sibs.length - 1 ? sibs[pos + 1] : undefined;
    const desc = highlightQuery && highlightLine === 0 ? highlightInHtml(escapeHtml(f.description), highlightQuery) : escapeHtml(f.description);
    const backs = (backlinks.get(f.id) ?? []).map((id) => filesById.get(id)).filter((b): b is ContentFile => Boolean(b) && b!.kind !== "about");

    return `
      <main class="layout note">
        <hgroup class="page-title note-title">
          <div class="title-row">
            <h1 class="article-title">${escapeHtml(f.title)}</h1>
            ${f.kind === "about" ? "" : `<a href="/${folderOf(f)}/" class="tag">${folderOf(f)}</a>`}
          </div>
          ${f.description ? `<p class="description">${desc}</p>` : ""}
        </hgroup>
        <aside class="toc" aria-label="Table of contents"></aside>
        <article class="md main-col">${
          sourceView ? `<pre class="source"><code>${escapeHtml(sourceOf(f))}</code></pre>` : renderMarkdown(f)
        }</article>
        <footer class="note-footer main-col">
          <nav class="pager">
            ${prev ? `<a href="${hrefOf(prev)}" class="pager-prev"><span>previous</span>${escapeHtml(prev.title)}</a>` : ""}
            ${
              backs.length
                ? `<div class="pager-backlinks"><span>backlinks</span><div>${backs
                    .map((b) => `<a href="${hrefOf(b)}">${escapeHtml(b.kind === "about" ? "home" : b.title)}</a>`)
                    .join(", ")}</div></div>`
                : ""
            }
            ${next ? `<a href="${hrefOf(next)}" class="pager-next"><span>next</span>${escapeHtml(next.title)}</a>` : ""}
          </nav>
        </footer>
      </main>`;
  }

  function renderFooter() {
    const hints =
      route.name === "note"
        ? `<kbd>j</kbd><kbd>k</kbd> lines · <kbd>↵</kbd> open link · <kbd>h</kbd> up · <kbd>[</kbd><kbd>]</kbd> prev/next · <kbd>/</kbd> search`
        : `<kbd>j</kbd><kbd>k</kbd> move · <kbd>↵</kbd> open · <kbd>h</kbd> up · <kbd>/</kbd> search · <kbd>?</kbd> keys`;
    return `
      <footer class="site-footer">
        <span class="hints">${hints}</span>
        <span class="clock">madrid <time id="clock">${madridTime()}</time></span>
      </footer>`;
  }

  function renderSearch() {
    if (!searchOpen) return "";
    return `
      <div class="overlay" id="search-overlay" role="dialog" aria-modal="true" aria-label="Search">
        <div class="palette">
          <input id="search-input" type="text" placeholder="search notes..." value="${escapeAttr(
            searchQuery,
          )}" autocomplete="off" spellcheck="false" />
          <div class="palette-results" id="search-results">${renderSearchResults()}</div>
          <ul class="palette-help">
            <li><kbd>↑↓</kbd> navigate</li>
            <li><kbd>↵</kbd> open</li>
            <li><kbd>esc</kbd> dismiss</li>
          </ul>
        </div>
      </div>`;
  }

  function getSearchResults() {
    const q = searchQuery.trim();
    if (!q) {
      return data.files.map((f) => ({
        item: {
          fileId: f.id,
          filename: f.filename,
          title: f.title,
          description: f.description,
          line: 0,
          text: f.description,
        } as SearchRow,
        matches: undefined as readonly FuseResultMatch[] | undefined,
      }));
    }
    return fuse.search(q, { limit: 50 });
  }

  function renderSearchResults() {
    const results = getSearchResults();
    if (!results.length) return `<div class="palette-empty">no matches</div>`;
    return results
      .map((r, i) => {
        const row = r.item;
        return `
          <button type="button" class="result ${i === searchSelected ? "is-selected" : ""}" data-hit="${i}">
            <span class="result-title">${escapeHtml(row.title)}<span class="result-file">${escapeHtml(
              row.filename,
            )}${row.line ? `:${row.line}` : ""}</span></span>
            <span class="result-text">${highlightFuse(stripMd(row.text), r.matches, row.text)}</span>
          </button>`;
      })
      .join("");
  }

  function renderHelp() {
    if (!helpOpen) return "";
    const rows: [string, string][] = [
      ["j / k", "move down / up"],
      ["↵ / l", "open row, link, image or video"],
      ["h / q / esc", "go up a level"],
      ["gg / G", "first / last"],
      ["ctrl-d / ctrl-u", "half page down / up"],
      ["[ / ]  ·  gT / gt", "previous / next note"],
      ["/ or f", "search"],
      ["s", "view markdown source"],
      ["gh · ge · gp", "home · experience · projects"],
      ["t / D", "toggle theme"],
      ["?", "this panel"],
    ];
    return `
      <div class="overlay" id="help-overlay" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
        <div class="palette help">
          <div class="help-title">keyboard shortcuts</div>
          <ul class="help-list">
            ${rows.map(([k, v]) => `<li><span class="help-key">${escapeHtml(k)}</span><span>${v}</span></li>`).join("")}
          </ul>
        </div>
      </div>`;
  }

  function render() {
    let main = "";
    if (route.name === "home") main = renderHome();
    else if (route.name === "folder") main = renderFolder(route.folder);
    else main = renderNote(filesById.get(route.id)!);

    document.title =
      route.name === "home"
        ? SITE_NAME
        : route.name === "folder"
          ? `${route.folder} · ${SITE_NAME}`
          : `${filesById.get(route.id)!.title} · ${SITE_NAME}`;

    root.innerHTML = `<div class="page">${renderHeader()}${main}${renderFooter()}</div>${renderSearch()}${renderHelp()}`;
    root.classList.toggle("kbd", kbdActive);
    if (route.name === "note") {
      decorateArticle();
      buildToc();
    }
    bind();
  }

  function decorateArticle() {
    const md = root.querySelector<HTMLElement>("article.md");
    if (!md) return;
    const seen = new Map<string, number>();
    md.querySelectorAll<HTMLElement>("h1, h2, h3").forEach((h) => {
      let slug = slugify(h.textContent ?? "");
      const n = seen.get(slug) ?? 0;
      seen.set(slug, n + 1);
      if (n) slug = `${slug}-${n}`;
      h.id = slug;
    });
    md.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((a) => {
      const href = a.getAttribute("href") ?? "";
      if (resolveNoteHref(href)) a.classList.add("internal");
      else if (/^https?:/i.test(href)) {
        a.classList.add("external");
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      }
    });
    md.querySelectorAll("img").forEach((img) => img.setAttribute("loading", "lazy"));
  }

  function buildToc() {
    const toc = root.querySelector<HTMLElement>(".toc");
    const heads = [...root.querySelectorAll<HTMLElement>("article.md h1, article.md h2, article.md h3")];
    if (!toc || heads.length < 2) return;
    toc.innerHTML = `<h2>contents</h2><nav>${heads
      .map(
        (h) =>
          `<a href="#${h.id}" data-toc="${h.id}" class="depth-${h.tagName === "H3" ? 1 : 0}">${escapeHtml(
            h.textContent ?? "",
          )}</a>`,
      )
      .join("")}</nav>`;
  }

  function renderMarkdown(f: ContentFile) {
    let html = marked.parse(f.body) as string;
    if (highlightQuery && highlightQuery.length > 1) html = highlightInHtml(html, highlightQuery);
    return html;
  }

  function landingHtml(f: ContentFile): [string, string] {
    const blocks = f.body.split(/\n\s*\n/);
    const i = blocks.findIndex((p) => p.trim() && !p.trim().startsWith("!") && !p.trim().startsWith("#"));
    const first = i >= 0 ? blocks[i]! : "";
    const rest = blocks.filter((_, j) => j !== i).join("\n\n");
    return [linkify(first), linkify(rest)];
  }

  function linkify(md: string) {
    let html = md.trim() ? (marked.parse(md) as string) : "";
    if (highlightQuery && highlightQuery.length > 1) html = highlightInHtml(html, highlightQuery);
    return html.replace(/<a href="([^"]+)"/g, (m, href) => {
      const id = resolveNoteHref(href);
      const f2 = id ? filesById.get(id) : undefined;
      return f2 ? `<a href="${hrefOf(f2)}" class="external" data-nav` : `<a href="${href}" data-nav target="_blank" rel="noopener noreferrer" class="external"`;
    });
  }

  function sourceOf(f: ContentFile) {
    const fm = [`---`, `title: ${JSON.stringify(f.title)}`];
    if (f.description) fm.push(`description: ${JSON.stringify(f.description)}`);
    if (f.kind !== "about") fm.push(`order: ${f.order}`);
    fm.push(`---`, ``);
    return fm.join("\n") + f.body + "\n";
  }

  /* ---------------- cursor / keyboard targets ---------------- */

  function getTargets(): HTMLElement[] {
    if (route.name === "note") {
      const md = root.querySelector("article.md");
      if (!md) return [];
      if (sourceView) return [];
      return [
        ...md.querySelectorAll<HTMLElement>(
          ":scope > p, :scope > h1, :scope > h2, :scope > h3, :scope > blockquote, :scope > pre, :scope > iframe, :scope > video, :scope > img, :scope li, :scope > table",
        ),
      ];
    }
    return [...root.querySelectorAll<HTMLElement>("[data-nav]")].filter((el) => !el.closest("li")?.hidden);
  }

  function syncCursor(scroll = true) {
    const targets = getTargets();
    root.querySelectorAll(".is-cursor").forEach((el) => el.classList.remove("is-cursor", "has-action"));
    if (!targets.length) return;
    cursor = Math.max(0, Math.min(cursor, targets.length - 1));
    const el = targets[cursor]!;
    if (!kbdActive) return;
    el.classList.add("is-cursor");
    if (lineHasAction(el)) el.classList.add("has-action");
    if (scroll) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    syncToc(el);
  }

  function syncToc(el: HTMLElement) {
    const toc = root.querySelector(".toc");
    if (!toc) return;
    const heads = [...root.querySelectorAll<HTMLElement>("article.md h1, article.md h2, article.md h3")];
    let current: HTMLElement | undefined;
    for (const h of heads) {
      if (h === el || h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) current = h;
    }
    toc.querySelectorAll("a").forEach((a) => a.classList.toggle("is-current", a.dataset.toc === current?.id));
  }

  function moveCursor(delta: number) {
    const targets = getTargets();
    if (!targets.length) {
      window.scrollBy({ top: delta * 48, behavior: "smooth" });
      return;
    }
    if (!kbdActive) {
      kbdActive = true;
      root.classList.add("kbd");
      // first keypress: land on the first visible target instead of jumping
      const vis = targets.findIndex((t) => t.getBoundingClientRect().bottom > 60);
      cursor = vis >= 0 && cursorOffscreen(targets[cursor]) ? vis : cursor;
      syncCursor();
      return;
    }
    cursor = Math.max(0, Math.min(targets.length - 1, cursor + delta));
    syncCursor();
  }

  function cursorOffscreen(el?: HTMLElement) {
    if (!el) return true;
    const r = el.getBoundingClientRect();
    return r.bottom < 0 || r.top > window.innerHeight;
  }

  function jumpCursor(to: "first" | "last") {
    const targets = getTargets();
    kbdActive = true;
    root.classList.add("kbd");
    cursor = to === "first" ? 0 : Math.max(0, targets.length - 1);
    if (to === "first") window.scrollTo({ top: 0, behavior: "smooth" });
    syncCursor(to !== "first");
  }

  function halfPage(dir: 1 | -1) {
    const targets = getTargets();
    if (!targets.length) {
      window.scrollBy({ top: (window.innerHeight / 2) * dir, behavior: "smooth" });
      return;
    }
    kbdActive = true;
    root.classList.add("kbd");
    const cur = targets[cursor] ?? targets[0]!;
    const goal = cur.getBoundingClientRect().top + (window.innerHeight / 2) * dir;
    let best = cursor;
    let bestDist = Infinity;
    targets.forEach((t, i) => {
      const d = Math.abs(t.getBoundingClientRect().top - goal);
      if (d < bestDist && (dir > 0 ? i >= cursor : i <= cursor)) {
        best = i;
        bestDist = d;
      }
    });
    if (best === cursor) best = Math.max(0, Math.min(targets.length - 1, cursor + dir));
    cursor = best;
    syncCursor(false);
    targets[cursor]!.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function lineHasAction(el: HTMLElement) {
    return Boolean(
      el.matches("a[href], video, iframe, img") || el.querySelector("a[href], video, iframe, img"),
    );
  }

  function activateCursor() {
    const el = getTargets()[cursor];
    if (!el) return false;
    if (el.matches("a[href]")) {
      el.click();
      return true;
    }
    const video = el.matches("video") ? el : el.querySelector("video");
    if (video instanceof HTMLVideoElement) {
      if (video.paused) void video.play();
      else video.pause();
      return true;
    }
    const yt = (el.matches("iframe") ? el : el.querySelector("iframe")) as HTMLIFrameElement | null;
    if (yt) {
      const playing = yt.dataset.playing === "1";
      yt.contentWindow?.postMessage(
        JSON.stringify({ event: "command", func: playing ? "pauseVideo" : "playVideo", args: [] }),
        "*",
      );
      yt.dataset.playing = playing ? "0" : "1";
      return true;
    }
    const link = el.querySelector<HTMLAnchorElement>("a[href]");
    if (link) {
      link.click();
      return true;
    }
    const img = (el.matches("img") ? el : el.querySelector("img")) as HTMLImageElement | null;
    if (img?.src) {
      window.open(img.currentSrc || img.src, "_blank", "noopener,noreferrer");
      return true;
    }
    return false;
  }

  function resolveNoteHref(href: string): string | null {
    const raw = href.trim().replace(/^\.\//, "");
    const m = raw.match(/^(?:~\/|\/|#\/)?(experience|projects|about)\/([^/#?]+?)(?:\.md)?\/?$/i);
    if (!m) return null;
    const id = m[2]!.replace(/\.md$/i, "");
    return filesById.has(id) ? id : null;
  }

  function stepNote(dir: 1 | -1) {
    if (route.name !== "note") return;
    const f = filesById.get(route.id)!;
    const sibs = siblingsOf(f);
    const next = sibs[sibs.indexOf(f) + dir];
    if (next) go(hrefOf(next));
  }

  /* ---------------- search ---------------- */

  function openSearch() {
    searchOpen = true;
    helpOpen = false;
    searchQuery = "";
    searchSelected = 0;
    renderOverlays();
  }

  function closeSearch() {
    searchOpen = false;
    renderOverlays();
  }

  function renderOverlays() {
    root.querySelectorAll(".overlay").forEach((el) => el.remove());
    root.insertAdjacentHTML("beforeend", renderSearch() + renderHelp());
    bindOverlays();
  }

  function refreshResults() {
    const panel = root.querySelector("#search-results");
    if (!panel) return;
    panel.innerHTML = renderSearchResults();
    bindResults();
    panel.querySelector(".result.is-selected")?.scrollIntoView({ block: "nearest" });
  }

  function openHit(row: SearchRow) {
    const f = filesById.get(row.fileId);
    if (!f) return;
    highlightQuery = searchQuery.trim() || null;
    highlightLine = row.line;
    searchOpen = false;
    kbdActive = true;
    go(hrefOf(f), { keepHighlight: true });
    requestAnimationFrame(() => {
      const md = root.querySelector<HTMLElement>("article.md");
      if (md) markMedia(md, row, highlightQuery);
      const hit = root.querySelector<HTMLElement>(".search-hit");
      const targets = getTargets();
      const idx = hit ? targets.findIndex((t) => t === hit || t.contains(hit)) : -1;
      cursor = idx >= 0 ? idx : 0;
      syncCursor(false);
      (hit ?? targets[cursor])?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  }

  function markMedia(body: HTMLElement, row: SearchRow, query: string | null) {
    const mdImage = row.text.match(/!\[[^\]]*\]\(([^)\s]+)\)/);
    const needle = mdImage?.[1]?.split("/").pop()?.toLowerCase() ?? null;
    const q = query && query.length > 1 ? query.toLowerCase() : null;
    for (const img of body.querySelectorAll<HTMLImageElement>("img")) {
      const src = (img.getAttribute("src") || "").toLowerCase();
      const alt = (img.getAttribute("alt") || "").toLowerCase();
      if ((needle && src.includes(needle)) || (q && (src.includes(q) || alt.includes(q)))) {
        img.classList.add("search-hit");
      }
    }
  }

  function toggleHelp() {
    helpOpen = !helpOpen;
    searchOpen = false;
    renderOverlays();
  }

  /* ---------------- events ---------------- */

  function bind() {
    root.querySelector('[data-action="search"]')?.addEventListener("click", openSearch);
    root.querySelector('[data-action="help"]')?.addEventListener("click", toggleHelp);
    root.querySelector('[data-action="theme"]')?.addEventListener("click", toggleTheme);
    root.querySelector('[data-action="source"]')?.addEventListener("click", toggleSource);

    root.querySelector(".page")?.addEventListener("click", (e) => {
      const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a) return;
      const href = a.getAttribute("href") ?? "";
      if (href.startsWith("#")) {
        e.preventDefault();
        document.getElementById(href.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      const id = resolveNoteHref(href);
      if (id) {
        e.preventDefault();
        go(hrefOf(filesById.get(id)!));
      }
    });

    bindOverlays();
  }

  function bindOverlays() {
    const so = root.querySelector("#search-overlay");
    so?.addEventListener("click", (e) => {
      if (e.target === so) closeSearch();
    });
    const ho = root.querySelector("#help-overlay");
    ho?.addEventListener("click", (e) => {
      if (e.target === ho) toggleHelp();
    });
    const input = root.querySelector<HTMLInputElement>("#search-input");
    if (input) {
      input.focus();
      input.addEventListener("input", () => {
        searchQuery = input.value;
        searchSelected = 0;
        refreshResults();
      });
    }
    bindResults();
  }

  function bindResults() {
    root.querySelectorAll<HTMLButtonElement>("[data-hit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const row = getSearchResults()[Number(btn.dataset.hit ?? 0)]?.item;
        if (row) openHit(row);
      });
    });
  }

  function toggleSource() {
    if (route.name !== "note") return;
    sourceView = !sourceView;
    const y = window.scrollY;
    render();
    window.scrollTo({ top: y });
    syncCursor(false);
  }

  function clearPending() {
    pendingKey = null;
    if (pendingTimer !== null) window.clearTimeout(pendingTimer);
    pendingTimer = null;
  }

  function armPending(key: string) {
    pendingKey = key;
    if (pendingTimer !== null) window.clearTimeout(pendingTimer);
    pendingTimer = window.setTimeout(clearPending, 1000);
  }

  function onKeydown(e: KeyboardEvent) {
    const target = e.target as HTMLElement | null;
    const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
    const key = e.key;

    if (helpOpen) {
      if (key === "Escape" || key === "?" || key === "q") {
        e.preventDefault();
        toggleHelp();
      }
      return;
    }

    if (searchOpen) {
      const results = getSearchResults();
      if (key === "Escape") {
        e.preventDefault();
        closeSearch();
      } else if (key === "ArrowDown" || (e.ctrlKey && (key === "j" || key === "n"))) {
        e.preventDefault();
        if (results.length) searchSelected = (searchSelected + 1) % results.length;
        refreshResults();
      } else if (key === "ArrowUp" || (e.ctrlKey && (key === "k" || key === "p"))) {
        e.preventDefault();
        if (results.length) searchSelected = (searchSelected - 1 + results.length) % results.length;
        refreshResults();
      } else if (key === "Enter") {
        e.preventDefault();
        const row = results[searchSelected]?.item;
        if (row) openHit(row);
      }
      return;
    }

    if (typing) {
      if (key === "Escape" || key === "Enter" || key === "ArrowDown") {
        e.preventDefault();
        target!.blur();
        if (key !== "Escape") {
          kbdActive = true;
          root.classList.add("kbd");
          cursor = 0;
          syncCursor();
          if (key === "Enter") activateCursor();
        }
      }
      return;
    }

    if (e.metaKey || e.altKey) return;

    if (pendingKey === "g") {
      if (["Shift", "Control", "Alt", "Meta"].includes(key)) return;
      e.preventDefault();
      clearPending();
      if (key === "g") jumpCursor("first");
      else if (key === "t") stepNote(1);
      else if (key === "T") stepNote(-1);
      else if (key === "h") go("/");
      else if (key === "e") go("/experience/");
      else if (key === "p") go("/projects/");
      return;
    }

    if (e.ctrlKey) {
      if (key === "d" || key === "f") {
        e.preventDefault();
        halfPage(1);
      } else if (key === "u" || key === "b") {
        e.preventDefault();
        halfPage(-1);
      }
      return;
    }

    const handlers: Record<string, () => void> = {
      j: () => moveCursor(1),
      ArrowDown: () => moveCursor(1),
      k: () => moveCursor(-1),
      ArrowUp: () => moveCursor(-1),
      Enter: () => {
        if (!kbdActive) return moveCursor(0);
        activateCursor();
      },
      l: () => {
        if (!kbdActive) return moveCursor(0);
        activateCursor();
      },
      h: goUp,
      ArrowLeft: goUp,
      Backspace: goUp,
      q: goUp,
      Escape: goUp,
      G: () => jumpCursor("last"),
      g: () => armPending("g"),
      "]": () => stepNote(1),
      "[": () => stepNote(-1),
      "/": openSearch,
      f: openSearch,
      "?": toggleHelp,
      t: toggleTheme,
      D: toggleTheme,
      s: toggleSource,
      " ": () => halfPage(e.shiftKey ? -1 : 1),
    };
    const fn = handlers[key];
    if (!fn) return;
    e.preventDefault();
    fn();
  }

  /* ---------------- boot ---------------- */

  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") setTheme(saved, false);
    else setTheme(preferredTheme(), false);
  } catch {
    setTheme(preferredTheme(), false);
  }
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === "light" || saved === "dark") return;
    } catch {
      /* ignore */
    }
    setTheme(preferredTheme(), false);
  });

  window.addEventListener("popstate", onRoute);
  // internal links navigate in place instead of reloading the page
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || a.target || a.origin !== window.location.origin) return;
    const href = a.getAttribute("href") ?? "";
    if (!href.startsWith("/") || /\.[a-z0-9]+$/i.test(a.pathname)) return;
    e.preventDefault();
    go(a.pathname);
  });
  window.addEventListener("keydown", onKeydown);
  window.addEventListener("mousemove", () => {
    if (!kbdActive) return;
    kbdActive = false;
    root.classList.remove("kbd");
    root.querySelectorAll(".is-cursor").forEach((el) => el.classList.remove("is-cursor", "has-action"));
  });
  window.setInterval(() => {
    const c = document.getElementById("clock");
    if (c) c.textContent = madridTime();
  }, 1000);

  render();
  syncCursor(false);
}

/* ---------------- helpers ---------------- */

function computeBacklinks(files: ContentFile[]) {
  const map = new Map<string, string[]>();
  const re = /\]\((?:~\/|\/)?(?:experience|projects|about)\/([\w-]+?)(?:\.md)?\/?\)/g;
  for (const f of files) {
    for (const m of f.body.matchAll(re)) {
      const target = m[1]!;
      if (target === f.id) continue;
      const list = map.get(target) ?? [];
      if (!list.includes(f.id)) list.push(f.id);
      map.set(target, list);
    }
  }
  return map;
}

function stripMd(text: string) {
  return text
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>]+/g, "")
    .trim();
}

function slugify(s: string) {
  return (
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "section"
  );
}

function madridTime(seconds = false) {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Madrid",
      hour: "2-digit",
      minute: "2-digit",
      ...(seconds ? { second: "2-digit" } : {}),
    }).format(new Date());
  } catch {
    return "";
  }
}

function highlightInHtml(html: string, query: string) {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(${escaped})`, "gi");
  return html.replace(/(<[^>]*>)|([^<]+)/g, (_m, tag, text) =>
    tag ? tag : text.replace(re, `<mark class="search-hit">$1</mark>`),
  );
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeAttr(value: string) {
  return escapeHtml(value).replaceAll("'", "&#39;");
}

function highlightFuse(display: string, matches: readonly FuseResultMatch[] | undefined, original: string) {
  const match = matches?.find((m) => m.key === "text");
  // indices refer to the original text; only use them when stripping didn't change it
  if (!match?.indices?.length || display !== original) return escapeHtml(display);
  let out = "";
  let c = 0;
  for (const [s, e] of match.indices) {
    out += escapeHtml(display.slice(c, s));
    out += `<mark>${escapeHtml(display.slice(s, e + 1))}</mark>`;
    c = e + 1;
  }
  return out + escapeHtml(display.slice(c));
}

declare global {
  interface Window {
    __PORTFOLIO__: AppData;
  }
}
