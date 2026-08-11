(() => {
  "use strict";

  const ROOT_ID = "ld-topic-finder-root";
  const STORAGE_KEY = "ld-topic-finder-settings-v1";
  const FAVORITES_KEY = "ld-topic-finder-favorites-v1";
  const READ_MARKS_KEY = "ld-topic-finder-read-v1";
  const LEGACY_REMOTE_TOPICS_KEY = "ld-topic-finder-remote-topics-v1";
  const CATEGORIES_KEY = "ld-topic-finder-categories-v1";
  const TOPIC_DB_NAME = "ld-topic-finder-db-v1";
  const TOPIC_STORE_NAME = "topics";
  const AI_ASSESSMENT_STORE_NAME = "ai_assessments";
  const TOPIC_DB_VERSION = 2;
  const AI_PROMPT_VERSION = "2026-07-v1";
  const AI_BATCH_SIZE = 10;
  const AI_MAX_TOPICS = 100;
  const MAX_BATCH_PAGES = 600;
  const MAX_STORED_TOPICS = 20000;
  const PRUNE_AFTER_DAYS = 30;
  const BULK_PAGE_DELAY_MS = 380;
  const RATE_LIMIT_FALLBACK_MS = 20000;
  const MAX_RATE_LIMIT_RETRIES = 6;
  const LATEST_PATH = "/latest";
  const POLL_INTERVALS = [15000, 30000, 60000];
  const CATEGORY_TTL_MS = 6 * 60 * 60 * 1000;
  const PAGE_SIZES = [20, 30, 50];
  const DAY_MS = 24 * 60 * 60 * 1000;
  const FRESH_BADGE_MS = 30 * 60 * 1000;
  const BATCH_TOPUP_AFTER_MS = 10 * 60 * 1000;
  const HYDRATE_CHUNK_SIZE = 1500;
  const MAX_READ_MARKS = 6000;
  const TRIM_READ_MARKS_TO = 4000;
  const MIN_PANEL_WIDTH = 720;
  const MAX_PANEL_WIDTH = 1280;

  const TIME_RANGE_OPTIONS = [
    ["all", "不限时间"],
    ["1", "最近 1 小时"],
    ["6", "最近 6 小时"],
    ["12", "最近 12 小时"],
    ["24", "最近 1 天"],
    ["48", "最近 2 天"],
    ["72", "最近 3 天"],
    ["96", "最近 4 天"],
    ["120", "最近 5 天"],
    ["144", "最近 6 天"],
    ["168", "最近 7 天"],
    ["192", "最近 8 天"],
    ["216", "最近 9 天"],
    ["240", "最近 10 天"],
    ["720", "最近 30 天"]
  ];

  const SORT_OPTIONS = [
    ["time", "最新活动"],
    ["created", "最新发布"],
    ["heat", "热度"],
    ["value", "价值优先"],
    ["ai", "AI 价值优先"],
    ["replies", "最多回复"],
    ["views", "最多浏览"]
  ];

  const asText = (value) => (value === undefined || value === null ? "" : String(value));
  const extensionApi = globalThis.browser || globalThis.chrome;
  const normalize = (value) => asText(value).trim().toLocaleLowerCase("zh-CN");
  const parseMetric = (value) => {
    const text = asText(value).replace(/,/g, "").trim().toLocaleLowerCase("zh-CN");
    const match = text.match(/-?\d+(?:\.\d+)?/);
    if (!match) {
      return 0;
    }
    let number = Number(match[0]);
    if (/万/.test(text)) {
      number *= 10000;
    } else if (/亿/.test(text)) {
      number *= 100000000;
    } else if (/k/.test(text)) {
      number *= 1000;
    } else if (/m/.test(text)) {
      number *= 1000000;
    }
    return Number.isFinite(number) ? number : 0;
  };

  const splitTokens = (value) => normalize(value)
    .split(/[\s,，、;；]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item, index, list) => list.indexOf(item) === index);

  const parseQueryTokens = (value) => (asText(value).match(/"[^"]+"|'[^']+'|[^\s,，、;；]+/g) || [])
    .map((item) => item.replace(/^["']|["']$/g, "").trim())
    .filter(Boolean)
    .filter((item, index, list) => list.findIndex((candidate) => normalize(candidate) === normalize(item)) === index);

  const escapeRegExp = (value) => asText(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const toFiniteNumber = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : parseMetric(value);
  };

  const parseIsoTime = (value) => {
    if (!value) {
      return 0;
    }
    const time = Date.parse(asText(value));
    return Number.isFinite(time) ? time : 0;
  };

  const formatCount = (value) => {
    if (!Number.isFinite(value)) {
      return "0";
    }
    return new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 }).format(value);
  };

  const formatDate = (timestamp) => {
    if (!timestamp) {
      return "时间未知";
    }
    return new Intl.DateTimeFormat("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(timestamp));
  };

  const formatFullDate = (timestamp) => {
    if (!timestamp) {
      return "时间未知";
    }
    return new Intl.DateTimeFormat("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(timestamp));
  };

  const formatRelativeTime = (timestamp) => {
    if (!timestamp) {
      return "时间未知";
    }
    const diff = Date.now() - timestamp;
    if (diff < 50 * 1000) {
      return "刚刚";
    }
    const minutes = Math.floor(diff / 60000);
    if (minutes < 60) {
      return `${minutes} 分钟前`;
    }
    const hours = Math.floor(minutes / 60);
    if (hours < 24) {
      return `${hours} 小时前`;
    }
    const days = Math.floor(hours / 24);
    if (days < 30) {
      return `${days} 天前`;
    }
    return formatDate(timestamp);
  };

  const readFavorites = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(FAVORITES_KEY) || "[]");
      const entries = Array.isArray(raw) ? raw : Object.values(raw || {});
      return new Map(entries.filter((item) => item && item.id).map((item) => [String(item.id), item]));
    } catch (_) {
      return new Map();
    }
  };

  const saveFavorites = (favorites) => {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify([...favorites.values()]));
    } catch (_) {
      // 页面禁用本地存储时，收藏仍可在当前页面临时使用。
    }
  };

  const readReadMarks = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(READ_MARKS_KEY) || "[]");
      if (!Array.isArray(raw)) {
        return new Map();
      }
      return new Map(raw
        .filter((entry) => Array.isArray(entry) && entry[0] !== undefined)
        .map((entry) => [String(entry[0]), Number(entry[1]) || 0]));
    } catch (_) {
      return new Map();
    }
  };

  const saveReadMarks = (marks) => {
    try {
      let entries = [...marks.entries()];
      if (entries.length > MAX_READ_MARKS) {
        entries.sort((left, right) => right[1] - left[1]);
        entries = entries.slice(0, TRIM_READ_MARKS_TO);
        marks.clear();
        entries.forEach(([id, at]) => marks.set(id, at));
      }
      localStorage.setItem(READ_MARKS_KEY, JSON.stringify(entries));
    } catch (_) {
      // 本地存储不可用时，已读状态仅在当前页面内有效。
    }
  };

  const buildSearchText = (topic) => normalize([
    topic.title,
    topic.category,
    (topic.tags || []).join(" "),
    (topic.users || []).join(" "),
    topic.excerpt,
    topic.href
  ].join(" "));

  // 规则评分，不调用 AI：只使用帖子自身可见的标题、分类、标签、摘要和互动数据。
  const VALUE_SIGNAL_RULES = [
    { pattern: /教程|指南|实战|经验|方案|配置|部署|排障|解决|文档|整理|总结|清单|攻略|测评|评测|对比|复盘/, points: 18, reason: "教程/方案类" },
    { pattern: /原理|方法|机制|流程|思路|技巧|手册|实践/, points: 16, reason: "原理/方法类" },
    { pattern: /原创|开源|脚本|代码|项目|工具|资源|模板|源码|命令行|配置文件|注册码|注册机|激活码|密钥|补丁/, points: 16, reason: "有可复用资源" },
    { pattern: /漏洞|cve|渗透|逆向|安全研究|漏洞分析|攻防|取证|审计|利用|绕过|加固/, points: 16, reason: "漏洞/安全研究" },
    { pattern: /linux|docker|kubernetes|api|python|javascript|typescript|数据库|服务器|网络|安全|自动化|开发|部署/, points: 10, reason: "技术主题明确" },
    { pattern: /github\.com|gitlab\.com|gitee\.com|gist\.github|docs\.|https?:\/\//, points: 10, reason: "包含外部资料" }
  ];
  const VALUE_PENALTY_RULES = [
    { pattern: /广告|推广|返现|抽奖|邀请码|代充|低价|促销|招商|代理|出号|收号|出售|纯水|水贴|闲聊|刷屏/, points: 24, reason: "疑似推广/水贴" },
    { pattern: /求购|收购|求资源|求一个|有没有人卖/, points: 8, reason: "需求型帖子" }
  ];

  const getValueScore = (topic, now = Date.now()) => {
    const title = normalize(topic?.title);
    const text = normalize([
      topic?.title,
      topic?.category,
      (topic?.tags || []).join(" "),
      topic?.excerpt,
      topic?.href
    ].join(" "));
    let score = 34;
    const reasons = [];
    const penalties = [];
    const addReason = (list, reason) => {
      if (reason && !list.includes(reason)) {
        list.push(reason);
      }
    };
    VALUE_SIGNAL_RULES.forEach((rule) => {
      if (rule.pattern.test(title) || rule.pattern.test(text)) {
        score += rule.points;
        addReason(reasons, rule.reason);
      }
    });
    VALUE_PENALTY_RULES.forEach((rule) => {
      if (rule.pattern.test(title) || rule.pattern.test(text)) {
        score -= rule.points;
        addReason(penalties, rule.reason);
      }
    });
    const replies = Math.max(0, Number(topic?.replies) || 0);
    const views = Math.max(0, Number(topic?.views) || 0);
    const likes = Math.max(0, Number(topic?.likes) || 0);
    const excerptLength = asText(topic?.excerpt).trim().length;
    if (excerptLength >= 80) {
      score += 8;
      addReason(reasons, "内容较完整");
    }
    if (replies >= 5) {
      score += 5;
      addReason(reasons, "已有有效讨论");
    }
    if (replies >= 20) {
      score += 6;
      addReason(reasons, "讨论热度高");
    }
    if (views >= 500) {
      score += 4;
      addReason(reasons, "浏览量较高");
    }
    if (views >= 2000) {
      score += 5;
      addReason(reasons, "关注度高");
    }
    if (likes >= 2) {
      score += 4;
      addReason(reasons, "有点赞反馈");
    }
    const activityAt = Number(topic?.activityAt) || Number(topic?.createdAt) || 0;
    if (activityAt && now - activityAt <= DAY_MS) {
      score += 4;
      addReason(reasons, "近期活跃");
    }
    if (title.length < 8) {
      score -= 6;
      addReason(penalties, "标题信息较少");
    }
    if (views >= 1000 && replies === 0) {
      score -= 5;
      addReason(penalties, "互动较少");
    }
    score = Math.max(0, Math.min(100, Math.round(score)));
    return {
      score,
      reasons: reasons.slice(0, 4),
      penalties: penalties.slice(0, 3),
      label: score >= 60 ? "高价值" : "普通"
    };
  };

  const normalizeStoredTopic = (topic, index = 0) => {
    if (!topic || typeof topic !== "object") {
      return null;
    }
    const href = asText(topic.href).trim();
    const id = asText(topic.id || href).trim();
    const title = asText(topic.title).trim();
    if (!id || !href || !title) {
      return null;
    }
    const category = asText(topic.category).trim();
    const excerpt = asText(topic.excerpt).replace(/\s+/g, " ").trim().slice(0, 800);
    const tags = Array.isArray(topic.tags)
      ? topic.tags.map((tag) => (tag && typeof tag === "object" ? asText(tag.name) : asText(tag))).map((item) => item.trim()).filter(Boolean)
      : [];
    const users = Array.isArray(topic.users) ? topic.users.map(asText).map((item) => item.trim()).filter(Boolean) : [];
    const normalized = {
      row: topic.row instanceof Node ? topic.row : null,
      index,
      id,
      title,
      category,
      excerpt,
      categoryId: Number(topic.categoryId) || 0,
      tags,
      users,
      starter: asText(topic.starter).trim() || users[0] || "",
      latest: asText(topic.latest).trim() || users[users.length - 1] || "",
      replies: Math.max(0, toFiniteNumber(topic.replies)),
      views: Math.max(0, toFiniteNumber(topic.views)),
      likes: Math.max(0, toFiniteNumber(topic.likes)),
      createdAt: Math.max(0, toFiniteNumber(topic.createdAt)),
      activityAt: Math.max(0, toFiniteNumber(topic.activityAt)),
      href,
      pinned: Boolean(topic.pinned),
      closed: Boolean(topic.closed),
      source: asText(topic.source).trim() || "remote",
      fetchedAt: Math.max(0, toFiniteNumber(topic.fetchedAt)),
      freshAt: Math.max(0, toFiniteNumber(topic.freshAt))
    };
    normalized.searchText = buildSearchText(normalized);
    return normalized;
  };

  const mergeTopicRecords = (previous, incoming) => {
    const newer = (incoming.activityAt || 0) >= (previous.activityAt || 0) ? incoming : previous;
    const merged = {
      ...previous,
      ...incoming,
      row: incoming.row || previous.row || null,
      title: newer.title || incoming.title || previous.title,
      category: incoming.category || previous.category || "",
      excerpt: incoming.excerpt || previous.excerpt || "",
      categoryId: incoming.categoryId || previous.categoryId || 0,
      tags: (incoming.tags && incoming.tags.length ? incoming.tags : previous.tags) || [],
      users: (incoming.users && incoming.users.length ? incoming.users : previous.users) || [],
      starter: incoming.starter || previous.starter || "",
      latest: newer.latest || incoming.latest || previous.latest || "",
      replies: Math.max(previous.replies || 0, incoming.replies || 0),
      views: Math.max(previous.views || 0, incoming.views || 0),
      likes: Math.max(previous.likes || 0, incoming.likes || 0),
      createdAt: incoming.createdAt || previous.createdAt || 0,
      activityAt: Math.max(previous.activityAt || 0, incoming.activityAt || 0),
      href: incoming.href || previous.href,
      pinned: Boolean(incoming.pinned !== undefined ? incoming.pinned : previous.pinned),
      closed: Boolean(incoming.closed !== undefined ? incoming.closed : previous.closed),
      source: incoming.source === "page" ? "page" : (incoming.source || previous.source || "remote"),
      fetchedAt: Math.max(previous.fetchedAt || 0, incoming.fetchedAt || 0),
      freshAt: Math.max(previous.freshAt || 0, incoming.freshAt || 0)
    };
    merged.searchText = buildSearchText(merged);
    return merged;
  };

  const readLegacyRemoteTopics = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(LEGACY_REMOTE_TOPICS_KEY) || "[]");
      const entries = Array.isArray(raw) ? raw : Object.values(raw || {});
      return entries.map((topic, index) => normalizeStoredTopic(topic, index)).filter(Boolean);
    } catch (_) {
      return [];
    }
  };

  // 复用同一个 IndexedDB 连接，避免批量抓取时每页都开关数据库。
  let topicDatabasePromise = null;
  const getTopicDatabase = () => {
    if (!window.indexedDB) {
      return Promise.reject(new Error("IndexedDB unavailable"));
    }
    if (!topicDatabasePromise) {
      topicDatabasePromise = new Promise((resolve, reject) => {
        const request = window.indexedDB.open(TOPIC_DB_NAME, TOPIC_DB_VERSION);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(TOPIC_STORE_NAME)) {
            request.result.createObjectStore(TOPIC_STORE_NAME, { keyPath: "id" });
          }
          if (!request.result.objectStoreNames.contains(AI_ASSESSMENT_STORE_NAME)) {
            request.result.createObjectStore(AI_ASSESSMENT_STORE_NAME, { keyPath: "topicId" });
          }
        };
        request.onsuccess = () => {
          const database = request.result;
          database.onversionchange = () => {
            database.close();
            topicDatabasePromise = null;
          };
          database.onclose = () => {
            topicDatabasePromise = null;
          };
          resolve(database);
        };
        request.onerror = () => {
          topicDatabasePromise = null;
          reject(request.error || new Error("IndexedDB open failed"));
        };
      });
    }
    return topicDatabasePromise;
  };

  const readRemoteTopicsFromDatabase = async () => {
    const database = await getTopicDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(TOPIC_STORE_NAME, "readonly");
      const request = transaction.objectStore(TOPIC_STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error("IndexedDB read failed"));
    });
  };

  const writeRemoteTopicsToDatabase = async (topics) => {
    const normalized = (topics || [])
      .map((topic, index) => normalizeStoredTopic(topic, index))
      .filter(Boolean);
    if (!normalized.length) {
      return;
    }
    const database = await getTopicDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(TOPIC_STORE_NAME, "readwrite");
      const store = transaction.objectStore(TOPIC_STORE_NAME);
      normalized.forEach(({ row, ...topic }) => store.put(topic));
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("IndexedDB write failed"));
      transaction.onabort = () => reject(transaction.error || new Error("IndexedDB write aborted"));
    });
  };

  const deleteTopicsFromDatabase = async (ids) => {
    if (!ids || !ids.length) {
      return;
    }
    const database = await getTopicDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(TOPIC_STORE_NAME, "readwrite");
      const store = transaction.objectStore(TOPIC_STORE_NAME);
      ids.forEach((id) => store.delete(String(id)));
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("IndexedDB delete failed"));
      transaction.onabort = () => reject(transaction.error || new Error("IndexedDB delete aborted"));
    });
  };

  const clearRemoteTopicsDatabase = async () => {
    const database = await getTopicDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(TOPIC_STORE_NAME, "readwrite");
      const request = transaction.objectStore(TOPIC_STORE_NAME).clear();
      request.onerror = () => reject(request.error || new Error("IndexedDB clear failed"));
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("IndexedDB clear failed"));
    });
  };

  const readAiAssessmentsFromDatabase = async () => {
    const database = await getTopicDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(AI_ASSESSMENT_STORE_NAME, "readonly");
      const request = transaction.objectStore(AI_ASSESSMENT_STORE_NAME).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error("AI assessment read failed"));
    });
  };

  const writeAiAssessmentsToDatabase = async (assessments) => {
    if (!assessments?.length) {
      return;
    }
    const database = await getTopicDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(AI_ASSESSMENT_STORE_NAME, "readwrite");
      const store = transaction.objectStore(AI_ASSESSMENT_STORE_NAME);
      assessments.forEach((assessment) => store.put(assessment));
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("AI assessment write failed"));
      transaction.onabort = () => reject(transaction.error || new Error("AI assessment write aborted"));
    });
  };

  const deleteAiAssessmentsFromDatabase = async (topicIds) => {
    if (!topicIds || !topicIds.length) {
      return;
    }
    const database = await getTopicDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(AI_ASSESSMENT_STORE_NAME, "readwrite");
      const store = transaction.objectStore(AI_ASSESSMENT_STORE_NAME);
      topicIds.forEach((topicId) => store.delete(String(topicId)));
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("AI assessment delete failed"));
      transaction.onabort = () => reject(transaction.error || new Error("AI assessment delete aborted"));
    });
  };

  const clearAiAssessmentsDatabase = async () => {
    const database = await getTopicDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(AI_ASSESSMENT_STORE_NAME, "readwrite");
      const request = transaction.objectStore(AI_ASSESSMENT_STORE_NAME).clear();
      request.onsuccess = resolve;
      request.onerror = () => reject(request.error || new Error("AI assessment clear failed"));
    });
  };

  const readCachedCategories = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(CATEGORIES_KEY) || "null");
      if (raw && raw.at && Date.now() - raw.at < CATEGORY_TTL_MS && raw.map && typeof raw.map === "object") {
        return new Map(Object.entries(raw.map).map(([key, value]) => [Number(key), asText(value)]));
      }
    } catch (_) {
      // 缓存损坏时直接重新获取。
    }
    return null;
  };

  const writeCachedCategories = (map) => {
    try {
      localStorage.setItem(CATEGORIES_KEY, JSON.stringify({ at: Date.now(), map: Object.fromEntries(map) }));
    } catch (_) {
      // localStorage 不可用时忽略缓存。
    }
  };

  const getUserName = (anchor) => {
    if (!anchor) {
      return "";
    }
    const card = anchor.getAttribute("data-user-card");
    if (card) {
      return card;
    }
    const aria = anchor.getAttribute("aria-label");
    if (aria) {
      return aria.replace(/\s*的个人资料\s*$/, "");
    }
    const title = anchor.querySelector("img")?.getAttribute("title") || "";
    return title.split(" - ")[0].trim();
  };

  const getRowsFrom = (scope) => Array.from(scope.querySelectorAll(
    "table tr[data-topic-id], table tr.topic-list-item"
  )).filter((row, index, list) => list.indexOf(row) === index && row.querySelector("a.raw-topic-link, .title"));

  const getRows = () => getRowsFrom(document);

  const readTopicFromRow = (row, index) => {
    const titleAnchor = row.querySelector("a.raw-topic-link, .title");
    // textContent 不触发浏览器回流（innerText 会），原站长列表下差异明显。
    const title = (titleAnchor?.textContent || "").replace(/\s+/g, " ").trim();
    const category = (row.querySelector(".badge-category__wrapper")?.textContent || "").trim();
    const tags = Array.from(row.querySelectorAll(".discourse-tag"))
      .map((tag) => (tag.textContent || "").trim())
      .filter(Boolean);
    const posterAnchors = Array.from(row.querySelectorAll(".posters a"));
    const users = posterAnchors.map(getUserName).filter(Boolean);
    const starter = users[0] || "";
    const latest = users[users.length - 1] || "";
    const postNode = row.querySelector(".posts .badge-posts, .posts .number");
    const viewNode = row.querySelector(".views .number, .views");
    const activityNode = row.querySelector(".activity .relative-date") || row.querySelector(".activity");
    const activityAt = Number(activityNode?.getAttribute("data-time")) || 0;
    const replies = parseMetric(postNode?.getAttribute("aria-label") || postNode?.textContent);
    const views = parseMetric(viewNode?.getAttribute("title") || viewNode?.textContent);
    const excerptNode = row.querySelector(".topic-excerpt, .excerpt, .topic-list-item__excerpt, .blurb");
    const excerpt = (excerptNode?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 800);
    const href = titleAnchor?.getAttribute("href") || "";

    const topic = {
      row,
      index,
      id: row.getAttribute("data-topic-id") || href,
      title,
      category,
      excerpt,
      categoryId: 0,
      tags,
      users,
      starter,
      latest,
      replies,
      views,
      likes: 0,
      createdAt: 0,
      activityAt,
      href,
      pinned: row.classList.contains("pinned"),
      closed: false,
      source: "page",
      fetchedAt: Date.now()
    };
    topic.searchText = buildSearchText(topic);
    return topic;
  };

  const isTopicListPage = () => {
    if (location.hostname !== "linux.do") {
      return false;
    }
    const path = location.pathname.replace(/\/+$/, "") || "/";
    if (["/", "/latest", "/new", "/top", "/unread", "/hot", "/categories"].includes(path)) {
      return true;
    }
    return /^\/(c|tag|tags)\//.test(path);
  };

  const readSettings = () => {
    const defaults = {
      keyword: "",
      keywordMode: "all",
      searchScope: "all",
      exclude: "",
      category: "",
      tag: "",
      author: "",
      blockedUsers: "",
      minReplies: "",
      minViews: "",
      timeRange: "all",
      timeBasis: "activity",
      hidePinned: false,
      hideRead: false,
      sort: "time",
      view: "all",
      theme: "auto",
      advancedOpen: false,
      refreshState: "idle",
      refreshIntervalMs: 15000,
      refreshAutoPaused: false,
      lastFetchedAt: 0,
      batchState: "idle",
      batchRangeDays: 3,
      batchNextPage: 0,
      batchPagesFetched: 0,
      batchTopicsFetched: 0,
      batchOldestReachedAt: 0,
      batchPausedAt: 0,
      batchCutoffAt: 0,
      pageIndexBase: 1,
      resultPage: 1,
      resultPageSize: 20,
      valueThreshold: 60,
      aiRange: "current",
      aiLimit: 20,
      aiIncludeContent: false,
      aiState: "idle",
      aiQueue: [],
      aiQueueIndex: 0,
      aiProcessed: 0,
      aiCacheHits: 0,
      aiPromptTokens: 0,
      aiCompletionTokens: 0,
      aiWeights: { vulnerability: 100, freebie: 95, bargain: 90 },
      panelWidth: 0,
      enabled: true,
      collapsed: false,
      position: null
    };
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      const merged = { ...defaults, ...saved };
      // v1 -> v2 迁移：仅看收藏改为收藏页签。
      if (saved.view === undefined && saved.onlyFavorites) {
        merged.view = "favorites";
      }
      // v1 -> v2 迁移：批量获取页码从 1 起改为 0 起。
      if (saved.pageIndexBase !== 0) {
        merged.batchNextPage = Math.max(0, (Number(saved.batchNextPage) || 1) - 1);
      }
      return merged;
    } catch (_) {
      return defaults;
    }
  };

  const saveSettings = (state) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        ...state.filters,
        view: state.view,
        theme: state.theme,
        advancedOpen: state.advancedOpen,
        refreshState: state.refresh?.state || "idle",
        refreshIntervalMs: state.refresh?.intervalMs || 15000,
        refreshAutoPaused: Boolean(state.refresh?.autoPaused),
        enabled: state.enabled,
        collapsed: state.collapsed,
        position: state.position,
        lastFetchedAt: state.refresh?.lastFetchedAt || 0,
        batchState: state.batch?.state || "idle",
        batchRangeDays: state.batch?.rangeDays || 3,
        batchNextPage: state.batch?.nextPage || 0,
        batchPagesFetched: state.batch?.pagesFetched || 0,
        batchTopicsFetched: state.batch?.topicsFetched || 0,
        batchOldestReachedAt: state.batch?.oldestReachedAt || 0,
        batchPausedAt: state.batch?.pausedAt || 0,
        batchCutoffAt: state.batch?.cutoffAt || 0,
        pageIndexBase: 0,
        resultPage: state.resultPage || 1,
        resultPageSize: state.resultPageSize || 20,
        valueThreshold: state.valueThreshold || 60,
        aiRange: state.ai?.range || "current",
        aiLimit: state.ai?.limit || 20,
        aiIncludeContent: Boolean(state.ai?.includeContent),
        aiState: state.ai?.state === "running" ? "paused" : (state.ai?.state || "idle"),
        aiQueue: Array.isArray(state.ai?.queueIds) ? state.ai.queueIds.slice(0, AI_MAX_TOPICS) : [],
        aiQueueIndex: state.ai?.queueIndex || 0,
        aiProcessed: state.ai?.processed || 0,
        aiCacheHits: state.ai?.cacheHits || 0,
        aiPromptTokens: state.ai?.promptTokens || 0,
        aiCompletionTokens: state.ai?.completionTokens || 0,
        aiWeights: state.ai?.weights || { vulnerability: 100, freebie: 95, bargain: 90 },
        panelWidth: state.panelWidth || 0
      }));
    } catch (_) {
      // 页面禁用本地存储时，插件仍然可以正常使用。
    }
  };

  const createApp = () => {
    const saved = readSettings();
    const savedAiWeights = saved.aiWeights && typeof saved.aiWeights === "object" ? saved.aiWeights : {};
    const aiWeightOf = (key, fallback) => Math.max(0, Math.min(150, Number(savedAiWeights[key]) || fallback));
    const state = {
      filters: {
        keyword: saved.keyword,
        keywordMode: saved.keywordMode === "any" ? "any" : "all",
        searchScope: saved.searchScope === "title" ? "title" : "all",
        exclude: saved.exclude,
        category: saved.category,
        tag: saved.tag,
        author: saved.author,
        blockedUsers: asText(saved.blockedUsers),
        minReplies: saved.minReplies,
        minViews: saved.minViews,
        timeRange: TIME_RANGE_OPTIONS.some(([value]) => value === String(saved.timeRange)) ? String(saved.timeRange) : "all",
        timeBasis: saved.timeBasis === "created" ? "created" : "activity",
        hidePinned: Boolean(saved.hidePinned),
        hideRead: Boolean(saved.hideRead),
        sort: SORT_OPTIONS.some(([value]) => value === saved.sort) ? saved.sort : "time"
      },
      view: ["all", "favorites", "high-value", "ai"].includes(saved.view) ? saved.view : "all",
      valueThreshold: [50, 60, 70, 80].includes(Number(saved.valueThreshold)) ? Number(saved.valueThreshold) : 60,
      theme: ["auto", "light", "dark"].includes(saved.theme) ? saved.theme : "auto",
      collapsed: Boolean(saved.collapsed),
      enabled: saved.enabled !== false,
      advancedOpen: Boolean(saved.advancedOpen),
      favorites: readFavorites(),
      readMarks: readReadMarks(),
      remoteMap: new Map(),
      knownCategories: new Set(),
      knownTags: new Set(),
      hydrated: false,
      categories: new Map(),
      resultPage: Math.max(1, Number(saved.resultPage) || 1),
      resultPageSize: PAGE_SIZES.includes(Number(saved.resultPageSize)) ? Number(saved.resultPageSize) : 20,
      panelWidth: Number(saved.panelWidth) >= MIN_PANEL_WIDTH ? Math.min(MAX_PANEL_WIDTH, Number(saved.panelWidth)) : 0,
      refresh: {
        state: ["idle", "running", "paused"].includes(saved.refreshState) ? saved.refreshState : "idle",
        intervalMs: POLL_INTERVALS.includes(Number(saved.refreshIntervalMs)) ? Number(saved.refreshIntervalMs) : 15000,
        timer: 0,
        ticker: 0,
        fetching: false,
        abortController: null,
        lastFetchedAt: Number(saved.lastFetchedAt) || 0,
        // 批量获取会临时暂停持续拉取；记住这件事，批量结束后才知道要不要恢复。
        autoPaused: Boolean(saved.refreshAutoPaused),
        error: ""
      },
      batch: {
        state: ["idle", "running", "paused", "completed"].includes(saved.batchState) ? saved.batchState : "idle",
        rangeDays: Math.max(1, Math.min(10, Number(saved.batchRangeDays) || 3)),
        nextPage: Math.max(0, Number(saved.batchNextPage) || 0),
        pagesFetched: Math.max(0, Number(saved.batchPagesFetched) || 0),
        topicsFetched: Math.max(0, Number(saved.batchTopicsFetched) || 0),
        oldestReachedAt: Math.max(0, Number(saved.batchOldestReachedAt) || 0),
        pausedAt: Math.max(0, Number(saved.batchPausedAt) || 0),
        topUp: false,
        fetching: false,
        abortController: null,
        // 截止时间在任务开始时锚定并持久化，暂停或刷新页面后继续不会让时间窗口缩水。
        cutoffAt: Math.max(0, Number(saved.batchCutoffAt) || 0),
        error: "",
        notice: ""
      },
      ai: {
        state: saved.aiState === "paused" && Array.isArray(saved.aiQueue) && saved.aiQueue.length ? "paused" : "idle",
        range: ["current", "unscored", "high-value"].includes(saved.aiRange) ? saved.aiRange : "current",
        limit: [10, 20, 50, 100].includes(Number(saved.aiLimit)) ? Number(saved.aiLimit) : 20,
        includeContent: Boolean(saved.aiIncludeContent),
        queueIds: Array.isArray(saved.aiQueue) ? saved.aiQueue.slice(0, AI_MAX_TOPICS).map(String) : [],
        queueIndex: Math.max(0, Number(saved.aiQueueIndex) || 0),
        processed: Math.max(0, Number(saved.aiProcessed) || 0),
        cacheHits: Math.max(0, Number(saved.aiCacheHits) || 0),
        promptTokens: Math.max(0, Number(saved.aiPromptTokens) || 0),
        completionTokens: Math.max(0, Number(saved.aiCompletionTokens) || 0),
        assessments: new Map(),
        config: { hasApiKey: false, model: "deepseek-chat" },
        weights: {
          vulnerability: aiWeightOf("vulnerability", 100),
          freebie: aiWeightOf("freebie", 95),
          bargain: aiWeightOf("bargain", 90)
        },
        error: "",
        fetching: false
      },
      position: saved.position,
      topics: [],
      observer: null,
      refreshTimer: 0,
      refreshDue: 0,
      siteSyncTimer: 0,
      remoteVersion: 0,
      pageVersion: 0,
      pageSignature: "",
      favVersion: 0,
      readVersion: 0,
      slowTicker: 0,
      destroyed: false
    };

    const root = document.createElement("section");
    root.id = ROOT_ID;
    root.innerHTML = `
      <button class="ldtf-launcher" data-action="restore" title="打开 L 站帖子工作台" aria-label="打开 L 站帖子工作台">
        <span class="ldtf-launcher-mark">找</span>
        <span class="ldtf-launcher-dot"></span>
      </button>
      <div class="ldtf-panel" role="dialog" aria-label="L 站帖子工作台">
        <div class="ldtf-titlebar">
          <div class="ldtf-title-wrap">
            <div class="ldtf-title">
              <span class="ldtf-title-mark">找</span>
              <span>L 站帖子工作台</span>
              <span class="ldtf-badge">v2.5.1</span>
            </div>
            <div class="ldtf-subtitle">批量获取 · 本地规则筛选 · 可选 DeepSeek 精排</div>
          </div>
          <div class="ldtf-title-actions">
            <button type="button" class="ldtf-icon-btn ldtf-theme-btn" data-action="cycle-theme" title="外观：自动" aria-label="切换外观模式">◐</button>
            <button type="button" class="ldtf-enable-toggle" data-action="toggle-enabled" aria-pressed="true" title="停用插件">
              <span class="ldtf-enable-dot"></span><span data-role="enabled-label">已启用</span>
            </button>
            <button type="button" class="ldtf-icon-btn" data-action="minimize" title="最小化">—</button>
            <button type="button" class="ldtf-icon-btn" data-action="close" title="隐藏面板">×</button>
          </div>
        </div>

        <div class="ldtf-disabled-banner" data-role="disabled-banner">
          <span>插件已停用，原站列表保持原样，星标装饰已移除。</span>
          <button type="button" data-action="toggle-enabled">启用插件</button>
        </div>

        <div class="ldtf-body">
          <aside class="ldtf-side">
            <div class="ldtf-batch-card">
              <div class="ldtf-card-head">
                <strong>按时间范围批量获取</strong>
                <span>自动翻页抓取范围内的全部主题，可随时暂停、继续。</span>
              </div>
              <div class="ldtf-batch-controls">
                <label class="ldtf-batch-range">
                  <span>范围</span>
                  <select data-batch-range aria-label="批量获取时间范围">
                    ${Array.from({ length: 10 }, (_, index) => `<option value="${index + 1}">${index + 1} 天</option>`).join("")}
                  </select>
                </label>
                <button type="button" class="ldtf-batch-primary" data-action="toggle-batch">开始批量获取</button>
              </div>
              <div class="ldtf-batch-status" data-role="batch-status">尚未开始批量获取</div>
              <div class="ldtf-batch-progress" aria-hidden="true"><span data-role="batch-progress"></span></div>
              <div class="ldtf-batch-foot">
                <span data-role="store-info">本地已存 0 条</span>
                <button type="button" class="ldtf-text-btn" data-action="clear-history">清空数据</button>
              </div>
            </div>

            <div class="ldtf-refresh-card">
              <div class="ldtf-refresh-row">
                <div class="ldtf-card-head">
                  <strong>持续拉取最新</strong>
                  <span data-role="refresh-head">每 15 秒合并一次最新帖子</span>
                </div>
                <div class="ldtf-refresh-controls">
                  <select data-poll-interval aria-label="拉取间隔">
                    <option value="15000">15 秒</option>
                    <option value="30000">30 秒</option>
                    <option value="60000">60 秒</option>
                  </select>
                  <button type="button" class="ldtf-refresh-primary" data-action="toggle-refresh" title="持续拉取最新帖子">开始拉取</button>
                </div>
              </div>
              <div class="ldtf-refresh-status" data-role="refresh-status">自动刷新已关闭</div>
            </div>

            <div class="ldtf-ai-card">
              <div class="ldtf-card-head ldtf-ai-head">
                <div>
                  <strong>DeepSeek 价值精排</strong>
                  <span>仅在你开始后发送当前候选帖的列表信息，不默认抓正文或评论。</span>
                </div>
                <button type="button" class="ldtf-text-btn" data-action="open-ai-settings">设置 API</button>
              </div>
              <div class="ldtf-ai-controls">
                <label>
                  <span>范围</span>
                  <select data-ai-range aria-label="AI 精排范围">
                    <option value="current">当前筛选结果</option>
                    <option value="unscored">仅 AI 未评分</option>
                    <option value="high-value">本地高价值候选</option>
                  </select>
                </label>
                <label>
                  <span>上限</span>
                  <select data-ai-limit aria-label="AI 精排帖子上限">
                    <option value="10">10 帖</option>
                    <option value="20">20 帖</option>
                    <option value="50">50 帖</option>
                    <option value="100">100 帖</option>
                  </select>
                </label>
              </div>
              <label class="ldtf-check ldtf-ai-content" title="开启后会额外读取首帖与点赞较高的两条回复，再发送给 DeepSeek">
                <input data-ai-include-content type="checkbox">
                <span>补充正文与高价值回复（更准，额外加载）</span>
              </label>
              <div class="ldtf-ai-weights" aria-label="AI 偏好权重">
                <label>漏洞 <input data-ai-weight="vulnerability" type="range" min="0" max="150" step="5"><output data-role="ai-weight-vulnerability">100</output></label>
                <label>白嫖 <input data-ai-weight="freebie" type="range" min="0" max="150" step="5"><output data-role="ai-weight-freebie">95</output></label>
                <label>羊毛 <input data-ai-weight="bargain" type="range" min="0" max="150" step="5"><output data-role="ai-weight-bargain">90</output></label>
              </div>
              <div class="ldtf-ai-actions">
                <button type="button" class="ldtf-ai-primary" data-action="toggle-ai">开始 AI 精排</button>
                <button type="button" class="ldtf-text-btn" data-action="clear-ai">清除评分</button>
              </div>
              <div class="ldtf-ai-status" data-role="ai-status">尚未配置 DeepSeek API Key</div>
            </div>

            <div class="ldtf-search-card">
              <label class="ldtf-search-label" for="ldtf-keyword">
                <span>帖子关键词</span>
                <span class="ldtf-search-label-hint">标题 / 分类 / 标签 / 用户名</span>
              </label>
              <div class="ldtf-search-line">
                <div class="ldtf-search-input-wrap">
                  <input id="ldtf-keyword" data-filter="keyword" type="search" autocomplete="off" placeholder="例如：Claude API  求助 Docker">
                  <button type="button" class="ldtf-input-clear" data-action="clear" data-clear-key="keyword" title="清空关键词" aria-label="清空关键词">×</button>
                </div>
              </div>
              <div class="ldtf-search-options">
                <div class="ldtf-mode-switch" role="group" aria-label="多词搜索逻辑">
                  <span>多词共搜</span>
                  <button type="button" data-keyword-mode="all" aria-pressed="true">全部命中</button>
                  <button type="button" data-keyword-mode="any" aria-pressed="false">任一命中</button>
                </div>
                <div class="ldtf-mode-switch" role="group" aria-label="搜索范围">
                  <span>范围</span>
                  <button type="button" data-search-scope="all" aria-pressed="true">全部字段</button>
                  <button type="button" data-search-scope="title" aria-pressed="false">仅标题</button>
                </div>
                <span class="ldtf-query-hint">空格分词 · 用 -词 排除</span>
              </div>
              <div class="ldtf-query-chips" data-role="query-chips" aria-live="polite"></div>
            </div>

            <button type="button" class="ldtf-advanced-toggle" data-action="toggle-advanced" aria-expanded="false">
              <span class="ldtf-advanced-toggle-left"><span class="ldtf-chevron">⌄</span><span>更多筛选条件</span></span>
              <span class="ldtf-advanced-count" data-role="advanced-count">0 项</span>
            </button>

            <div class="ldtf-advanced" data-role="advanced">
              <div class="ldtf-field ldtf-field-wide">
                <label for="ldtf-exclude">排除关键词</label>
                <input id="ldtf-exclude" data-filter="exclude" type="search" autocomplete="off" placeholder="如：广告 抽奖（多个词用空格或逗号分隔）">
              </div>

              <div class="ldtf-field ldtf-field-wide">
                <label for="ldtf-blocked">屏蔽用户</label>
                <input id="ldtf-blocked" data-filter="blockedUsers" type="search" autocomplete="off" placeholder="隐藏这些用户发布或参与的帖子，空格分隔">
              </div>

              <div class="ldtf-grid ldtf-grid-2">
                <div class="ldtf-field">
                  <label for="ldtf-category">分类</label>
                  <input id="ldtf-category" list="ldtf-category-options" data-filter="category" type="search" autocomplete="off" placeholder="如：开发调优">
                  <datalist id="ldtf-category-options"></datalist>
                </div>
                <div class="ldtf-field">
                  <label for="ldtf-tag">标签（任一）</label>
                  <input id="ldtf-tag" list="ldtf-tag-options" data-filter="tag" type="search" autocomplete="off" placeholder="如：人工智能">
                  <datalist id="ldtf-tag-options"></datalist>
                </div>
              </div>

              <div class="ldtf-grid ldtf-grid-2">
                <div class="ldtf-field">
                  <label for="ldtf-author">发帖人 / 回复人</label>
                  <input id="ldtf-author" data-filter="author" type="search" autocomplete="off" placeholder="用户名">
                </div>
                <div class="ldtf-field">
                  <label for="ldtf-time">时间范围</label>
                  <select id="ldtf-time" data-filter="timeRange">
                    ${TIME_RANGE_OPTIONS.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}
                  </select>
                </div>
              </div>

              <div class="ldtf-grid ldtf-grid-2">
                <div class="ldtf-field">
                  <label for="ldtf-time-basis">时间依据</label>
                  <select id="ldtf-time-basis" data-filter="timeBasis" title="时间范围按帖子的最后活动时间还是创建时间计算">
                    <option value="activity">最后活动时间</option>
                    <option value="created">创建时间</option>
                  </select>
                </div>
                <div class="ldtf-field">
                  <label for="ldtf-replies">最低回复数</label>
                  <input id="ldtf-replies" data-filter="minReplies" inputmode="numeric" type="number" min="0" placeholder="例如：10">
                </div>
              </div>

              <div class="ldtf-grid ldtf-grid-2">
                <div class="ldtf-field">
                  <label for="ldtf-views">最低浏览量</label>
                  <input id="ldtf-views" data-filter="minViews" inputmode="numeric" type="number" min="0" placeholder="例如：1000">
                </div>
                <div class="ldtf-field ldtf-field-check">
                  <label class="ldtf-check">
                    <input id="ldtf-hide-pinned" data-filter="hidePinned" type="checkbox">
                    <span>隐藏置顶</span>
                  </label>
                </div>
              </div>

              <div class="ldtf-toolbar">
                <span class="ldtf-toolbar-hint">时间条件不影响收藏页</span>
                <button type="button" class="ldtf-text-btn" data-action="reset">全部重置</button>
              </div>
            </div>

            <div class="ldtf-shortcuts" aria-label="常用筛选">
              <span>快捷词：</span>
              <button type="button" data-preset="人工智能">AI</button>
              <button type="button" data-preset="开发调优">开发</button>
              <button type="button" data-preset="资源">资源</button>
              <button type="button" data-preset="福利">福利</button>
              <button type="button" data-preset="24">今天</button>
            </div>

            <div class="ldtf-side-note">数据保存在本浏览器（IndexedDB），刷新或重开浏览器后自动恢复；超过 30 天或 2 万条的旧帖会自动清理，收藏不受影响。</div>
          </aside>

          <main class="ldtf-main">
            <div class="ldtf-tabs-row">
              <div class="ldtf-tabs" role="tablist" aria-label="结果视图">
                <button type="button" class="ldtf-tab" data-view="all" role="tab">全部帖子 <b data-role="count-all">0</b></button>
                <button type="button" class="ldtf-tab" data-view="favorites" role="tab"><span class="ldtf-star">★</span> 收藏 <b data-role="count-favorites">0</b></button>
                <button type="button" class="ldtf-tab" data-view="high-value" role="tab"><span class="ldtf-value-tab-mark">◆</span> 高价值 <b data-role="count-high-value">0</b></button>
                <button type="button" class="ldtf-tab" data-view="ai" role="tab"><span class="ldtf-ai-tab-mark">AI</span> 精选 <b data-role="count-ai">0</b></button>
              </div>
              <div class="ldtf-toolbar-controls">
                <button type="button" class="ldtf-ai-quick" data-action="toggle-ai" data-role="ai-quick-action">AI 精排</button>
                <label class="ldtf-check ldtf-hide-read" title="隐藏你从插件里点开过的帖子">
                  <input data-filter="hideRead" type="checkbox">
                  <span>隐藏已读</span>
                </label>
                <label class="ldtf-sort">
                  <span>排序</span>
                  <select id="ldtf-sort" data-filter="sort" aria-label="帖子排序">
                    ${SORT_OPTIONS.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}
                  </select>
                </label>
                <label class="ldtf-value-threshold" title="按规则评分筛选，分数越高表示越值得优先阅读">
                  <span>高价值≥</span>
                  <select data-value-threshold aria-label="高价值分数门槛">
                    <option value="50">50</option>
                    <option value="60">60</option>
                    <option value="70">70</option>
                    <option value="80">80</option>
                  </select>
                </label>
                <label class="ldtf-page-size">
                  <span>每页</span>
                  <select data-page-size aria-label="每页显示数量">
                    ${PAGE_SIZES.map((size) => `<option value="${size}">${size}</option>`).join("")}
                  </select>
                </label>
              </div>
            </div>

            <div class="ldtf-summary" aria-live="polite">
              <div class="ldtf-summary-main"><strong data-role="matched">0</strong> / <span data-role="loaded">0</span> 条</div>
              <div class="ldtf-summary-sub" data-role="summary">等待数据加载…</div>
            </div>

            <div class="ldtf-fav-tools" data-role="fav-tools" hidden>
              <span>收藏工具：</span>
              <button type="button" class="ldtf-text-btn" data-action="export-favorites">导出 JSON</button>
              <button type="button" class="ldtf-text-btn" data-action="import-favorites">导入 JSON</button>
              <input type="file" accept="application/json,.json" data-role="import-file" hidden>
              <span class="ldtf-fav-hint" data-role="fav-hint"></span>
            </div>

            <div class="ldtf-result-list" data-role="results"></div>

            <div class="ldtf-pagination" data-role="pagination" aria-label="帖子结果分页">
              <button type="button" class="ldtf-page-arrow" data-action="first-page" title="第一页" aria-label="第一页">«</button>
              <button type="button" class="ldtf-page-arrow" data-action="previous-page" title="上一页" aria-label="上一页">‹</button>
              <span data-role="page-label">1 / 1</span>
              <input data-role="page-input" type="number" min="1" inputmode="numeric" aria-label="跳转到第几页" value="1">
              <button type="button" class="ldtf-page-jump" data-action="jump-page">跳转</button>
              <button type="button" class="ldtf-page-arrow" data-action="next-page" title="下一页" aria-label="下一页">›</button>
              <button type="button" class="ldtf-page-arrow" data-action="last-page" title="最后一页" aria-label="最后一页">»</button>
            </div>
          </main>
        </div>

        <div class="ldtf-footer">帖子在新标签页打开，面板不消失 · ←/→ 翻页（Shift 跳首末页）· Ctrl/⌘+K 或 / 聚焦搜索 · 星标收藏 · 点开的帖子自动标记已读</div>
        <div class="ldtf-resize-handle" data-role="resize-handle" title="拖动调整面板宽度" aria-hidden="true"></div>
      </div>
    `;

    const panel = root.querySelector(".ldtf-panel");
    const launcher = root.querySelector(".ldtf-launcher");
    const titlebar = root.querySelector(".ldtf-titlebar");
    const resultsBox = root.querySelector('[data-role="results"]');
    const matchedLabel = root.querySelector('[data-role="matched"]');
    const loadedLabel = root.querySelector('[data-role="loaded"]');
    const summaryLabel = root.querySelector('[data-role="summary"]');
    const queryChips = root.querySelector('[data-role="query-chips"]');
    const advancedPanel = root.querySelector('[data-role="advanced"]');
    const advancedCount = root.querySelector('[data-role="advanced-count"]');
    const keywordInput = root.querySelector('[data-filter="keyword"]');
    const refreshToggle = root.querySelector('[data-action="toggle-refresh"]');
    const refreshStatus = root.querySelector('[data-role="refresh-status"]');
    const enabledToggle = root.querySelector('[data-action="toggle-enabled"]');
    const enabledLabel = root.querySelector('[data-role="enabled-label"]');
    const disabledBanner = root.querySelector('[data-role="disabled-banner"]');
    const batchRange = root.querySelector("[data-batch-range]");
    const batchToggle = root.querySelector('[data-action="toggle-batch"]');
    const batchStatus = root.querySelector('[data-role="batch-status"]');
    const batchProgress = root.querySelector('[data-role="batch-progress"]');
    const storeInfo = root.querySelector('[data-role="store-info"]');
    const pageSizeSelect = root.querySelector("[data-page-size]");
    const pagination = root.querySelector('[data-role="pagination"]');
    const pageLabel = root.querySelector('[data-role="page-label"]');
    const pageInput = root.querySelector('[data-role="page-input"]');
    const tabButtons = Array.from(root.querySelectorAll("[data-view]"));
    const countAll = root.querySelector('[data-role="count-all"]');
    const countFavorites = root.querySelector('[data-role="count-favorites"]');
    const countHighValue = root.querySelector('[data-role="count-high-value"]');
    const countAi = root.querySelector('[data-role="count-ai"]');
    const valueThresholdSelect = root.querySelector("[data-value-threshold]");
    const aiRangeSelect = root.querySelector("[data-ai-range]");
    const aiLimitSelect = root.querySelector("[data-ai-limit]");
    const aiIncludeContent = root.querySelector("[data-ai-include-content]");
    const aiToggle = root.querySelector('[data-action="toggle-ai"]');
    const aiQuickAction = root.querySelector('[data-role="ai-quick-action"]');
    const aiStatus = root.querySelector('[data-role="ai-status"]');
    const aiWeightInputs = Array.from(root.querySelectorAll("[data-ai-weight]"));
    const favTools = root.querySelector('[data-role="fav-tools"]');
    const favHint = root.querySelector('[data-role="fav-hint"]');
    const importFileInput = root.querySelector('[data-role="import-file"]');
    const refreshHead = root.querySelector('[data-role="refresh-head"]');
    const pollIntervalSelect = root.querySelector("[data-poll-interval]");
    const themeButton = root.querySelector('[data-action="cycle-theme"]');
    const resizeHandle = root.querySelector('[data-role="resize-handle"]');

    const filterInputs = Array.from(root.querySelectorAll("[data-filter]"));

    // 评分会同时用于计数、筛选、排序和卡片渲染；按帖子字段缓存，避免大数据量下重复拼接文本和执行正则。
    const valueScoreCache = new Map();
    const valueScoreKeyOf = (topic) => [
      Math.floor(Date.now() / (60 * 60 * 1000)),
      topic.id,
      topic.title,
      topic.category,
      (topic.tags || []).join("\u001f"),
      topic.excerpt,
      topic.href,
      topic.replies,
      topic.views,
      topic.likes,
      topic.createdAt,
      topic.activityAt
    ].join("\u001e");
    const valueScoreOf = (topic) => {
      const id = String(topic.id || topic.href || "");
      const signature = valueScoreKeyOf(topic);
      const cached = valueScoreCache.get(id);
      if (cached?.signature === signature) {
        return cached.value;
      }
      const value = getValueScore(topic);
      valueScoreCache.set(id, { signature, value });
      return value;
    };

    const runtimeMessage = (message) => {
      if (!extensionApi?.runtime) {
        return Promise.reject(new Error("当前浏览器不支持扩展后台服务"));
      }
      if (globalThis.browser?.runtime) {
        return globalThis.browser.runtime.sendMessage(message).then((response) => {
          if (!response?.ok) {
            throw new Error(response?.error || "DeepSeek 请求失败");
          }
          return response.result;
        });
      }
      return new Promise((resolve, reject) => {
        extensionApi.runtime.sendMessage(message, (response) => {
          const error = extensionApi.runtime.lastError;
          if (error) {
            reject(new Error(error.message));
          } else if (!response?.ok) {
            reject(new Error(response?.error || "DeepSeek 请求失败"));
          } else {
            resolve(response.result);
          }
        });
      });
    };

    const aiFingerprintOf = (topic) => JSON.stringify([
      AI_PROMPT_VERSION,
      state.ai.includeContent,
      String(topic.id),
      topic.title,
      topic.category,
      topic.tags || [],
      topic.excerpt,
      topic.href,
      topic.replies,
      topic.views,
      topic.likes,
      topic.createdAt,
      topic.activityAt
    ]);
    const aiAssessmentOf = (topic) => {
      const assessment = state.ai.assessments.get(String(topic.id));
      if (!assessment || assessment.fingerprint !== aiFingerprintOf(topic) || assessment.promptVersion !== AI_PROMPT_VERSION) {
        return null;
      }
      if (state.ai.config.model && assessment.model !== state.ai.config.model) {
        return null;
      }
      return assessment;
    };
    const aiScoreOf = (assessment) => {
      if (!assessment) {
        return 0;
      }
      const weights = state.ai.weights;
      const totalWeight = Math.max(1, weights.vulnerability + weights.freebie + weights.bargain);
      const interest = (assessment.vulnerability * weights.vulnerability + assessment.freebie * weights.freebie + assessment.bargain * weights.bargain) / totalWeight;
      const reliable = 0.55 + (Math.max(0, Math.min(100, assessment.confidence || 0)) / 100) * 0.45;
      return Math.max(0, Math.min(100, Math.round((interest * 0.67 + assessment.evidenceQuality * 0.2 + assessment.urgency * 0.13) * reliable - assessment.spamRisk * 0.35)));
    };
    const isAiSelected = (topic) => {
      const assessment = aiAssessmentOf(topic);
      return Boolean(assessment && aiScoreOf(assessment) >= 60 && assessment.confidence >= 45 && assessment.spamRisk < 50);
    };
    const toAiPayload = (topic) => ({
      id: String(topic.id),
      title: topic.title,
      category: topic.category || categoryNameOf(topic.categoryId),
      tags: topic.tags || [],
      replies: topic.replies || 0,
      views: topic.views || 0,
      likes: topic.likes || 0,
      activityAt: topic.activityAt || topic.createdAt || 0,
      excerpt: topic.excerpt || "",
      href: new URL(topic.href, location.origin).href
    });
    const plainTextFromHtml = (html) => {
      const documentFragment = new DOMParser().parseFromString(asText(html), "text/html");
      return (documentFragment.body?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 700);
    };
    const fetchAiEvidence = async (topic) => {
      try {
        const url = new URL(topic.href, location.origin);
        url.search = "";
        url.hash = "";
        url.pathname = `${url.pathname.replace(/\/+$/, "")}.json`;
        const response = await fetch(url.href, {
          cache: "no-store",
          credentials: "include",
          headers: { Accept: "application/json" }
        });
        if (!response.ok) {
          return [];
        }
        const data = await response.json();
        const posts = Array.isArray(data?.post_stream?.posts) ? data.post_stream.posts : [];
        const first = posts.find((post) => Number(post?.post_number) === 1) || posts[0];
        const replies = posts
          .filter((post) => post && post !== first)
          .slice()
          .sort((left, right) => (Number(right?.like_count) || 0) - (Number(left?.like_count) || 0))
          .slice(0, 2);
        return [first, ...replies].filter(Boolean).map((post) => ({
          postNumber: Math.max(0, Number(post.post_number) || 0),
          text: plainTextFromHtml(post.cooked || post.raw)
        })).filter((post) => post.text);
      } catch (_) {
        return [];
      }
    };
    const toAiPayloadWithEvidence = async (topic) => {
      const payload = toAiPayload(topic);
      if (state.ai.includeContent) {
        payload.comments = await fetchAiEvidence(topic);
      }
      return payload;
    };

    const setPosition = (position) => {
      if (!position || !Number.isFinite(position.left) || !Number.isFinite(position.top)) {
        return;
      }
      if (window.innerWidth <= 600) {
        root.style.left = "";
        root.style.top = "";
        root.style.right = "";
        root.style.bottom = "";
        return;
      }
      root.style.left = `${Math.max(8, Math.min(position.left, window.innerWidth - 80))}px`;
      root.style.top = `${Math.max(8, Math.min(position.top, window.innerHeight - 80))}px`;
      root.style.right = "auto";
      root.style.bottom = "auto";
    };

    const serializeTopic = (topic) => ({
      id: String(topic.id),
      title: topic.title,
      category: topic.category,
      excerpt: topic.excerpt,
      categoryId: topic.categoryId || 0,
      tags: topic.tags,
      users: topic.users,
      starter: topic.starter,
      latest: topic.latest,
      replies: topic.replies,
      views: topic.views,
      likes: topic.likes || 0,
      createdAt: topic.createdAt || 0,
      activityAt: topic.activityAt,
      href: topic.href,
      searchText: topic.searchText,
      pinned: Boolean(topic.pinned),
      closed: Boolean(topic.closed),
      source: "favorite"
    });

    const isFavorite = (topicOrId) => {
      const id = typeof topicOrId === "object" ? topicOrId?.id : topicOrId;
      return id !== undefined && id !== null && state.favorites.has(String(id));
    };

    const isRead = (topicOrId) => {
      const id = typeof topicOrId === "object" ? topicOrId?.id : topicOrId;
      return id !== undefined && id !== null && state.readMarks.has(String(id));
    };

    const markRead = (id) => {
      if (id === undefined || id === null || id === "") {
        return;
      }
      const key = String(id);
      if (state.readMarks.has(key)) {
        return;
      }
      state.readMarks.set(key, Date.now());
      saveReadMarks(state.readMarks);
      state.readVersion += 1;
      scheduleRefresh();
    };

    const categoryNameOf = (categoryId) => state.categories.get(Number(categoryId)) || "";

    const remoteCount = () => state.remoteMap.size;

    // 增量合并：只规范化新进来的帖子，不再每页都重建整个库。
    const upsertRemoteTopics = (topics, alreadyNormalized = false) => {
      let added = 0;
      const changed = [];
      (topics || []).forEach((topic, index) => {
        const normalized = alreadyNormalized ? topic : normalizeStoredTopic(topic, index);
        if (!normalized) {
          return;
        }
        const key = String(normalized.id);
        const previous = state.remoteMap.get(key);
        const merged = previous ? mergeTopicRecords(previous, normalized) : normalized;
        state.remoteMap.set(key, merged);
        if (!previous) {
          added += 1;
        }
        if (merged.category) {
          state.knownCategories.add(merged.category);
        }
        merged.tags.forEach((tag) => state.knownTags.add(tag));
        changed.push(merged);
      });
      if (added || changed.length) {
        state.remoteVersion += 1;
      }
      return { added, changed };
    };

    // 合并结果按数据版本缓存：observer 触发的空刷新不再反复复制上万条的 Map。
    let allTopicsCache = null;
    let allTopicsCacheKey = "";
    const getAllTopics = () => {
      const key = `${state.remoteVersion}:${state.pageVersion}`;
      if (allTopicsCache && key === allTopicsCacheKey) {
        return allTopicsCache;
      }
      const merged = new Map(state.remoteMap);
      state.topics.forEach((topic) => {
        const mapKey = String(topic.id);
        const previous = merged.get(mapKey);
        merged.set(mapKey, previous ? mergeTopicRecords(previous, topic) : topic);
      });
      allTopicsCacheKey = key;
      allTopicsCache = [...merged.values()];
      return allTopicsCache;
    };

    const collectViewTopics = () => {
      if (state.view === "ai") {
        return getAllTopics().filter(isAiSelected);
      }
      if (state.view !== "favorites") {
        return getAllTopics();
      }
      const map = new Map();
      getAllTopics().forEach((topic) => {
        if (isFavorite(topic)) {
          map.set(String(topic.id), topic);
        }
      });
      state.favorites.forEach((snapshot, id) => {
        if (!map.has(String(id))) {
          const normalized = normalizeStoredTopic({ ...snapshot, source: "favorite" }, map.size);
          if (normalized) {
            map.set(String(id), normalized);
          }
        }
      });
      return [...map.values()];
    };

    const clearRefreshTimer = () => {
      window.clearTimeout(state.refresh.timer);
      state.refresh.timer = 0;
    };

    // v2.3 起插件不再隐藏或重排原站列表，停用时只需要撤掉自己加的星标装饰。
    const removeSiteDecorations = () => {
      document.querySelectorAll(".ldtf-row-favorite").forEach((button) => button.remove());
    };

    const updateEnabledUI = () => {
      root.classList.toggle("is-disabled", !state.enabled);
      enabledToggle.setAttribute("aria-pressed", String(state.enabled));
      enabledToggle.title = state.enabled ? "停用插件" : "启用插件";
      enabledLabel.textContent = state.enabled ? "已启用" : "已停用";
      disabledBanner.setAttribute("aria-hidden", String(state.enabled));
    };

    const updateFavoriteUI = () => {
      countFavorites.textContent = String(state.favorites.size);
    };

    const updateTabsUI = () => {
      tabButtons.forEach((button) => {
        const active = button.dataset.view === state.view;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-selected", String(active));
      });
      favTools.hidden = state.view !== "favorites";
    };

    // IndexedDB 读写以前是静默失败的，用户会以为帖子已经存好；
    // 出错时把原因显示在「本地已存」那一行，而不是让它假装一切正常。
    let storageFailure = "";

    const updateStoreInfo = () => {
      if (storageFailure) {
        storeInfo.textContent = storageFailure;
        storeInfo.classList.add("is-error");
        return;
      }
      storeInfo.classList.remove("is-error");
      let earliest = 0;
      state.remoteMap.forEach((topic) => {
        if (topic.activityAt && (!earliest || topic.activityAt < earliest)) {
          earliest = topic.activityAt;
        }
      });
      storeInfo.textContent = earliest
        ? `本地已存 ${remoteCount()} 条 · 最早 ${formatRelativeTime(earliest)}`
        : `本地已存 ${remoteCount()} 条`;
    };

    const reportStorageFailure = (action, error) => {
      if (state.destroyed) {
        return;
      }
      storageFailure = `${action}失败：${asText(error?.message).trim() || "浏览器存储不可用"}`;
      updateStoreInfo();
    };

    const clearStorageFailure = () => {
      if (storageFailure) {
        storageFailure = "";
        updateStoreInfo();
      }
    };

    const updateRefreshUI = (message = "") => {
      const intervalSeconds = Math.round(state.refresh.intervalMs / 1000);
      refreshHead.textContent = `每 ${intervalSeconds} 秒合并一次最新帖子`;
      if (!state.enabled) {
        refreshStatus.textContent = "插件已停用 · 拉取已停止";
        return;
      }
      const running = state.refresh.state === "running";
      const paused = state.refresh.state === "paused";
      refreshToggle.textContent = running ? "暂停拉取" : paused ? "继续拉取" : "开始拉取";
      refreshToggle.classList.toggle("is-running", running);
      refreshToggle.classList.toggle("is-paused", paused);
      if (message) {
        refreshStatus.textContent = message;
      } else if (state.refresh.error) {
        refreshStatus.textContent = `拉取失败：${state.refresh.error}；将继续重试`;
      } else if (running && state.refresh.fetching) {
        refreshStatus.textContent = "正在拉取最新帖子…";
      } else if (running) {
        const last = state.refresh.lastFetchedAt
          ? new Date(state.refresh.lastFetchedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
          : "尚未完成";
        refreshStatus.textContent = `持续拉取中 · 每 ${intervalSeconds} 秒更新 · 上次 ${last}`;
      } else if (paused) {
        refreshStatus.textContent = "已暂停拉取 · 已获取的帖子保留";
      } else {
        refreshStatus.textContent = "未开启 · 批量获取不依赖此开关";
      }
    };

    const batchProgressPercent = () => {
      const batch = state.batch;
      if (batch.state === "completed") {
        return 100;
      }
      if (batch.state === "idle") {
        return 0;
      }
      if (!batch.cutoffAt || !batch.oldestReachedAt) {
        return batch.pagesFetched ? 5 : 2;
      }
      const total = Math.max(1, Date.now() - batch.cutoffAt);
      const covered = Math.max(0, Date.now() - batch.oldestReachedAt);
      return Math.max(3, Math.min(98, Math.round((covered / total) * 100)));
    };

    const batchCoverageText = () => {
      const batch = state.batch;
      if (!batch.cutoffAt || !batch.oldestReachedAt) {
        return "";
      }
      const coveredHours = Math.max(0, Math.round((Date.now() - batch.oldestReachedAt) / 3600000));
      const totalHours = Math.max(1, Math.round((Date.now() - batch.cutoffAt) / 3600000));
      return `时间已覆盖 ${Math.min(coveredHours, totalHours)}/${totalHours} 小时`;
    };

    const updateBatchUI = (message = "") => {
      const batch = state.batch;
      updateStoreInfo();
      if (!state.enabled) {
        batchStatus.textContent = "插件已停用 · 批量获取已暂停";
        batchProgress.style.width = "0%";
        root.classList.remove("is-batch-running");
        return;
      }
      const running = batch.state === "running";
      const paused = batch.state === "paused";
      const completed = batch.state === "completed";
      batchRange.value = String(batch.rangeDays);
      batchRange.disabled = running;
      batchToggle.textContent = running ? "暂停获取" : paused ? "继续获取" : completed ? "重新获取" : "开始批量获取";
      batchToggle.classList.toggle("is-running", running);
      batchToggle.classList.toggle("is-paused", paused);
      root.classList.toggle("is-batch-running", running);
      if (message) {
        batchStatus.textContent = message;
      } else if (batch.notice) {
        batchStatus.textContent = batch.notice;
      } else if (batch.error && !running) {
        batchStatus.textContent = `批量获取中断：${batch.error}（点击“继续获取”重试）`;
      } else if (running) {
        const coverage = batchCoverageText();
        batchStatus.textContent = `正在获取最近 ${batch.rangeDays} 天 · 第 ${batch.pagesFetched + 1} 页${coverage ? ` · ${coverage}` : ""}`;
      } else if (paused) {
        batchStatus.textContent = `已暂停 · 已获取 ${batch.pagesFetched} 页，点击“继续获取”接着抓`;
      } else if (completed) {
        batchStatus.textContent = `已完成最近 ${batch.rangeDays} 天 · 共 ${batch.pagesFetched} 页 · 新增 ${batch.topicsFetched} 条`;
      } else {
        batchStatus.textContent = "尚未开始批量获取";
      }
      batchProgress.style.width = `${batchProgressPercent()}%`;
    };

    const updateAiUI = (message = "") => {
      const ai = state.ai;
      aiRangeSelect.value = ai.range;
      aiLimitSelect.value = String(ai.limit);
      aiIncludeContent.checked = ai.includeContent;
      aiWeightInputs.forEach((input) => {
        const key = input.dataset.aiWeight;
        input.value = String(ai.weights[key] || 0);
        const output = root.querySelector(`[data-role="ai-weight-${key}"]`);
        if (output) {
          output.textContent = String(ai.weights[key] || 0);
        }
      });
      const running = ai.state === "running";
      const paused = ai.state === "paused";
      aiToggle.textContent = running ? "暂停 AI 精排" : paused ? "继续 AI 精排" : ai.config.hasApiKey ? "开始 AI 精排" : "配置 DeepSeek API";
      aiQuickAction.textContent = running ? "暂停 AI" : paused ? "继续 AI" : ai.config.hasApiKey ? "AI 精排" : "配置 AI";
      aiToggle.classList.toggle("is-running", running);
      aiToggle.classList.toggle("is-paused", paused);
      aiRangeSelect.disabled = running;
      aiLimitSelect.disabled = running;
      aiIncludeContent.disabled = running;
      aiWeightInputs.forEach((input) => { input.disabled = running; });
      root.classList.toggle("is-ai-running", running);
      if (message) {
        aiStatus.textContent = message;
      } else if (!state.enabled) {
        aiStatus.textContent = "插件已停用 · AI 精排已暂停";
      } else if (!ai.config.hasApiKey) {
        aiStatus.textContent = "尚未配置 DeepSeek API Key · 点击“配置 DeepSeek API”开始";
      } else if (ai.error) {
        aiStatus.textContent = `AI 精排暂停：${ai.error}`;
      } else if (running) {
        aiStatus.textContent = `AI 精排中 · ${ai.processed}/${ai.queueIds.length} 帖 · 缓存 ${ai.cacheHits} · ${ai.config.model}`;
      } else if (paused) {
        aiStatus.textContent = `已暂停 · ${ai.processed}/${ai.queueIds.length} 帖 · 点击“继续 AI 精排”`;
      } else if (ai.processed) {
        aiStatus.textContent = `上次完成 ${ai.processed} 帖 · 缓存 ${ai.cacheHits} · ${ai.config.model}`;
      } else {
        aiStatus.textContent = `已配置 ${ai.config.model} · ${ai.includeContent ? "将补充正文与回复" : "默认仅发送列表信息"}`;
      }
    };

    const waitForDelay = (milliseconds, signal) => new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        signal?.removeEventListener("abort", abort);
        resolve();
      }, milliseconds);
      const abort = () => {
        window.clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      };
      if (signal) {
        if (signal.aborted) {
          abort();
          return;
        }
        signal.addEventListener("abort", abort, { once: true });
      }
    });

    const fetchJson = async (url, signal) => {
      const response = await fetch(url, {
        cache: "no-store",
        credentials: "include",
        headers: { Accept: "application/json" },
        signal
      });
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("Retry-After"));
        const error = new Error("请求过于频繁");
        error.code = "rate-limit";
        error.retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter, 120) * 1000
          : RATE_LIMIT_FALLBACK_MS;
        throw error;
      }
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return response.json();
    };

    const applyCategoryNames = () => {
      if (!state.categories.size) {
        return;
      }
      const changed = [];
      state.remoteMap.forEach((topic) => {
        if (!topic.category && topic.categoryId && state.categories.has(Number(topic.categoryId))) {
          topic.category = categoryNameOf(topic.categoryId);
          topic.searchText = buildSearchText(topic);
          state.knownCategories.add(topic.category);
          changed.push(topic);
        }
      });
      if (changed.length) {
        writeRemoteTopicsToDatabase(changed).catch(() => {});
        scheduleRefresh();
      }
    };

    let categoriesPromise = null;
    const ensureCategories = (signal) => {
      if (state.categories.size) {
        return Promise.resolve();
      }
      const cached = readCachedCategories();
      if (cached && cached.size) {
        state.categories = cached;
        applyCategoryNames();
        return Promise.resolve();
      }
      if (!categoriesPromise) {
        categoriesPromise = (async () => {
          const data = await fetchJson("/site.json", signal);
          const list = Array.isArray(data?.categories) ? data.categories : [];
          if (!list.length) {
            throw new Error("分类列表为空");
          }
          const map = new Map();
          list.forEach((category) => {
            if (category && category.id !== undefined) {
              map.set(Number(category.id), asText(category.name).trim());
            }
          });
          state.categories = map;
          writeCachedCategories(map);
          applyCategoryNames();
        })().catch((error) => {
          categoriesPromise = null;
          throw error;
        });
      }
      return categoriesPromise;
    };

    const normalizeApiTopic = (raw, userMap) => {
      if (!raw || raw.id === undefined || raw.id === null) {
        return null;
      }
      const slug = asText(raw.slug).trim() || "topic";
      const posters = Array.isArray(raw.posters) ? raw.posters : [];
      const posterNames = posters.map((poster) => userMap.get(poster?.user_id)).filter(Boolean);
      const original = posters.find((poster) => /原始发帖人|original poster/i.test(asText(poster?.description)));
      const starter = userMap.get(original?.user_id) || posterNames[0] || "";
      const latest = asText(raw.last_poster_username).trim() || posterNames[posterNames.length - 1] || "";
      const users = [...posterNames];
      if (latest && !users.includes(latest)) {
        users.push(latest);
      }
      const createdAt = parseIsoTime(raw.created_at);
      const activityAt = parseIsoTime(raw.bumped_at) || parseIsoTime(raw.last_posted_at) || createdAt;
      const categoryId = Number(raw.category_id) || 0;
      return normalizeStoredTopic({
        id: raw.id,
        title: asText(raw.title).trim() || asText(raw.fancy_title).trim(),
        href: `/t/${slug}/${raw.id}`,
        category: categoryNameOf(categoryId),
        categoryId,
        excerpt: asText(raw.excerpt || raw.blurb || raw.post_excerpt || raw.topic_excerpt).replace(/\s+/g, " ").trim().slice(0, 800),
        tags: raw.tags,
        users,
        starter,
        latest,
        replies: Math.max(0, toFiniteNumber(raw.posts_count) - 1),
        views: toFiniteNumber(raw.views),
        likes: toFiniteNumber(raw.like_count),
        createdAt,
        activityAt,
        pinned: Boolean(raw.pinned || raw.pinned_globally),
        closed: Boolean(raw.closed),
        source: "remote",
        fetchedAt: Date.now()
      });
    };

    const fetchTopicsPageJson = async (page, signal) => {
      const url = page > 0
        ? `/latest.json?no_definitions=true&page=${page}`
        : "/latest.json?no_definitions=true";
      const data = await fetchJson(url, signal);
      const rawTopics = data?.topic_list?.topics;
      if (!Array.isArray(rawTopics)) {
        throw new Error("接口返回结构异常");
      }
      const userMap = new Map((Array.isArray(data?.users) ? data.users : [])
        .map((user) => [user?.id, asText(user?.username).trim()]));
      const topics = rawTopics.map((raw) => normalizeApiTopic(raw, userMap)).filter(Boolean);
      const more = asText(data?.topic_list?.more_topics_url);
      let nextPage = page + 1;
      const match = more.match(/[?&]page=(\d+)/);
      if (match) {
        nextPage = Number(match[1]);
      }
      return { topics, hasMore: Boolean(more), nextPage, mode: "json" };
    };

    const fetchTopicsPageHtml = async (page, signal) => {
      const pageUrl = page > 0 ? `${LATEST_PATH}?page=${page}` : LATEST_PATH;
      const response = await fetch(pageUrl, {
        cache: "no-store",
        credentials: "include",
        headers: { Accept: "text/html" },
        signal
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const html = await response.text();
      const fetchedDocument = new DOMParser().parseFromString(html, "text/html");
      const topics = getRowsFrom(fetchedDocument).map((row, index) => {
        const topic = readTopicFromRow(row, index);
        topic.row = null;
        topic.source = "remote";
        return topic;
      });
      return { topics, hasMore: topics.length > 0, nextPage: page + 1, mode: "html" };
    };

    const fetchTopicsPage = async (page, signal) => {
      try {
        return await fetchTopicsPageJson(page, signal);
      } catch (error) {
        if (error?.name === "AbortError" || error?.code === "rate-limit") {
          throw error;
        }
        try {
          const fallback = await fetchTopicsPageHtml(page, signal);
          if (fallback.topics.length) {
            return fallback;
          }
        } catch (fallbackError) {
          if (fallbackError?.name === "AbortError") {
            throw fallbackError;
          }
        }
        throw error;
      }
    };

    const persistTopics = (topics) => {
      writeRemoteTopicsToDatabase(topics).then(clearStorageFailure, (error) => {
        reportStorageFailure("保存帖子到本地数据库", error);
      });
    };

    const mergeFetchedTopics = (topics) => {
      const { added, changed } = upsertRemoteTopics(topics);
      persistTopics(changed);
      // 批量抓取进行中把列表刷新降频到 1.2s 一次，进度条走 updateBatchUI 不受影响；
      // 抓取几百页时不再每页都全量重排渲染一遍。
      scheduleRefresh(state.batch.state === "running" ? 1200 : 200);
      return added;
    };

    const fetchLatestTopics = async () => {
      if (state.destroyed || !state.enabled || state.refresh.state !== "running" || state.refresh.fetching) {
        return;
      }
      state.refresh.fetching = true;
      state.refresh.error = "";
      const controller = new AbortController();
      state.refresh.abortController = controller;
      updateRefreshUI();
      try {
        ensureCategories(controller.signal).catch(() => {});
        const { topics } = await fetchTopicsPage(0, controller.signal);
        if (!topics.length) {
          throw new Error("未获取到主题列表");
        }
        // 给持续拉取时新出现的帖子打「新」标（批量获取不打，避免全量刷屏）。
        if (state.hydrated && state.remoteMap.size > 0) {
          const now = Date.now();
          topics.forEach((topic) => {
            if (!state.remoteMap.has(String(topic.id))) {
              topic.freshAt = now;
            }
          });
        }
        mergeFetchedTopics(topics);
        state.refresh.lastFetchedAt = Date.now();
        saveSettings(state);
        state.refresh.error = "";
      } catch (error) {
        if (error?.name !== "AbortError") {
          state.refresh.error = error?.code === "rate-limit" ? "站点限流，稍后自动重试" : (error?.message || "网络错误");
        }
      } finally {
        state.refresh.fetching = false;
        if (state.refresh.abortController === controller) {
          state.refresh.abortController = null;
        }
        updateRefreshUI();
        schedulePoll();
      }
    };

    // 批量获取期间持续拉取被临时切到暂停，批量一结束就要还原，
    // 否则用户自己开的开关会被静默关掉而没有任何提示。
    const resumeAutoPausedRefresh = () => {
      const refresh = state.refresh;
      if (!refresh.autoPaused || state.destroyed || !state.enabled) {
        return;
      }
      refresh.autoPaused = false;
      if (refresh.state !== "paused") {
        return;
      }
      refresh.state = "running";
      saveSettings(state);
      updateRefreshUI("批量获取已结束，持续拉取已自动恢复");
      fetchLatestTopics();
    };

    const fetchBatchTopics = async () => {
      const batch = state.batch;
      if (state.destroyed || !state.enabled || batch.state !== "running" || batch.fetching) {
        return;
      }
      batch.fetching = true;
      batch.error = "";
      batch.notice = "";
      const controller = new AbortController();
      batch.abortController = controller;
      if (!batch.cutoffAt) {
        // 兼容 2.5.1 及更早版本遗留的、没有锚定过截止时间的任务。
        batch.cutoffAt = Date.now() - batch.rangeDays * DAY_MS;
      }
      let rateLimitRetries = 0;
      let htmlSignature = "";
      updateBatchUI();
      try {
        await ensureCategories(controller.signal).catch(() => {});
        // 暂停很久后继续时，先补抓一次最新页，避免漏掉暂停期间冒出来的新帖。
        if (batch.topUp) {
          batch.topUp = false;
          try {
            const topUpResult = await fetchTopicsPage(0, controller.signal);
            if (topUpResult.topics.length) {
              batch.topicsFetched += mergeFetchedTopics(topUpResult.topics);
            }
          } catch (topUpError) {
            if (topUpError?.name === "AbortError") {
              throw topUpError;
            }
          }
        }
        while (!state.destroyed && state.enabled && batch.state === "running") {
          if (batch.pagesFetched >= MAX_BATCH_PAGES) {
            batch.state = "paused";
            batch.error = `已达到安全上限 ${MAX_BATCH_PAGES} 页，请缩小时间范围后继续`;
            break;
          }
          const page = batch.nextPage;
          let result;
          try {
            result = await fetchTopicsPage(page, controller.signal);
          } catch (error) {
            if (error?.code === "rate-limit" && rateLimitRetries < MAX_RATE_LIMIT_RETRIES) {
              rateLimitRetries += 1;
              const waitSeconds = Math.ceil(error.retryAfterMs / 1000);
              batch.notice = `站点限流，等待 ${waitSeconds} 秒后自动继续（第 ${rateLimitRetries} 次）`;
              updateBatchUI();
              await waitForDelay(error.retryAfterMs, controller.signal);
              batch.notice = "";
              continue;
            }
            throw error;
          }
          rateLimitRetries = 0;
          const { topics, hasMore, nextPage, mode } = result;
          if (!topics.length) {
            if (page === 0) {
              throw new Error("未获取到主题列表");
            }
            batch.state = "completed";
            break;
          }
          if (mode === "html") {
            const signature = topics.map((topic) => String(topic.id)).join(",");
            if (signature && signature === htmlSignature) {
              batch.state = "completed";
              break;
            }
            htmlSignature = signature;
          }
          batch.topicsFetched += mergeFetchedTopics(topics);
          batch.pagesFetched += 1;
          batch.nextPage = Number.isFinite(nextPage) ? nextPage : page + 1;
          const regularTopics = topics.filter((topic) => !topic.pinned && topic.activityAt);
          const oldestActivity = regularTopics.length ? Math.min(...regularTopics.map((topic) => topic.activityAt)) : 0;
          if (oldestActivity) {
            batch.oldestReachedAt = batch.oldestReachedAt
              ? Math.min(batch.oldestReachedAt, oldestActivity)
              : oldestActivity;
          }
          saveSettings(state);
          updateBatchUI();
          if (oldestActivity && oldestActivity <= batch.cutoffAt) {
            batch.state = "completed";
            break;
          }
          if (!hasMore) {
            batch.state = "completed";
            break;
          }
          await waitForDelay(BULK_PAGE_DELAY_MS, controller.signal);
        }
      } catch (error) {
        if (error?.name !== "AbortError") {
          batch.error = error?.code === "rate-limit" ? "站点限流持续，请稍后再继续" : (error?.message || "网络错误");
          batch.state = "paused";
          batch.pausedAt = Date.now();
        }
      } finally {
        batch.fetching = false;
        batch.notice = "";
        if (batch.abortController === controller) {
          batch.abortController = null;
        }
        saveSettings(state);
        updateBatchUI();
        scheduleRefresh();
        if (batch.state !== "running") {
          resumeAutoPausedRefresh();
        }
      }
    };

    const startBatch = (restart) => {
      const batch = state.batch;
      if (restart || batch.state === "completed" || batch.state === "idle") {
        batch.nextPage = 0;
        batch.pagesFetched = 0;
        batch.topicsFetched = 0;
        batch.oldestReachedAt = 0;
        batch.topUp = false;
        // 只在开新任务时锚定截止时间：继续旧任务必须沿用原来的时间窗口，
        // 否则暂停越久窗口越短，会漏掉范围内更早的帖子。
        batch.cutoffAt = Date.now() - batch.rangeDays * DAY_MS;
      } else if (batch.pausedAt && Date.now() - batch.pausedAt > BATCH_TOPUP_AFTER_MS) {
        batch.topUp = true;
      }
      batch.pausedAt = 0;
      batch.state = "running";
      batch.error = "";
      // 批量获取时暂停持续拉取，避免同时请求触发限流；批量结束后自动恢复。
      if (state.refresh.state === "running") {
        state.refresh.state = "paused";
        state.refresh.autoPaused = true;
        clearRefreshTimer();
        state.refresh.abortController?.abort();
      }
      // 自动把时间筛选对齐到获取范围，获取完成即看到范围内的帖子。
      state.filters.timeRange = String(batch.rangeDays * 24);
      syncInputs();
      saveSettings(state);
      updateBatchUI();
      updateRefreshUI();
      fetchBatchTopics();
    };

    const toggleBatchFetch = () => {
      if (!state.enabled) {
        return;
      }
      if (state.batch.state === "running") {
        state.batch.state = "paused";
        state.batch.pausedAt = Date.now();
        state.batch.abortController?.abort();
        saveSettings(state);
        updateBatchUI();
        return;
      }
      startBatch(state.batch.state === "completed");
    };

    const clearHistory = () => {
      const storedCount = remoteCount();
      const scoredCount = state.ai.assessments.size;
      if (storedCount || scoredCount) {
        const detail = scoredCount
          ? `${storedCount} 条本地帖子和 ${scoredCount} 条 AI 评分`
          : `${storedCount} 条本地帖子`;
        if (!window.confirm(`确定清空${detail}吗？\n\n收藏不会被删除，但重新浏览需要再批量获取一次。`)) {
          return;
        }
      }
      state.batch.abortController?.abort();
      state.remoteMap.clear();
      valueScoreCache.clear();
      state.remoteVersion += 1;
      state.knownCategories.clear();
      state.knownTags.clear();
      state.batch.state = "idle";
      state.batch.nextPage = 0;
      state.batch.pagesFetched = 0;
      state.batch.topicsFetched = 0;
      state.batch.oldestReachedAt = 0;
      state.batch.pausedAt = 0;
      state.batch.cutoffAt = 0;
      state.batch.topUp = false;
      state.batch.error = "";
      state.resultPage = 1;
      try {
        localStorage.removeItem(LEGACY_REMOTE_TOPICS_KEY);
      } catch (_) {}
      clearRemoteTopicsDatabase().catch((error) => reportStorageFailure("清空帖子缓存", error));
      resetAiProgress();
      clearAiAssessmentsDatabase().catch((error) => reportStorageFailure("清空 AI 评分", error));
      saveSettings(state);
      updateBatchUI();
      updateAiUI("帖子数据和 AI 评分已清空");
      scheduleRefresh();
    };

    const refreshAiConfig = async () => {
      try {
        const config = await runtimeMessage({ type: "ldtf-ai-config:get" });
        state.ai.config = {
          hasApiKey: Boolean(config?.hasApiKey),
          model: asText(config?.model).trim() || "deepseek-chat"
        };
        state.ai.error = "";
      } catch (error) {
        state.ai.config = { hasApiKey: false, model: "deepseek-chat" };
        state.ai.error = error?.message || "无法读取 DeepSeek 设置";
      }
      updateAiUI();
      scheduleRefresh();
      return state.ai.config;
    };

    const openAiSettings = async () => {
      try {
        await runtimeMessage({ type: "ldtf-ai-config:open" });
      } catch (error) {
        state.ai.error = error?.message || "无法打开 DeepSeek 设置";
        updateAiUI();
      }
    };

    const VIEW_LABELS = {
      all: "全部帖子",
      favorites: "收藏",
      "high-value": "高价值",
      ai: "AI 精选"
    };

    // 与 refresh() 用同一套取数逻辑：「当前筛选结果」必须等于用户此刻看到的列表，
    // 因此收藏 / 高价值 / AI 精选这三个页签自身的约束也要一起生效。
    const collectAiCandidates = () => {
      const requireFavorite = state.view === "favorites";
      const requireHighValue = state.view === "high-value";
      const context = buildFilterContext();
      let candidates = collectViewTopics().filter((topic) => matchesContext(topic, context, {
        ignoreTime: requireFavorite,
        requireHighValue
      }));
      if (state.ai.range === "high-value") {
        candidates = candidates.filter((topic) => valueScoreOf(topic).score >= state.valueThreshold);
      }
      if (state.ai.range === "unscored") {
        candidates = candidates.filter((topic) => !aiAssessmentOf(topic));
      }
      return candidates
        .slice()
        .sort((left, right) => valueScoreOf(right).score - valueScoreOf(left).score || (right.activityAt || 0) - (left.activityAt || 0))
        .slice(0, state.ai.limit);
    };

    const requestAiBatch = async (topics) => {
      const payloadTopics = [];
      for (let index = 0; index < topics.length; index += 1) {
        payloadTopics.push(await toAiPayloadWithEvidence(topics[index]));
      }
      let lastError = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          return await runtimeMessage({
            type: "ldtf-ai-score-batch",
            payload: { topics: payloadTopics }
          });
        } catch (error) {
          lastError = error;
          if (attempt < 2) {
            await new Promise((resolve) => window.setTimeout(resolve, 1000 * (attempt + 1)));
          }
        }
      }
      throw lastError || new Error("DeepSeek 请求失败");
    };

    const persistAiResult = async (result, topics) => {
      const topicById = new Map(topics.map((topic) => [String(topic.id), topic]));
      const savedAt = Date.now();
      const records = (result?.assessments || []).map((assessment) => {
        const topic = topicById.get(String(assessment.topicId));
        if (!topic) {
          return null;
        }
        return {
          ...assessment,
          topicId: String(assessment.topicId),
          fingerprint: aiFingerprintOf(topic),
          model: asText(result?.model).trim() || state.ai.config.model,
          promptVersion: AI_PROMPT_VERSION,
          scoredAt: savedAt
        };
      }).filter(Boolean);
      records.forEach((record) => state.ai.assessments.set(record.topicId, record));
      await writeAiAssessmentsToDatabase(records);
      return records.length;
    };

    const runAiRanking = async () => {
      const ai = state.ai;
      if (ai.fetching || ai.state !== "running" || state.destroyed || !state.enabled) {
        return;
      }
      ai.fetching = true;
      ai.error = "";
      updateAiUI();
      try {
        while (!state.destroyed && state.enabled && ai.state === "running" && ai.queueIndex < ai.queueIds.length) {
          const idBatch = ai.queueIds.slice(ai.queueIndex, ai.queueIndex + AI_BATCH_SIZE);
          const topicsById = new Map(getAllTopics().map((topic) => [String(topic.id), topic]));
          const batchTopics = idBatch.map((id) => topicsById.get(String(id))).filter(Boolean);
          const cachedTopics = batchTopics.filter((topic) => aiAssessmentOf(topic));
          ai.cacheHits += cachedTopics.length;
          const pendingTopics = batchTopics.filter((topic) => !aiAssessmentOf(topic));
          if (pendingTopics.length) {
            const result = await requestAiBatch(pendingTopics);
            const stored = await persistAiResult(result, pendingTopics);
            if (stored !== pendingTopics.length) {
              throw new Error("AI 评分结果保存不完整");
            }
            ai.promptTokens += Number(result?.usage?.promptTokens) || 0;
            ai.completionTokens += Number(result?.usage?.completionTokens) || 0;
          }
          ai.queueIndex += idBatch.length;
          ai.processed += idBatch.length;
          saveSettings(state);
          updateAiUI();
          scheduleRefresh(120);
        }
        if (!state.destroyed && ai.state === "running" && ai.queueIndex >= ai.queueIds.length) {
          ai.state = "idle";
          ai.error = "";
          saveSettings(state);
          updateAiUI(`AI 精排完成 · ${ai.processed} 帖 · 缓存 ${ai.cacheHits} · Token ${ai.promptTokens + ai.completionTokens}`);
        }
      } catch (error) {
        if (!state.destroyed) {
          ai.state = "paused";
          ai.error = error?.message || "AI 精排失败";
          saveSettings(state);
          updateAiUI();
        }
      } finally {
        ai.fetching = false;
        if (!state.destroyed) {
          updateAiUI();
          scheduleRefresh();
        }
      }
    };

    const startAiRanking = async (resume = false) => {
      if (!state.enabled) {
        return;
      }
      const config = await refreshAiConfig();
      if (!config.hasApiKey) {
        await openAiSettings();
        return;
      }
      const ai = state.ai;
      if (!resume) {
        const candidates = collectAiCandidates();
        if (!candidates.length) {
          const viewLabel = VIEW_LABELS[state.view] || "当前";
          ai.error = `「${viewLabel}」页签在当前筛选与范围下没有可精排的帖子`;
          updateAiUI();
          return;
        }
        ai.queueIds = candidates.map((topic) => String(topic.id));
        ai.queueIndex = 0;
        ai.processed = 0;
        ai.cacheHits = 0;
        ai.promptTokens = 0;
        ai.completionTokens = 0;
      }
      ai.state = "running";
      ai.error = "";
      saveSettings(state);
      updateAiUI();
      runAiRanking();
    };

    const toggleAiRanking = () => {
      if (state.ai.state === "running") {
        state.ai.state = "paused";
        saveSettings(state);
        updateAiUI("当前批次完成后暂停");
        return;
      }
      const resumable = state.ai.state === "paused" && state.ai.queueIndex < state.ai.queueIds.length;
      startAiRanking(resumable);
    };

    const resetAiProgress = () => {
      state.ai.state = "idle";
      state.ai.queueIds = [];
      state.ai.queueIndex = 0;
      state.ai.processed = 0;
      state.ai.cacheHits = 0;
      state.ai.promptTokens = 0;
      state.ai.completionTokens = 0;
      state.ai.error = "";
      state.ai.assessments.clear();
    };

    const clearAiAssessments = () => {
      const scoredCount = state.ai.assessments.size;
      if (scoredCount && !window.confirm(`确定清除 ${scoredCount} 条 AI 评分吗？\n\n再次精排这些帖子会重新消耗 DeepSeek Token。`)) {
        return;
      }
      resetAiProgress();
      clearAiAssessmentsDatabase().catch((error) => reportStorageFailure("清除 AI 评分", error));
      saveSettings(state);
      updateAiUI("AI 评分已清除");
      scheduleRefresh();
    };

    const schedulePoll = () => {
      clearRefreshTimer();
      if (state.destroyed || !state.enabled || state.refresh.state !== "running") {
        return;
      }
      state.refresh.timer = window.setTimeout(fetchLatestTopics, state.refresh.intervalMs);
    };

    const toggleRefresh = () => {
      if (!state.enabled) {
        return;
      }
      if (state.refresh.state !== "running" && state.batch.state === "running") {
        updateRefreshUI("批量获取进行中，完成后再开启持续拉取");
        return;
      }
      state.refresh.state = state.refresh.state === "running" ? "paused" : "running";
      // 用户手动接管后，批量结束时不再自动改动这个开关。
      state.refresh.autoPaused = false;
      saveSettings(state);
      updateRefreshUI();
      if (state.refresh.state === "running") {
        fetchLatestTopics();
      } else {
        clearRefreshTimer();
        state.refresh.abortController?.abort();
      }
    };

    const setEnabled = (enabled) => {
      state.enabled = enabled;
      if (!enabled) {
        clearRefreshTimer();
        state.refresh.abortController?.abort();
        state.batch.abortController?.abort();
        if (state.ai.state === "running") {
          state.ai.state = "paused";
        }
        removeSiteDecorations();
      }
      updateEnabledUI();
      updateRefreshUI();
      updateBatchUI();
      updateAiUI();
      saveSettings(state);
      if (enabled) {
        syncSiteRows();
        scheduleRefresh();
        if (state.refresh.state === "running") {
          fetchLatestTopics();
        }
        if (state.batch.state === "running") {
          fetchBatchTopics();
        } else {
          resumeAutoPausedRefresh();
        }
      }
    };

    const toggleFavorite = (id) => {
      const key = String(id);
      if (state.favorites.has(key)) {
        state.favorites.delete(key);
      } else {
        const topic = getAllTopics().find((item) => String(item.id) === key);
        if (topic) {
          state.favorites.set(key, { ...serializeTopic(topic), favoritedAt: Date.now() });
        }
      }
      saveFavorites(state.favorites);
      updateFavoriteUI();
      state.favVersion += 1;
      decorateRows(state.topics);
      scheduleRefresh();
    };

    const exportFavorites = () => {
      if (!state.favorites.size) {
        favHint.textContent = "还没有收藏可导出";
        return;
      }
      try {
        const payload = {
          app: "ld-topic-finder",
          version: 2,
          exportedAt: new Date().toISOString(),
          favorites: [...state.favorites.values()]
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
        anchor.href = url;
        anchor.download = `linuxdo-favorites-${stamp}.json`;
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        favHint.textContent = `已导出 ${state.favorites.size} 条收藏`;
      } catch (_) {
        favHint.textContent = "导出失败，浏览器不支持下载";
      }
    };

    const importFavorites = async (file) => {
      try {
        const parsed = JSON.parse(await file.text());
        const entries = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.favorites)
            ? parsed.favorites
            : [];
        let added = 0;
        let noteFilled = 0;
        entries.forEach((entry) => {
          const normalized = normalizeStoredTopic({ ...entry, source: "favorite" });
          if (!normalized) {
            return;
          }
          const key = String(normalized.id);
          const importedNote = asText(entry?.note).trim();
          const existing = state.favorites.get(key);
          if (!existing) {
            state.favorites.set(key, {
              ...serializeTopic(normalized),
              favoritedAt: Number(entry?.favoritedAt) || Date.now(),
              note: importedNote
            });
            added += 1;
            return;
          }
          // 已经收藏过的帖子不覆盖当前备注，只补上本地还空着的那些。
          if (importedNote && !asText(existing.note).trim()) {
            existing.note = importedNote;
            noteFilled += 1;
          }
        });
        saveFavorites(state.favorites);
        updateFavoriteUI();
        state.favVersion += 1;
        decorateRows(state.topics);
        scheduleRefresh();
        const summary = [
          added ? `新增 ${added} 条收藏` : "",
          noteFilled ? `补齐 ${noteFilled} 条备注` : ""
        ].filter(Boolean);
        favHint.textContent = summary.length ? `已导入：${summary.join("，")}` : "没有新的收藏或备注可导入";
      } catch (_) {
        favHint.textContent = "导入失败：不是有效的收藏 JSON 文件";
      }
    };

    const syncInputs = () => {
      filterInputs.forEach((input) => {
        const value = state.filters[input.dataset.filter];
        if (input.type === "checkbox") {
          input.checked = Boolean(value);
        } else if (value !== undefined && value !== null) {
          input.value = value;
        }
      });
      batchRange.value = String(state.batch.rangeDays);
      pageSizeSelect.value = String(state.resultPageSize);
      valueThresholdSelect.value = String(state.valueThreshold);
      pollIntervalSelect.value = String(state.refresh.intervalMs);
      applyTheme();
      root.classList.toggle("is-advanced-open", state.advancedOpen);
      advancedPanel.setAttribute("aria-hidden", String(!state.advancedOpen));
      root.querySelector('[data-action="toggle-advanced"]').setAttribute("aria-expanded", String(state.advancedOpen));
      root.querySelector(".ldtf-chevron").textContent = state.advancedOpen ? "⌃" : "⌄";
      root.querySelectorAll("[data-keyword-mode]").forEach((button) => {
        const active = button.dataset.keywordMode === state.filters.keywordMode;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", String(active));
      });
      root.querySelectorAll("[data-search-scope]").forEach((button) => {
        const active = button.dataset.searchScope === state.filters.searchScope;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", String(active));
      });
      updateEnabledUI();
      renderQueryChips();
      updateAdvancedCount();
      updateFavoriteUI();
      updateTabsUI();
      updateRefreshUI();
      updateBatchUI();
      updateAiUI();
    };

    const removeToken = (value, token) => parseQueryTokens(value)
      .filter((item) => normalize(item) !== normalize(token))
      .join(" ");

    const renderQueryChips = () => {
      // 与 buildFilterContext 保持一致：孤立的 "-" 既不搜也不排除，不给它出词块。
      const includeTokens = parseQueryTokens(state.filters.keyword).filter((item) => !item.startsWith("-"));
      const inlineExcludeTokens = parseQueryTokens(state.filters.keyword)
        .filter((item) => item.startsWith("-") && item.length > 1)
        .map((item) => item.slice(1));
      const excludeTokens = [...inlineExcludeTokens, ...parseQueryTokens(state.filters.exclude)];
      const chips = [
        ...includeTokens.map((item) => ({ label: item, source: "keyword", token: item, kind: "include" })),
        ...excludeTokens.map((item) => ({ label: item, source: "exclude", token: item, kind: "exclude" }))
      ];
      queryChips.replaceChildren();
      if (!chips.length) {
        const empty = document.createElement("span");
        empty.className = "ldtf-chip-empty";
        empty.textContent = "搜索词会显示在这里，可单独移除";
        queryChips.appendChild(empty);
        return;
      }
      chips.forEach((chip) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `ldtf-chip ${chip.kind === "exclude" ? "is-exclude" : ""}`;
        button.dataset.chipRemove = chip.source;
        button.dataset.chipToken = chip.token;
        button.title = `移除 ${chip.label}`;
        const label = document.createElement("span");
        label.textContent = `${chip.kind === "exclude" ? "−" : ""}${chip.label}`;
        const close = document.createElement("b");
        close.textContent = "×";
        button.append(label, close);
        queryChips.appendChild(button);
      });
    };

    const updateAdvancedCount = () => {
      const filters = state.filters;
      const count = [
        filters.exclude,
        filters.category,
        filters.tag,
        filters.author,
        filters.blockedUsers,
        filters.minReplies,
        filters.minViews,
        filters.timeRange !== "all",
        filters.timeBasis !== "activity",
        filters.hidePinned
      ].filter(Boolean).length;
      advancedCount.textContent = `${count} 项`;
      advancedCount.classList.toggle("is-active", count > 0);
    };

    let datalistSignature = "";
    const updateDatalists = () => {
      state.categories.forEach((name) => {
        if (name) {
          state.knownCategories.add(name);
        }
      });
      // 只有分类/标签集合发生变化时才重建 datalist，避免每次刷新都做全量排序和 DOM 替换。
      const signature = `${state.knownCategories.size}:${state.knownTags.size}`;
      if (signature === datalistSignature) {
        return;
      }
      datalistSignature = signature;
      const categories = [...state.knownCategories].sort((a, b) => a.localeCompare(b, "zh-CN"));
      const tags = [...state.knownTags].sort((a, b) => a.localeCompare(b, "zh-CN"));
      const categoryOptions = root.querySelector("#ldtf-category-options");
      const tagOptions = root.querySelector("#ldtf-tag-options");
      categoryOptions.replaceChildren(...categories.map((item) => {
        const option = document.createElement("option");
        option.value = item;
        return option;
      }));
      tagOptions.replaceChildren(...tags.slice(0, 400).map((item) => {
        const option = document.createElement("option");
        option.value = item;
        return option;
      }));
    };

    const decorateRows = (topics) => {
      topics.forEach((topic) => {
        if (!topic.row) {
          return;
        }
        const titleAnchor = topic.row.querySelector("a.raw-topic-link, .title");
        const cell = titleAnchor?.closest(".main-link");
        if (!cell) {
          return;
        }
        let button = cell.querySelector(".ldtf-row-favorite");
        if (!button) {
          button = document.createElement("button");
          button.type = "button";
          button.className = "ldtf-row-favorite";
          titleAnchor.insertAdjacentElement("afterend", button);
        }
        // 只在内容变化时写 DOM，避免触发 MutationObserver 导致刷新循环。
        const starText = isFavorite(topic) ? "★" : "☆";
        const starTitle = isFavorite(topic) ? "取消收藏" : "收藏帖子";
        if (button.dataset.favoriteId !== String(topic.id)) {
          button.dataset.favoriteId = String(topic.id);
        }
        if (button.textContent !== starText) {
          button.textContent = starText;
        }
        button.classList.toggle("is-active", isFavorite(topic));
        if (button.getAttribute("aria-pressed") !== String(isFavorite(topic))) {
          button.setAttribute("aria-pressed", String(isFavorite(topic)));
        }
        if (button.title !== starTitle) {
          button.title = starTitle;
          button.setAttribute("aria-label", starTitle);
        }
      });
    };

    const topicTimeFor = (topic) => {
      if (state.filters.timeBasis === "created") {
        return topic.createdAt || topic.activityAt || 0;
      }
      return topic.activityAt || topic.createdAt || 0;
    };

    // 每次刷新只把筛选条件编译一次，避免对每条帖子重复解析输入框（万条级数据的主要卡顿来源）。
    const buildFilterContext = () => {
      const filters = state.filters;
      const queryTokens = parseQueryTokens(filters.keyword);
      // 孤立的 "-" 既不是搜索词也不是排除词，直接丢掉；
      // 以前它会被当成关键词，而几乎所有链接都含 "-"，等于筛选失效。
      const keywords = queryTokens
        .filter((token) => !token.startsWith("-"))
        .map(normalize)
        .filter(Boolean);
      const inlineExcluded = queryTokens
        .filter((token) => token.startsWith("-") && token.length > 1)
        .map((token) => normalize(token.slice(1)));
      const excluded = [...inlineExcluded, ...parseQueryTokens(filters.exclude).map(normalize)].filter(Boolean);
      const minRepliesRaw = Number(filters.minReplies);
      const minViewsRaw = Number(filters.minViews);
      const hours = Number(filters.timeRange);
      return {
        keywords,
        excluded,
        anyMode: filters.keywordMode === "any",
        titleOnly: filters.searchScope === "title",
        categories: splitTokens(filters.category),
        tags: splitTokens(filters.tag),
        authors: splitTokens(filters.author),
        blocked: splitTokens(filters.blockedUsers),
        minReplies: filters.minReplies !== "" && Number.isFinite(minRepliesRaw) ? minRepliesRaw : -1,
        minViews: filters.minViews !== "" && Number.isFinite(minViewsRaw) ? minViewsRaw : -1,
        hidePinned: Boolean(filters.hidePinned),
        hideRead: Boolean(filters.hideRead),
        cutoffAt: Number.isFinite(hours) && hours > 0 ? Date.now() - hours * 60 * 60 * 1000 : 0,
        basisCreated: filters.timeBasis === "created"
      };
    };

    const matchesContext = (topic, context, options = {}) => {
      if (options.requireFavorite && !isFavorite(topic)) {
        return false;
      }
      if (options.requireHighValue && valueScoreOf(topic).score < state.valueThreshold) {
        return false;
      }
      if (context.hideRead && isRead(topic)) {
        return false;
      }
      let text = topic.searchText;
      if (context.titleOnly) {
        // 标题小写串按需缓存在内存对象上，不写入存储。
        if (topic.titleLower === undefined) {
          topic.titleLower = normalize(topic.title);
        }
        text = topic.titleLower;
      }
      if (context.keywords.length) {
        let hit = context.anyMode
          ? context.keywords.some((token) => text.includes(token))
          : context.keywords.every((token) => text.includes(token));
        if (!hit && !context.titleOnly) {
          // 收藏备注也参与关键词搜索。
          const note = state.favorites.get(String(topic.id))?.note;
          if (note) {
            const noteLower = normalize(note);
            hit = context.anyMode
              ? context.keywords.some((token) => noteLower.includes(token))
              : context.keywords.every((token) => text.includes(token) || noteLower.includes(token));
          }
        }
        if (!hit) {
          return false;
        }
      }
      if (context.excluded.length) {
        // 备注参与关键词搜索，排除词也必须查备注，否则同一个词在两边表现不一致。
        const noteLower = !context.titleOnly && state.favorites.size
          ? normalize(state.favorites.get(String(topic.id))?.note)
          : "";
        for (let index = 0; index < context.excluded.length; index += 1) {
          const token = context.excluded[index];
          if (text.includes(token) || (noteLower && noteLower.includes(token))) {
            return false;
          }
        }
      }
      if (context.blocked.length && topic.users.some((user) => {
        const lower = normalize(user);
        return context.blocked.some((token) => lower.includes(token));
      })) {
        return false;
      }
      if (context.categories.length) {
        const category = normalize(topic.category);
        if (!context.categories.some((token) => category.includes(token))) {
          return false;
        }
      }
      if (context.tags.length && !context.tags.some((token) => topic.tags.some((tag) => normalize(tag).includes(token)))) {
        return false;
      }
      if (context.authors.length && !context.authors.some((token) => topic.users.some((user) => normalize(user).includes(token)))) {
        return false;
      }
      if (context.minReplies >= 0 && topic.replies < context.minReplies) {
        return false;
      }
      if (context.minViews >= 0 && topic.views < context.minViews) {
        return false;
      }
      if (context.hidePinned && topic.pinned) {
        return false;
      }
      if (!options.ignoreTime && context.cutoffAt) {
        const reference = context.basisCreated
          ? (topic.createdAt || topic.activityAt || 0)
          : (topic.activityAt || topic.createdAt || 0);
        if (reference && reference < context.cutoffAt) {
          return false;
        }
      }
      return true;
    };

    const getHeatScore = (topic, now) => {
      const replyScore = Math.log10(topic.replies + 1) * 65;
      const viewScore = Math.log10(topic.views + 1) * 25;
      const likeScore = Math.log10((topic.likes || 0) + 1) * 15;
      const ageHours = topic.activityAt ? Math.max(0, (now - topic.activityAt) / 3600000) : 720;
      const freshnessScore = Math.max(0, 20 - Math.min(ageHours, 240) / 12);
      return replyScore + viewScore + likeScore + freshnessScore;
    };

    const sortTopics = (topics) => {
      const sort = state.filters.sort;
      const list = topics.slice();
      const activityOf = (topic) => topic.activityAt || topic.createdAt || 0;
      const createdOf = (topic) => topic.createdAt || topic.activityAt || 0;
      if (sort === "heat") {
        // 热度分逐条缓存，避免排序比较函数里反复算对数。
        const now = Date.now();
        const scores = new Map();
        const scoreOf = (topic) => {
          let score = scores.get(topic);
          if (score === undefined) {
            score = getHeatScore(topic, now);
            scores.set(topic, score);
          }
          return score;
        };
        return list.sort((left, right) => scoreOf(right) - scoreOf(left) || activityOf(right) - activityOf(left));
      }
      if (sort === "value") {
        const scores = new Map();
        const scoreOf = (topic) => {
          let score = scores.get(topic);
          if (score === undefined) {
            score = valueScoreOf(topic).score;
            scores.set(topic, score);
          }
          return score;
        };
        return list.sort((left, right) => scoreOf(right) - scoreOf(left) || activityOf(right) - activityOf(left));
      }
      if (sort === "ai") {
        return list.sort((left, right) => aiScoreOf(aiAssessmentOf(right)) - aiScoreOf(aiAssessmentOf(left)) || activityOf(right) - activityOf(left));
      }
      if (sort === "replies") {
        return list.sort((left, right) => right.replies - left.replies || activityOf(right) - activityOf(left));
      }
      if (sort === "views") {
        return list.sort((left, right) => right.views - left.views || activityOf(right) - activityOf(left));
      }
      if (sort === "created") {
        return list.sort((left, right) => createdOf(right) - createdOf(left) || activityOf(right) - activityOf(left));
      }
      return list.sort((left, right) => activityOf(right) - activityOf(left) || left.index - right.index);
    };

    const appendHighlightedText = (container, value, tokens) => {
      const cleanTokens = tokens
        .map((token) => token.replace(/^[-+]/, ""))
        .filter(Boolean)
        .sort((left, right) => right.length - left.length);
      if (!cleanTokens.length) {
        container.textContent = asText(value);
        return;
      }
      const pattern = new RegExp(cleanTokens.map(escapeRegExp).join("|"), "gi");
      let lastIndex = 0;
      asText(value).replace(pattern, (match, offset) => {
        if (offset > lastIndex) {
          container.appendChild(document.createTextNode(asText(value).slice(lastIndex, offset)));
        }
        const mark = document.createElement("mark");
        mark.textContent = match;
        container.appendChild(mark);
        lastIndex = offset + match.length;
        return match;
      });
      if (lastIndex < asText(value).length) {
        container.appendChild(document.createTextNode(asText(value).slice(lastIndex)));
      }
    };

    const createResultElement = (topic) => {
      const wrapper = document.createElement("div");
      const read = isRead(topic);
      const fresh = !read && topic.freshAt && Date.now() - topic.freshAt < FRESH_BADGE_MS;
      const value = valueScoreOf(topic);
      const isHighValue = value.score >= state.valueThreshold;
      const aiAssessment = aiAssessmentOf(topic);
      const aiScore = aiScoreOf(aiAssessment);
      wrapper.className = `ldtf-result ${topic.source === "favorite" ? "is-saved-only" : ""} ${read ? "is-read" : ""} ${isHighValue ? "is-high-value" : ""} ${isAiSelected(topic) ? "is-ai-selected" : ""}`;
      wrapper.dataset.topicId = String(topic.id);
      wrapper.dataset.valueScore = String(value.score);

      const link = document.createElement("a");
      link.className = "ldtf-result-link";
      link.href = new URL(topic.href, location.origin).href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";

      const title = document.createElement("span");
      title.className = "ldtf-result-title";
      appendHighlightedText(title, topic.title, parseQueryTokens(state.filters.keyword).filter((token) => !token.startsWith("-")));
      title.title = `发布：${formatFullDate(topic.createdAt)} · 最后活动：${formatFullDate(topic.activityAt)}`;

      const meta = document.createElement("span");
      meta.className = "ldtf-result-meta";
      if (fresh) {
        const freshTag = document.createElement("i");
        freshTag.className = "ldtf-fresh";
        freshTag.textContent = "新";
        meta.appendChild(freshTag);
      }
      if (read) {
        const readTag = document.createElement("i");
        readTag.className = "ldtf-read-mark";
        readTag.textContent = "已读";
        meta.appendChild(readTag);
      }
      if (topic.pinned) {
        const pinnedTag = document.createElement("i");
        pinnedTag.className = "ldtf-pin";
        pinnedTag.textContent = "置顶";
        meta.appendChild(pinnedTag);
      }
      const valueTag = document.createElement("i");
      valueTag.className = `ldtf-value-badge ${isHighValue ? "is-high" : ""}`;
      valueTag.textContent = `${isHighValue ? "高价值" : "价值"} ${value.score}`;
      valueTag.title = `规则评分 ${value.score}/100${[...value.reasons, ...value.penalties].length ? `：${[...value.reasons, ...value.penalties].join(" · ")}` : ""}`;
      meta.appendChild(valueTag);
      if (aiAssessment) {
        const aiTag = document.createElement("i");
        aiTag.className = "ldtf-ai-badge";
        aiTag.textContent = `AI ${aiScore}`;
        aiTag.title = `漏洞 ${aiAssessment.vulnerability} · 白嫖 ${aiAssessment.freebie} · 羊毛 ${aiAssessment.bargain} · 证据 ${aiAssessment.evidenceQuality} · 置信 ${aiAssessment.confidence} · 风险 ${aiAssessment.spamRisk}`;
        meta.appendChild(aiTag);
      }
      const category = document.createElement("em");
      category.textContent = topic.category || categoryNameOf(topic.categoryId) || "未分类";
      meta.appendChild(category);
      topic.tags.slice(0, 3).forEach((tag) => {
        const tagElement = document.createElement("span");
        tagElement.textContent = tag;
        meta.appendChild(tagElement);
      });
      const details = document.createElement("small");
      const timeText = state.filters.sort === "created" || state.filters.timeBasis === "created"
        ? `发布于 ${formatRelativeTime(topic.createdAt || topic.activityAt)}`
        : formatRelativeTime(topic.activityAt || topic.createdAt);
      details.textContent = `${formatCount(topic.replies)} 回复 · ${formatCount(topic.views)} 浏览 · ${timeText}`;
      meta.appendChild(details);
      const excerpt = asText(topic.excerpt).replace(/\s+/g, " ").trim();
      if (excerpt) {
        const excerptElement = document.createElement("span");
        excerptElement.className = "ldtf-result-excerpt";
        excerptElement.textContent = excerpt.length > 180 ? `${excerpt.slice(0, 180)}…` : excerpt;
        link.append(title, meta, excerptElement);
      } else {
        link.append(title, meta);
      }

      const favorite = document.createElement("button");
      favorite.type = "button";
      favorite.className = `ldtf-result-favorite ${isFavorite(topic) ? "is-active" : ""}`;
      favorite.dataset.favoriteId = String(topic.id);
      favorite.setAttribute("aria-pressed", String(isFavorite(topic)));
      favorite.title = isFavorite(topic) ? "取消收藏" : "收藏帖子";
      favorite.textContent = isFavorite(topic) ? "★" : "☆";

      const row = document.createElement("div");
      row.className = "ldtf-result-row";
      row.append(link, favorite);
      wrapper.appendChild(row);
      if (aiAssessment) {
        wrapper.appendChild(createAiLine(aiAssessment, aiScore));
      }
      if (isFavorite(topic)) {
        wrapper.appendChild(createNoteLine(topic));
      }
      return wrapper;
    };

    const createAiLine = (assessment, score) => {
      const line = document.createElement("div");
      line.className = "ldtf-ai-line";
      const label = document.createElement("b");
      label.textContent = `AI ${score}`;
      const reason = document.createElement("span");
      reason.textContent = assessment.reason || "模型未提供简短理由";
      line.append(label, reason);
      if (assessment.evidence?.length) {
        line.title = assessment.evidence.join(" · ");
      }
      return line;
    };

    const createNoteLine = (topic) => {
      const line = document.createElement("div");
      line.className = "ldtf-note-line";
      const note = asText(state.favorites.get(String(topic.id))?.note).trim();
      const label = document.createElement("b");
      label.textContent = "备注";
      const textSpan = document.createElement("span");
      textSpan.className = note ? "" : "is-empty";
      textSpan.textContent = note || "点击右侧 ✎ 添加备注";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "ldtf-note-edit";
      edit.dataset.noteEdit = String(topic.id);
      edit.title = "编辑备注";
      edit.setAttribute("aria-label", "编辑备注");
      edit.textContent = "✎";
      line.append(label, textSpan, edit);
      return line;
    };

    const setFavoriteNote = (id, note) => {
      const entry = state.favorites.get(String(id));
      if (!entry) {
        return;
      }
      entry.note = asText(note).trim();
      saveFavorites(state.favorites);
      state.favVersion += 1;
      scheduleRefresh();
    };

    const beginNoteEdit = (button) => {
      const id = button.dataset.noteEdit;
      const line = button.closest(".ldtf-note-line");
      if (!id || !line || line.querySelector("input")) {
        return;
      }
      const current = asText(state.favorites.get(String(id))?.note).trim();
      const input = document.createElement("input");
      input.type = "text";
      input.className = "ldtf-note-input";
      input.value = current;
      input.placeholder = "输入备注，回车保存，Esc 取消";
      input.maxLength = 200;
      input.addEventListener("keydown", (event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          input.blur();
        } else if (event.key === "Escape") {
          input.dataset.cancel = "1";
          input.blur();
        }
      });
      input.addEventListener("blur", () => {
        if (input.dataset.cancel === "1") {
          // 取消时数据没变，签名不变会跳过刷新，这里强制重画一次恢复备注行。
          state.favVersion += 1;
          scheduleRefresh();
        } else {
          setFavoriteNote(id, input.value);
        }
      });
      line.replaceChildren(input);
      input.focus();
      input.select();
    };

    const renderResults = (filtered, viewTotal) => {
      const sorted = sortTopics(filtered);
      matchedLabel.textContent = String(sorted.length);
      loadedLabel.textContent = String(viewTotal);
      const pageCount = Math.max(1, Math.ceil(sorted.length / state.resultPageSize));
      state.resultPage = Math.max(1, Math.min(state.resultPage, pageCount));
      const start = (state.resultPage - 1) * state.resultPageSize;
      const visible = sorted.slice(start, start + state.resultPageSize);
      pageLabel.textContent = `${state.resultPage} / ${pageCount}`;
      if (document.activeElement !== pageInput) {
        pageInput.value = String(state.resultPage);
      }
      pageInput.max = String(pageCount);
      pagination.hidden = sorted.length <= state.resultPageSize && state.resultPage === 1;
      pagination.querySelector('[data-action="first-page"]').disabled = state.resultPage <= 1;
      pagination.querySelector('[data-action="previous-page"]').disabled = state.resultPage <= 1;
      pagination.querySelector('[data-action="next-page"]').disabled = state.resultPage >= pageCount;
      pagination.querySelector('[data-action="last-page"]').disabled = state.resultPage >= pageCount;
      resultsBox.replaceChildren();
      if (!visible.length) {
        const empty = document.createElement("div");
        empty.className = "ldtf-empty";
        if (state.view === "ai") {
          empty.textContent = "还没有达到 AI 精选条件的帖子。";
          const action = document.createElement("button");
          action.type = "button";
          action.className = "ldtf-ai-empty-action";
          action.dataset.action = "toggle-ai";
          action.textContent = state.ai.config.hasApiKey ? "开始 AI 精排" : "配置并开始 AI 精排";
          empty.appendChild(action);
        } else {
          empty.textContent = state.view === "favorites"
            ? "还没有符合条件的收藏。点击帖子右侧的 ☆ 即可收藏。"
            : state.view === "high-value"
              ? `还没有达到 ${state.valueThreshold} 分的帖子。可以先批量获取 1-10 天数据，或降低右上角分数门槛。`
              : "没有符合条件的主题。先“开始批量获取”，或放宽筛选条件。";
        }
        resultsBox.appendChild(empty);
        return;
      }
      visible.forEach((topic) => resultsBox.appendChild(createResultElement(topic)));
      resultsBox.scrollTop = 0;
    };

    const updateSummary = (filteredCount, pageCount) => {
      const sortLabel = SORT_OPTIONS.find(([value]) => value === state.filters.sort)?.[1] || "最新活动";
      if (state.view === "favorites") {
        summaryLabel.textContent = `收藏视图 · ${sortLabel} · 时间条件不生效`;
        return;
      }
      if (state.view === "high-value") {
        summaryLabel.textContent = `高价值视图 · 规则评分 ≥ ${state.valueThreshold} · ${sortLabel}`;
        return;
      }
      if (state.view === "ai") {
        summaryLabel.textContent = `AI 精选 · 漏洞 / 白嫖 / 羊毛偏好 · ${sortLabel}`;
        return;
      }
      const queryCount = parseQueryTokens(state.filters.keyword).filter((token) => !token.startsWith("-")).length;
      const modeLabel = queryCount > 1 ? (state.filters.keywordMode === "all" ? "多词全部命中" : "多词任一命中") : "本地即时筛选";
      summaryLabel.textContent = `第 ${state.resultPage} / ${pageCount} 页 · ${modeLabel} · ${sortLabel}`;
    };

    const setResultPage = (page) => {
      const nextPage = Math.max(1, Number(page) || 1);
      state.resultPage = nextPage;
      saveSettings(state);
      scheduleRefresh();
    };

    const setView = (view) => {
      const nextView = ["all", "favorites", "high-value", "ai"].includes(view) ? view : "all";
      if (state.view === nextView) {
        return;
      }
      state.view = nextView;
      if (nextView === "high-value" && state.filters.sort === "time") {
        state.filters.sort = "value";
      }
      if (nextView === "ai" && state.filters.sort === "time") {
        state.filters.sort = "ai";
      }
      state.resultPage = 1;
      favHint.textContent = "";
      saveSettings(state);
      syncInputs();
      scheduleRefresh();
    };

    // v2.3：面板刷新不再读写原站列表（不隐藏、不重排原站行），
    // 并按渲染签名跳过无效刷新——真实站点上 Discourse 的 DOM 一直在动，
    // 以前每次变动都全量筛选+排序+重建列表，是页面卡死的主因。
    let lastRenderSignature = "";
    const renderSignature = () => [
      JSON.stringify(state.filters),
      state.view,
      state.resultPage,
      state.resultPageSize,
      state.valueThreshold,
      state.ai.assessments.size,
      state.ai.config.model,
      JSON.stringify(state.ai.weights),
      state.remoteVersion,
      state.pageVersion,
      state.favVersion,
      state.readVersion,
      state.enabled,
      Math.floor(Date.now() / 60000)
    ].join("|");

    const refresh = () => {
      if (state.destroyed || !state.enabled) {
        return;
      }
      const signature = renderSignature();
      if (signature === lastRenderSignature) {
        return;
      }
      lastRenderSignature = signature;
      updateDatalists();
      const requireFavorite = state.view === "favorites";
      const requireHighValue = state.view === "high-value";
      const context = buildFilterContext();
      const viewTopics = collectViewTopics();
      const filtered = viewTopics.filter((topic) => matchesContext(topic, context, {
        ignoreTime: requireFavorite,
        requireHighValue
      }));
      renderResults(filtered, viewTopics.length);
      const pageCount = Math.max(1, Math.ceil(filtered.length / state.resultPageSize));
      updateSummary(filtered.length, pageCount);
      countAll.textContent = String(getAllTopics().length);
      countFavorites.textContent = String(state.favorites.size);
      countHighValue.textContent = String(getAllTopics().filter((topic) => valueScoreOf(topic).score >= state.valueThreshold).length);
      countAi.textContent = String(getAllTopics().filter(isAiSelected).length);
      updateStoreInfo();
    };

    const scheduleRefresh = (delay = 80) => {
      const due = performance.now() + delay;
      // 已有更早的刷新排队时不重置计时器，避免频繁触发把刷新无限往后推。
      if (state.refreshTimer && state.refreshDue <= due) {
        return;
      }
      window.clearTimeout(state.refreshTimer);
      state.refreshDue = due;
      state.refreshTimer = window.setTimeout(() => {
        state.refreshTimer = 0;
        refresh();
      }, delay);
    };

    // 原站列表轻同步：只解析可见行做数据补充 + 星标装饰，节流 800ms，
    // 与面板全量刷新完全解耦。
    const syncSiteRows = () => {
      state.siteSyncTimer = 0;
      if (state.destroyed || !state.enabled) {
        return;
      }
      const rows = getRows();
      state.topics = rows.map((row, index) => readTopicFromRow(row, index));
      state.topics.forEach((topic) => {
        if (topic.category) {
          state.knownCategories.add(topic.category);
        }
        topic.tags.forEach((tag) => state.knownTags.add(tag));
      });
      decorateRows(state.topics);
      const signature = state.topics.map((topic) => topic.id).join(",");
      if (signature !== state.pageSignature) {
        state.pageSignature = signature;
        state.pageVersion += 1;
        scheduleRefresh(200);
      }
    };

    const scheduleSiteSync = () => {
      if (!state.siteSyncTimer) {
        state.siteSyncTimer = window.setTimeout(syncSiteRows, 800);
      }
    };

    const setFilter = (key, value) => {
      state.filters[key] = value;
      state.resultPage = 1;
      saveSettings(state);
      updateAdvancedCount();
      if (key === "keyword" || key === "exclude") {
        renderQueryChips();
      }
      scheduleRefresh();
    };

    const reset = () => {
      state.filters = {
        keyword: "",
        keywordMode: "all",
        searchScope: "all",
        exclude: "",
        category: "",
        tag: "",
        author: "",
        blockedUsers: "",
        minReplies: "",
        minViews: "",
        timeRange: "all",
        timeBasis: "activity",
        hidePinned: false,
        hideRead: false,
        sort: "time"
      };
      state.resultPage = 1;
      syncInputs();
      saveSettings(state);
      scheduleRefresh();
    };

    const setCollapsed = (collapsed) => {
      state.collapsed = collapsed;
      root.classList.toggle("is-collapsed", collapsed);
      saveSettings(state);
    };

    const setAdvancedOpen = (open) => {
      state.advancedOpen = open;
      syncInputs();
      saveSettings(state);
    };

    const applyPreset = (preset) => {
      if (preset === "24") {
        state.filters.timeRange = "24";
      } else {
        state.filters.keyword = preset;
      }
      state.resultPage = 1;
      syncInputs();
      saveSettings(state);
      scheduleRefresh();
    };

    const startDrag = (event) => {
      if (window.innerWidth <= 600 || event.button !== 0 || event.target.closest("button, input, select, label")) {
        return;
      }
      const rect = root.getBoundingClientRect();
      const start = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
      const move = (moveEvent) => {
        const left = Math.max(8, Math.min(start.left + moveEvent.clientX - start.x, window.innerWidth - 92));
        const top = Math.max(8, Math.min(start.top + moveEvent.clientY - start.y, window.innerHeight - 92));
        root.style.left = `${left}px`;
        root.style.top = `${top}px`;
        root.style.right = "auto";
        root.style.bottom = "auto";
      };
      const stop = () => {
        state.position = { left: root.getBoundingClientRect().left, top: root.getBoundingClientRect().top };
        saveSettings(state);
        document.removeEventListener("mousemove", move);
        document.removeEventListener("mouseup", stop);
      };
      document.addEventListener("mousemove", move);
      document.addEventListener("mouseup", stop, { once: true });
    };

    // ---------- 深色模式 ----------
    const prefersDarkMedia = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    const siteLooksDark = () => {
      try {
        const parseColor = (value) => {
          const match = asText(value).match(/rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?\)/);
          if (!match) {
            return null;
          }
          const alpha = match[4] === undefined ? 1 : Number(match[4]);
          if (!Number.isFinite(alpha) || alpha < 0.5) {
            // 透明背景（如 rgba(0,0,0,0)）不能作为亮度依据。
            return null;
          }
          return (0.2126 * Number(match[1]) + 0.7152 * Number(match[2]) + 0.0722 * Number(match[3])) / 255;
        };
        const bodyLuminance = parseColor(getComputedStyle(document.body).backgroundColor);
        if (bodyLuminance !== null) {
          return bodyLuminance < 0.45;
        }
        const htmlLuminance = parseColor(getComputedStyle(document.documentElement).backgroundColor);
        return htmlLuminance !== null && htmlLuminance < 0.45;
      } catch (_) {
        return false;
      }
    };

    const applyTheme = () => {
      const dark = state.theme === "dark" || (state.theme === "auto" && (Boolean(prefersDarkMedia?.matches) || siteLooksDark()));
      root.classList.toggle("ldtf-dark", dark);
      const labels = { auto: "自动", light: "浅色", dark: "深色" };
      const glyphs = { auto: "◐", light: "☀", dark: "☾" };
      const glyph = glyphs[state.theme] || "◐";
      const title = `外观：${labels[state.theme] || "自动"}（点击切换）`;
      if (themeButton.textContent !== glyph) {
        themeButton.textContent = glyph;
      }
      if (themeButton.title !== title) {
        themeButton.title = title;
        themeButton.setAttribute("aria-label", title);
      }
    };

    const cycleTheme = () => {
      const order = ["auto", "dark", "light"];
      state.theme = order[(order.indexOf(state.theme) + 1) % order.length];
      saveSettings(state);
      applyTheme();
    };

    const onSchemeChange = () => applyTheme();
    prefersDarkMedia?.addEventListener?.("change", onSchemeChange);

    // ---------- 面板宽度调节 ----------
    const applyPanelWidth = () => {
      if (window.innerWidth <= 960 || !state.panelWidth) {
        root.style.width = "";
        return;
      }
      const width = Math.max(MIN_PANEL_WIDTH, Math.min(state.panelWidth, MAX_PANEL_WIDTH, window.innerWidth - 28));
      root.style.width = `${width}px`;
    };

    const startResize = (event) => {
      if (window.innerWidth <= 960 || event.button !== 0) {
        return;
      }
      event.preventDefault();
      const rect = root.getBoundingClientRect();
      const rightEdge = rect.right;
      const hasLeft = Boolean(root.style.left);
      const move = (moveEvent) => {
        const width = Math.max(MIN_PANEL_WIDTH, Math.min(rightEdge - moveEvent.clientX, MAX_PANEL_WIDTH, window.innerWidth - 28));
        root.style.width = `${width}px`;
        if (hasLeft) {
          root.style.left = `${Math.max(8, rightEdge - width)}px`;
        }
      };
      const stop = () => {
        state.panelWidth = Math.round(root.getBoundingClientRect().width);
        saveSettings(state);
        document.removeEventListener("mousemove", move);
        document.removeEventListener("mouseup", stop);
      };
      document.addEventListener("mousemove", move);
      document.addEventListener("mouseup", stop, { once: true });
    };
    resizeHandle.addEventListener("mousedown", startResize);

    root.addEventListener("input", (event) => {
      const key = event.target.dataset.filter;
      if (key && event.target.type !== "checkbox") {
        setFilter(key, event.target.value);
      }
      const aiWeight = event.target.dataset.aiWeight;
      if (aiWeight && state.ai.weights[aiWeight] !== undefined) {
        state.ai.weights[aiWeight] = Math.max(0, Math.min(150, Number(event.target.value) || 0));
        saveSettings(state);
        updateAiUI();
        scheduleRefresh();
      }
    });

    root.addEventListener("change", (event) => {
      const key = event.target.dataset.filter;
      if (key) {
        setFilter(key, event.target.type === "checkbox" ? event.target.checked : event.target.value);
        return;
      }
      if (event.target.matches("[data-batch-range]")) {
        state.batch.rangeDays = Math.max(1, Math.min(10, Number(event.target.value) || 3));
        if (state.batch.state !== "idle" && state.batch.state !== "running") {
          state.batch.state = "idle";
          state.batch.nextPage = 0;
          state.batch.pagesFetched = 0;
          state.batch.topicsFetched = 0;
          state.batch.oldestReachedAt = 0;
          state.batch.cutoffAt = 0;
        }
        saveSettings(state);
        updateBatchUI();
        return;
      }
      if (event.target.matches("[data-page-size]")) {
        state.resultPageSize = PAGE_SIZES.includes(Number(event.target.value)) ? Number(event.target.value) : 20;
        state.resultPage = 1;
        saveSettings(state);
        scheduleRefresh();
        return;
      }
      if (event.target.matches("[data-value-threshold]")) {
        state.valueThreshold = [50, 60, 70, 80].includes(Number(event.target.value)) ? Number(event.target.value) : 60;
        state.resultPage = 1;
        saveSettings(state);
        scheduleRefresh();
        return;
      }
      if (event.target.matches("[data-ai-range]")) {
        state.ai.range = ["current", "unscored", "high-value"].includes(event.target.value) ? event.target.value : "current";
        saveSettings(state);
        updateAiUI();
        return;
      }
      if (event.target.matches("[data-ai-limit]")) {
        state.ai.limit = [10, 20, 50, 100].includes(Number(event.target.value)) ? Number(event.target.value) : 20;
        saveSettings(state);
        updateAiUI();
        return;
      }
      if (event.target.matches("[data-ai-include-content]")) {
        state.ai.includeContent = Boolean(event.target.checked);
        saveSettings(state);
        updateAiUI();
        return;
      }
      if (event.target.matches("[data-poll-interval]")) {
        const value = Number(event.target.value);
        state.refresh.intervalMs = POLL_INTERVALS.includes(value) ? value : 15000;
        saveSettings(state);
        updateRefreshUI();
        if (state.refresh.state === "running") {
          schedulePoll();
        }
        return;
      }
      if (event.target === importFileInput) {
        const file = importFileInput.files?.[0];
        importFileInput.value = "";
        if (file) {
          importFavorites(file);
        }
      }
    });

    root.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.target === pageInput) {
        event.preventDefault();
        setResultPage(pageInput.value);
      }
    });

    root.addEventListener("click", (event) => {
      const favoriteTarget = event.target.closest("[data-favorite-id]");
      if (favoriteTarget) {
        event.preventDefault();
        toggleFavorite(favoriteTarget.dataset.favoriteId);
        return;
      }

      const resultLink = event.target.closest(".ldtf-result-link");
      if (resultLink) {
        // 不拦截默认行为，链接照常在新标签打开，仅记录已读。
        const wrapper = resultLink.closest("[data-topic-id]");
        if (wrapper) {
          markRead(wrapper.dataset.topicId);
        }
        return;
      }

      const viewTarget = event.target.closest("[data-view]");
      if (viewTarget) {
        setView(viewTarget.dataset.view);
        return;
      }

      const modeTarget = event.target.closest("[data-keyword-mode]");
      if (modeTarget) {
        state.filters.keywordMode = modeTarget.dataset.keywordMode === "any" ? "any" : "all";
        syncInputs();
        saveSettings(state);
        scheduleRefresh();
        return;
      }

      const scopeTarget = event.target.closest("[data-search-scope]");
      if (scopeTarget) {
        state.filters.searchScope = scopeTarget.dataset.searchScope === "title" ? "title" : "all";
        state.resultPage = 1;
        syncInputs();
        saveSettings(state);
        scheduleRefresh();
        return;
      }

      const noteEditTarget = event.target.closest("[data-note-edit]");
      if (noteEditTarget) {
        event.preventDefault();
        beginNoteEdit(noteEditTarget);
        return;
      }

      const chipTarget = event.target.closest("[data-chip-remove]");
      if (chipTarget) {
        const source = chipTarget.dataset.chipRemove;
        const token = chipTarget.dataset.chipToken || "";
        if (source === "keyword") {
          const rawToken = parseQueryTokens(state.filters.keyword).find((item) => normalize(item) === normalize(token) || normalize(item) === normalize(`-${token}`));
          state.filters.keyword = removeToken(state.filters.keyword, rawToken || token);
        } else {
          state.filters.exclude = removeToken(state.filters.exclude, token);
        }
        state.resultPage = 1;
        syncInputs();
        saveSettings(state);
        scheduleRefresh();
        return;
      }

      const actionTarget = event.target.closest("[data-action]");
      if (actionTarget) {
        const action = actionTarget.dataset.action;
        if (action === "restore") {
          setCollapsed(false);
        } else if (action === "minimize" || action === "close") {
          setCollapsed(true);
        } else if (action === "toggle-enabled") {
          setEnabled(!state.enabled);
        } else if (action === "toggle-refresh") {
          toggleRefresh();
        } else if (action === "toggle-batch") {
          toggleBatchFetch();
        } else if (action === "toggle-ai") {
          toggleAiRanking();
        } else if (action === "open-ai-settings") {
          openAiSettings();
        } else if (action === "clear-ai") {
          clearAiAssessments();
        } else if (action === "clear-history") {
          clearHistory();
        } else if (action === "first-page") {
          setResultPage(1);
        } else if (action === "previous-page") {
          setResultPage(state.resultPage - 1);
        } else if (action === "next-page") {
          setResultPage(state.resultPage + 1);
        } else if (action === "last-page") {
          setResultPage(Number(pageInput.max) || 1);
        } else if (action === "jump-page") {
          setResultPage(pageInput.value);
        } else if (action === "export-favorites") {
          exportFavorites();
        } else if (action === "import-favorites") {
          importFileInput.click();
        } else if (action === "cycle-theme") {
          cycleTheme();
        } else if (action === "reset") {
          reset();
        } else if (action === "clear") {
          const key = actionTarget.dataset.clearKey;
          if (key) {
            setFilter(key, "");
            syncInputs();
          }
        } else if (action === "toggle-advanced") {
          setAdvancedOpen(!state.advancedOpen);
        }
        return;
      }
      const presetTarget = event.target.closest("[data-preset]");
      if (presetTarget) {
        applyPreset(presetTarget.dataset.preset);
      }
    });

    const onPageClick = (event) => {
      const favoriteTarget = event.target.closest?.(".ldtf-row-favorite");
      if (favoriteTarget) {
        event.preventDefault();
        event.stopPropagation();
        toggleFavorite(favoriteTarget.dataset.favoriteId);
        return;
      }
      if (!state.enabled || event.button !== 0 || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
        return;
      }
      const topicLink = event.target.closest?.("a.raw-topic-link, .posts a.badge-posts, .activity a.post-activity");
      if (!topicLink || !topicLink.href) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const linkRow = topicLink.closest("tr[data-topic-id]");
      const hrefTopicId = topicLink.href.match(/\/t\/[^/]+\/(\d+)/);
      markRead(linkRow?.getAttribute("data-topic-id") || (hrefTopicId ? hrefTopicId[1] : ""));
      window.open(new URL(topicLink.href, location.origin).href, "_blank", "noopener,noreferrer");
    };
    document.addEventListener("click", onPageClick, true);

    resultsBox.addEventListener("auxclick", (event) => {
      if (event.button !== 1) {
        return;
      }
      const wrapper = event.target.closest?.("[data-topic-id]");
      if (wrapper && event.target.closest?.(".ldtf-result-link")) {
        markRead(wrapper.dataset.topicId);
      }
    });

    titlebar.addEventListener("mousedown", startDrag);
    launcher.addEventListener("mousedown", startDrag);
    state.refresh.ticker = window.setInterval(() => {
      updateRefreshUI();
      // 站点主题可能随时切换（无刷新），每秒轻量检测一次背景亮度。
      applyTheme();
    }, 1000);
    state.slowTicker = window.setInterval(() => {
      if (!state.collapsed && state.enabled) {
        scheduleRefresh();
      }
    }, 60000);

    const onViewportResize = () => {
      if (window.innerWidth <= 600) {
        root.style.left = "";
        root.style.top = "";
        root.style.right = "";
        root.style.bottom = "";
      } else if (state.position) {
        setPosition(state.position);
      }
      applyPanelWidth();
    };
    window.addEventListener("resize", onViewportResize);

    const onKeydown = (event) => {
      const isShortcut = (event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase() === "k";
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName) || event.target.isContentEditable;
      const isSlashSearch = event.key === "/" && !typing;
      if (isShortcut || isSlashSearch) {
        event.preventDefault();
        setCollapsed(false);
        keywordInput.focus();
        keywordInput.select();
        return;
      }
      // ←/→ 翻页，Shift+←/→ 跳到首页/末页（输入状态下不生效）。
      if ((event.key === "ArrowLeft" || event.key === "ArrowRight") &&
        state.enabled && !state.collapsed && !typing &&
        !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        if (event.key === "ArrowLeft") {
          setResultPage(event.shiftKey ? 1 : state.resultPage - 1);
        } else {
          setResultPage(event.shiftKey ? (Number(pageInput.max) || state.resultPage) : state.resultPage + 1);
        }
        return;
      }
      if (event.key === "Escape" && !state.collapsed && !root.contains(document.activeElement)) {
        setCollapsed(true);
      }
    };
    document.addEventListener("keydown", onKeydown);

    state.observer = new MutationObserver((records) => {
      for (let index = 0; index < records.length; index += 1) {
        const record = records[index];
        if (root.contains(record.target)) {
          continue;
        }
        // 忽略自己插入/移除星标造成的变动，避免自触发循环。
        const nodes = [...record.addedNodes, ...record.removedNodes];
        if (nodes.length && nodes.every((node) =>
          node.nodeType === 1 && node.classList?.contains("ldtf-row-favorite"))) {
          continue;
        }
        scheduleSiteSync();
        return;
      }
    });
    state.observer.observe(document.body, { childList: true, subtree: true });

    const pruneStoredTopics = () => {
      const cutoff = Date.now() - PRUNE_AFTER_DAYS * DAY_MS;
      const sorted = [...state.remoteMap.values()]
        .sort((left, right) => (right.activityAt || right.createdAt || 0) - (left.activityAt || left.createdAt || 0));
      const dropIds = [];
      let kept = 0;
      sorted.forEach((topic) => {
        const isRecent = (topic.activityAt || topic.createdAt || 0) >= cutoff;
        if ((isRecent || isFavorite(topic)) && kept < MAX_STORED_TOPICS) {
          kept += 1;
        } else {
          dropIds.push(String(topic.id));
        }
      });
      if (dropIds.length) {
        // 帖子被清理后，它的规则评分缓存和 AI 评分都没有归属了；
        // 一起删掉，否则这两份缓存会随着长期使用无上限增长。
        const orphanAiIds = [];
        dropIds.forEach((id) => {
          state.remoteMap.delete(id);
          valueScoreCache.delete(id);
          if (state.ai.assessments.delete(id)) {
            orphanAiIds.push(id);
          }
        });
        state.remoteVersion += 1;
        deleteTopicsFromDatabase(dropIds).catch((error) => reportStorageFailure("清理过期帖子", error));
        deleteAiAssessmentsFromDatabase(orphanAiIds).catch((error) => reportStorageFailure("清理过期 AI 评分", error));
      }
    };

    const hydrate = async () => {
      let storedTopics = [];
      let storedAssessments = [];
      try {
        storedTopics = await readRemoteTopicsFromDatabase();
      } catch (error) {
        // IndexedDB 不可用时继续使用内存数据，但必须让用户知道本地缓存读不出来。
        reportStorageFailure("读取本地帖子缓存", error);
      }
      try {
        storedAssessments = await readAiAssessmentsFromDatabase();
      } catch (_) {
        // AI 评分缓存读不出来只影响精排结果展示，帖子列表仍可正常使用。
      }
      if (state.destroyed) {
        return;
      }
      // 分片合并，避免几千条数据一次性阻塞主线程。
      for (let offset = 0; offset < storedTopics.length; offset += HYDRATE_CHUNK_SIZE) {
        upsertRemoteTopics(storedTopics.slice(offset, offset + HYDRATE_CHUNK_SIZE));
        if (offset + HYDRATE_CHUNK_SIZE < storedTopics.length) {
          scheduleRefresh();
          await new Promise((resolve) => window.setTimeout(resolve, 0));
          if (state.destroyed) {
            return;
          }
        }
      }
      const legacyTopics = readLegacyRemoteTopics();
      if (legacyTopics.length) {
        upsertRemoteTopics(legacyTopics, true);
        persistTopics(legacyTopics);
        try {
          localStorage.removeItem(LEGACY_REMOTE_TOPICS_KEY);
        } catch (_) {}
      }
      // 先装载 AI 评分再清理，pruneStoredTopics 才能顺带删掉失去归属的评分。
      storedAssessments.forEach((assessment) => {
        if (assessment?.topicId) {
          state.ai.assessments.set(String(assessment.topicId), assessment);
        }
      });
      pruneStoredTopics();
      applyCategoryNames();
      state.hydrated = true;
      updateBatchUI();
      updateAiUI();
      scheduleRefresh();
    };

    syncInputs();
    root.classList.toggle("is-collapsed", state.collapsed);
    if (state.position) {
      setPosition(state.position);
    }
    applyPanelWidth();
    document.documentElement.appendChild(root);
    syncSiteRows();
    scheduleRefresh();
    ensureCategories().catch(() => {});
    hydrate();
    refreshAiConfig();
    if (state.refresh.state === "running" && state.batch.state !== "running") {
      fetchLatestTopics();
    } else {
      updateRefreshUI();
    }
    if (state.batch.state === "running") {
      // 页面刷新后恢复批量获取时，先补抓一次最新页，覆盖中断期间的新帖。
      state.batch.topUp = true;
      fetchBatchTopics();
    } else {
      updateBatchUI();
    }

    return {
      root,
      destroy() {
        if (state.ai.state === "running") {
          state.ai.state = "paused";
          saveSettings(state);
        }
        state.destroyed = true;
        window.clearTimeout(state.refreshTimer);
        window.clearTimeout(state.siteSyncTimer);
        clearRefreshTimer();
        state.refresh.abortController?.abort();
        state.batch.abortController?.abort();
        window.clearInterval(state.refresh.ticker);
        window.clearInterval(state.slowTicker);
        state.observer?.disconnect();
        document.removeEventListener("keydown", onKeydown);
        document.removeEventListener("click", onPageClick, true);
        window.removeEventListener("resize", onViewportResize);
        prefersDarkMedia?.removeEventListener?.("change", onSchemeChange);
        removeSiteDecorations();
        root.remove();
      }
    };
  };

  let app = null;
  let lastPath = location.pathname;
  const syncPage = () => {
    const currentPath = location.pathname;
    if (currentPath !== lastPath) {
      lastPath = currentPath;
      app?.destroy();
      app = null;
    }
    if (isTopicListPage() && !app && document.documentElement) {
      app = createApp();
    }
  };

  syncPage();
  window.setInterval(syncPage, 700);
})();
