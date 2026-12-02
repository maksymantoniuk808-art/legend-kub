const SUPABASE_URL = "https://elobcszsfroioqzflcxi.supabase.co";
const SUPABASE_KEY = "sb_publishable_sbw9uQDV5lB_nNwLCvKrqA_Rl24vAmX";

const NAV_ITEMS = [
  { href: "index.html", label: "Головна" },
  { href: "anarchy.html", label: "Анархія" },
  { href: "survival.html", label: "Виживання" },
  { href: "minigames.html", label: "Мініігри" }
];

const CATEGORY_NAMES = {
  anarchy: "Анархія",
  survival: "Виживання",
  minigames: "Мініігри"
};

const ROLE_LABELS = {
  player: "Гравець",
  owner: "Власник сервера",
  moderator: "Модератор"
};

const STATUS_LABELS = {
  pending: "На перевірці",
  approved: "Схвалено",
  rejected: "Відхилено"
};

const TOKEN_KEY = "legend_kub_owner_token";
const SESSION_KEY = "legend_kub_auth_session";
const currentPage = location.pathname.split("/").pop() || "index.html";

let activeReviewServer = null;
let reviewsCache = [];
let dbServersCache = [];
let currentUser = null;

function getOwnerToken() {
  let token = localStorage.getItem(TOKEN_KEY);
  if (!token) {
    token = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2);
    localStorage.setItem(TOKEN_KEY, token);
  }
  return token;
}

const MY_TOKEN = getOwnerToken();

function getHeaders() {
  return {
    "apikey": SUPABASE_KEY,
    "Content-Type": "application/json",
    "Prefer": "return=representation"
  };
}

function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}

function getAllServers() {
  return [...dbServersCache, ...SERVERS];
}

// ==========================================
// 1. АВТОРИЗАЦІЯ ТА ПРОФІЛЬ
// ==========================================
async function restoreSession() {
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) return;
  try {
    const saved = JSON.parse(raw);
    const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${saved.id}&select=*`, {
      headers: getHeaders()
    });
    if (!res.ok) throw new Error();
    const [profile] = await res.json();
    if (profile) {
      currentUser = { ...saved, nickname: profile.nickname, role: profile.role };
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    localStorage.removeItem(SESSION_KEY);
  }
}

async function registerUser(email, password, nickname, role) {
  const authRes = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify({ email, password })
  });
  const authData = await authRes.json();
  if (!authRes.ok || !authData.user) {
    throw new Error(authData.msg || authData.error_description || "Помилка реєстрації (перевір email або пароль від 6 символів)");
  }

  const userId = authData.user.id;
  const profRes = await fetch(`${SUPABASE_URL}/rest/v1/profiles`, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify({ id: userId, nickname, role })
  });
  if (!profRes.ok) throw new Error("Не вдалося створити профіль");

  currentUser = { id: userId, email, nickname, role };
  localStorage.setItem(SESSION_KEY, JSON.stringify(currentUser));
}

async function loginUser(email, password) {
  const authRes = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify({ email, password })
  });
  const authData = await authRes.json();
  if (!authRes.ok || !authData.user) {
    throw new Error("Невірний email або пароль");
  }

  const profRes = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${authData.user.id}&select=*`, {
    headers: getHeaders()
  });
  const [profile] = await profRes.json();

  currentUser = {
    id: authData.user.id,
    email,
    nickname: profile?.nickname || email.split("@")[0],
    role: profile?.role || "player"
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(currentUser));
}

function logoutUser() {
  currentUser = null;
  localStorage.removeItem(SESSION_KEY);
  renderHeader();
  if (currentPage === "cabinet.html") renderCabinetPage();
  if (currentPage === "server.html") renderServerPage();
}

// ==========================================
// 2. ЗАВАНТАЖЕННЯ ФОТО ТА РОБОТА З СЕРВЕРАМИ
// ==========================================
async function uploadServerImages(files) {
  const urls = [];
  for (const file of files) {
    const ext = file.name.split(".").pop().toLowerCase() || "png";
    const fileName = `${currentUser.id}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;

    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/server-images/${fileName}`, {
      method: "POST",
      headers: {
        "apikey": SUPABASE_KEY,
        "Content-Type": file.type || "image/png"
      },
      body: file
    });

    if (!res.ok) throw new Error(`Не вдалося завантажити файл ${file.name}`);
    urls.push(`${SUPABASE_URL}/storage/v1/object/public/server-images/${fileName}`);
  }
  return urls;
}

async function fetchApprovedServers() {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/servers?status=eq.approved&select=*&order=created_at.desc`, {
      headers: getHeaders()
    });
    if (!res.ok) return;
    const rows = await res.json();
    dbServersCache = rows.map((s) => ({
      ...s,
      categoryName: CATEGORY_NAMES[s.category] || "Сервер"
    }));
    if (currentPage === "server.html") {
      renderServerPage();
    } else {
      renderServers();
    }
  } catch (err) {
    console.error("Помилка завантаження серверів:", err);
  }
}

// ==========================================
// 3. РОБОТА З ВІДГУКАМИ
// ==========================================
async function fetchAllReviews() {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/reviews?select=*&order=created_at.desc`, {
      headers: getHeaders()
    });
    if (!res.ok) return;
    reviewsCache = await res.json();
    updateAllCounters();
    if (activeReviewServer) renderModalReviews();
    if (currentPage === "server.html") renderInlineServerReviews();
  } catch (err) {
    console.error("Supabase fetch error:", err);
  }
}

function getServerReviews(serverIp) {
  return reviewsCache.filter((r) => r.server_ip === serverIp);
}

async function addReviewToDB(serverIp, author, rating, text) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/reviews`, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify({ server_ip: serverIp, author, rating, text, owner_token: MY_TOKEN })
  });
  if (!res.ok) throw new Error("Не вдалося зберегти відгук");
  const [created] = await res.json();
  reviewsCache.unshift(created);
}

async function deleteReviewFromDB(id) {
  const query = currentUser?.role === "moderator"
    ? `id=eq.${id}`
    : `id=eq.${id}&owner_token=eq.${encodeURIComponent(MY_TOKEN)}`;

  const res = await fetch(`${SUPABASE_URL}/rest/v1/reviews?${query}`, {
    method: "DELETE",
    headers: getHeaders()
  });
  if (!res.ok) throw new Error("Не вдалося видалити відгук");
  reviewsCache = reviewsCache.filter((r) => r.id !== id);
}

// ==========================================
// 4. ШАПКА, ПІДВАЛ І КАРТКИ КАТАЛОГУ
// ==========================================
function renderHeader() {
  const headerEl = document.getElementById("site-header");
  if (!headerEl) return;

  const navLinks = NAV_ITEMS.map((item) => {
    const isActive = currentPage === item.href ? 'class="active"' : "";
    return `<a href="${item.href}" ${isActive}>${item.label}</a>`;
  }).join("");

  const cabActive = currentPage === "cabinet.html" ? " active" : "";
  const cabLabel = currentUser
    ? `👤 ${escapeHTML(currentUser.nickname)}`
    : "Кабінет / Вхід";

  headerEl.innerHTML = `
    <div class="header-inner">
      <a href="index.html" class="brand">
        <svg class="logo-block" width="38" height="38" viewBox="0 0 32 32" aria-hidden="true">
          <polygon points="16,2 30,9 16,16 2,9" fill="#8cf03c"/>
          <polygon points="2,9 16,16 16,30 2,23" fill="#6b442a"/>
          <polygon points="2,9 16,16 16,20 11,17.5 11,19 7,17 7,15.5 2,13" fill="#65bd27"/>
          <polygon points="16,16 30,9 30,23 16,30" fill="#4e311e"/>
          <polygon points="16,16 30,9 30,13 25,15.5 25,17 21,19 21,17.5 16,20" fill="#4d941c"/>
        </svg>
        <div>
          <b>Легенди кубічного світу</b>
          <span>Твій світ. Твої правила.</span>
        </div>
      </a>
      <div class="header-right">
        <nav class="main-nav">${navLinks}</nav>
        <a href="cabinet.html" class="cab-link${cabActive}">${cabLabel}</a>
      </div>
    </div>
  `;
}

function renderFooter() {
  const footerEl = document.getElementById("site-footer");
  if (!footerEl) return;

  footerEl.innerHTML = `
    <div class="footer-inner">
      <div>
        <b>Легенди кубічного світу</b>
        <p>Незалежний моніторинг та каталог українських Minecraft-серверів.</p>
      </div>
      <div class="footer-links">
        ${NAV_ITEMS.map((item) => `<a href="${item.href}">${item.label}</a>`).join("")}
        <a href="cabinet.html">Кабінет</a>
      </div>
      <div class="footer-bottom">
        <span>© ${new Date().getFullYear()} Легенди кубічного світу. Усі права захищено.</span>
        <a href="https://github.com/maksymantoniuk808-art" class="dev-github" target="_blank" rel="noopener noreferrer">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z"/>
          </svg>
          <span>Розробник: maksymantoniuk808-art</span>
        </a>
      </div>
    </div>
  `;
}

function createServerCard(server) {
  const count = getServerReviews(server.ip).length;
  const detailsUrl = `server.html?ip=${encodeURIComponent(server.ip)}`;
  const siteLink = server.website
    ? `<a href="${escapeHTML(server.website)}" class="site-btn" target="_blank" rel="noopener noreferrer" title="Перейти на сайт сервера">
         <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
           <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
           <polyline points="15 3 21 3 21 9"/>
           <line x1="10" y1="14" x2="21" y2="3"/>
         </svg>
         <span>Сайт</span>
       </a>`
    : "";

  return `
    <div class="card">
      <div class="card-top">
        <div class="tag">${escapeHTML(server.categoryName || "Сервер")}</div>
        <button class="reviews-btn" data-ip="${escapeHTML(server.ip)}" data-name="${escapeHTML(server.name)}">
          💬 Відгуки (<span class="rev-count">${count}</span>)
        </button>
      </div>
      <h3><a href="${detailsUrl}" class="card-title-link">${escapeHTML(server.name)}</a></h3>
      <p>${escapeHTML(server.description)}</p>
      <div class="card-actions">
        <button class="ip" data-ip="${escapeHTML(server.ip)}">
          <b>${escapeHTML(server.ip)}</b>
          <span>${escapeHTML(server.platform)}</span>
        </button>
        <a href="${detailsUrl}" class="srv-details-btn">Детальніше</a>
        ${siteLink}
      </div>
    </div>
  `;
}

function renderServers() {
  const grid = document.getElementById("servers-grid");
  if (!grid) return;

  const allServers = getAllServers();
  const category = grid.dataset.category;
  const filtered = category === "all"
    ? allServers
    : allServers.filter((s) => s.category === category);

  if (filtered.length === 0) {
    grid.innerHTML = `<p class="sub">У цій категорії поки що немає серверів.</p>`;
    return;
  }

  grid.innerHTML = filtered.map(createServerCard).join("");
}

function updateAllCounters() {
  document.querySelectorAll(".reviews-btn").forEach((btn) => {
    const count = getServerReviews(btn.dataset.ip).length;
    const span = btn.querySelector(".rev-count");
    if (span) span.textContent = count;
  });
}

// ==========================================
// 5. ОКРЕМА СТОРІНКА СЕРВЕРА (server.html)
// ==========================================
let currentServerPageObj = null;

function renderServerPage() {
  const root = document.getElementById("server-page-root");
  if (!root) return;

  const params = new URLSearchParams(location.search);
  const ipParam = params.get("ip");
  const server = getAllServers().find((s) => s.ip === ipParam);

  if (!server) {
    root.innerHTML = `
      <div class="srv-box" style="margin-top:24px;">
        <a href="index.html" class="srv-back">← Повернутися до каталогу</a>
        <h2>Сервер не знайдено</h2>
        <p style="color:var(--muted)">Можливо, він ще на перевірці у модератора або посилання застаріло.</p>
      </div>
    `;
    return;
  }

  currentServerPageObj = server;
  document.title = `${server.name} — Легенди кубічного світу`;

  const images = Array.isArray(server.images) && server.images.length > 0 ? server.images : [];
  const galleryHTML = images.length > 0
    ? `
      <div class="srv-box">
        <h3 style="margin-bottom:12px">Скріншоти сервера</h3>
        <div class="srv-gallery">
          <img id="srv-active-shot" src="${escapeHTML(images[0])}" alt="Скріншот ${escapeHTML(server.name)}" class="srv-main-shot">
          ${images.length > 1 ? `
            <div class="srv-thumbs">
              ${images.map((url, idx) => `
                <img src="${escapeHTML(url)}" alt="Мініатюра ${idx + 1}" class="srv-thumb${idx === 0 ? " active" : ""}" data-shot-url="${escapeHTML(url)}">
              `).join("")}
            </div>
          ` : ""}
        </div>
      </div>
    `
    : "";

  const siteLink = server.website
    ? `<a href="${escapeHTML(server.website)}" class="site-btn" target="_blank" rel="noopener noreferrer">
         <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
           <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
           <polyline points="15 3 21 3 21 9"/>
           <line x1="10" y1="14" x2="21" y2="3"/>
         </svg>
         <span>Офіційний сайт</span>
       </a>`
    : "";

  const fullText = server.full_description || server.description;

  root.innerHTML = `
    <div style="padding-top:24px;">
      <a href="index.html" class="srv-back">← Назад до каталогу серверів</a>
    </div>

    <div class="srv-layout">
      <div class="srv-box">
        <div class="srv-head">
          <div>
            <span class="tag">${escapeHTML(server.categoryName || CATEGORY_NAMES[server.category] || "Сервер")}</span>
            <h1>${escapeHTML(server.name)}</h1>
            <p style="color:var(--muted)">${escapeHTML(server.description)}</p>
          </div>
          <div class="srv-controls">
            <button class="ip" data-ip="${escapeHTML(server.ip)}">
              <b>${escapeHTML(server.ip)}</b>
              <span>${escapeHTML(server.platform)}</span>
            </button>
            ${siteLink}
          </div>
        </div>
      </div>

      ${galleryHTML}

      <div class="srv-box">
        <h3 style="margin-bottom:12px">Про сервер</h3>
        <div class="srv-full-text">${escapeHTML(fullText)}</div>
      </div>

      <div class="srv-box">
        <h3 style="margin-bottom:14px">Відгуки гравців</h3>
        <div id="inline-reviews-list" class="srv-reviews-inline"></div>

        <form id="inline-review-form" class="review-form" novalidate>
          <div class="form-row">
            <input type="text" id="in-rev-author" placeholder="Твій нік у Minecraft" maxlength="24" value="${escapeHTML(currentUser?.nickname || "")}" required>
            <select id="in-rev-rating" aria-label="Оцінка">
              <option value="5">★★★★★ (5)</option>
              <option value="4">★★★★☆ (4)</option>
              <option value="3">★★★☆☆ (3)</option>
              <option value="2">★★☆☆☆ (2)</option>
              <option value="1">★☆☆☆☆ (1)</option>
            </select>
          </div>
          <textarea id="in-rev-text" rows="3" placeholder="Поділися враженнями від гри на ${escapeHTML(server.name)}..." maxlength="300" required></textarea>
          <div id="in-rev-error" class="form-error"></div>
          <button type="submit" class="submit-btn" id="in-rev-submit">Опублікувати відгук</button>
        </form>
      </div>
    </div>
  `;

  // Перемикання фотографій у галереї
  root.querySelectorAll(".srv-thumb").forEach((thumb) => {
    thumb.addEventListener("click", () => {
      const mainImg = document.getElementById("srv-active-shot");
      if (mainImg) mainImg.src = thumb.dataset.shotUrl;
      root.querySelectorAll(".srv-thumb").forEach((t) => t.classList.remove("active"));
      thumb.classList.add("active");
    });
  });

  // Відправка відгуку прямо зі сторінки сервера
  const inlineForm = document.getElementById("inline-review-form");
  inlineForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const author = document.getElementById("in-rev-author").value.trim();
    const text = document.getElementById("in-rev-text").value.trim();
    const rating = Number(document.getElementById("in-rev-rating").value);
    const errEl = document.getElementById("in-rev-error");
    const btn = document.getElementById("in-rev-submit");

    if (author.length < 2) {
      errEl.textContent = "Вкажи нікнейм (мінімум 2 символи).";
      return;
    }
    if (text.length < 5) {
      errEl.textContent = "Відгук занадто короткий (мінімум 5 символів).";
      return;
    }

    errEl.textContent = "";
    btn.disabled = true;
    btn.textContent = "Збереження...";

    try {
      await addReviewToDB(server.ip, author, rating, text);
      inlineForm.reset();
      if (currentUser) document.getElementById("in-rev-author").value = currentUser.nickname;
      renderInlineServerReviews();
    } catch {
      errEl.textContent = "Помилка з'єднання з базою. Спробуй ще раз.";
    } finally {
      btn.disabled = false;
      btn.textContent = "Опублікувати відгук";
    }
  });

  renderInlineServerReviews();
}

function renderInlineServerReviews() {
  const listEl = document.getElementById("inline-reviews-list");
  if (!listEl || !currentServerPageObj) return;

  const reviews = getServerReviews(currentServerPageObj.ip);
  if (reviews.length === 0) {
    listEl.innerHTML = `<p class="empty-reviews">Поки що немає відгуків. Будь першим, хто оцінить ${escapeHTML(currentServerPageObj.name)}!</p>`;
    return;
  }

  listEl.innerHTML = reviews.map((rev) => {
    const dateStr = new Date(rev.created_at).toLocaleDateString("uk-UA");
    const canDelete = rev.owner_token === MY_TOKEN || currentUser?.role === "moderator";
    const deleteBtn = canDelete
      ? `<button type="button" class="del-rev" data-id="${rev.id}" title="Видалити відгук">✕</button>`
      : "";

    return `
      <div class="review-item">
        <div class="review-meta">
          <div>
            <b>${escapeHTML(rev.author)}</b>
            <span class="stars">${"★".repeat(rev.rating)}${"☆".repeat(5 - rev.rating)}</span>
          </div>
          <div class="review-right">
            <small>${dateStr}</small>
            ${deleteBtn}
          </div>
        </div>
        <p>${escapeHTML(rev.text)}</p>
      </div>
    `;
  }).join("");
}

// ==========================================
// 6. ЛОГІКА СТОРІНКИ КАБІНЕТУ (cabinet.html)
// ==========================================
async function renderCabinetPage() {
  const root = document.getElementById("cabinet-root");
  if (!root) return;

  if (!currentUser) {
    root.innerHTML = `
      <div class="cab-box">
        <div class="auth-tabs">
          <button type="button" class="auth-tab active" data-auth-mode="login">Вхід в акаунт</button>
          <button type="button" class="auth-tab" data-auth-mode="register">Реєстрація</button>
        </div>
        <form id="cab-auth-form" class="cab-form" data-mode="login">
          <label id="cab-nick-wrap" hidden>
            Нікнейм у Minecraft
            <input type="text" id="cab-nick" placeholder="Напр. Sasha228" maxlength="24">
          </label>
          <label id="cab-role-wrap" hidden>
            Хто ви?
            <select id="cab-role">
              <option value="player">Гравець (оцінюю сервери та пишу відгуки)</option>
              <option value="owner">Власник сервера (хочу додати свій проєкт у каталог)</option>
            </select>
          </label>
          <label>
            Електронна пошта
            <input type="email" id="cab-email" placeholder="you@example.com" required>
          </label>
          <label>
            Пароль (мінімум 6 символів)
            <input type="password" id="cab-pass" placeholder="••••••" minlength="6" required>
          </label>
          <div id="cab-auth-error" class="form-error"></div>
          <button type="submit" class="submit-btn" id="cab-auth-submit">Увійти</button>
        </form>
      </div>
    `;

    const form = document.getElementById("cab-auth-form");
    root.querySelectorAll("[data-auth-mode]").forEach((tab) => {
      tab.addEventListener("click", () => {
        root.querySelectorAll("[data-auth-mode]").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        const isReg = tab.dataset.authMode === "register";
        form.dataset.mode = tab.dataset.authMode;
        document.getElementById("cab-nick-wrap").hidden = !isReg;
        document.getElementById("cab-nick").required = isReg;
        document.getElementById("cab-role-wrap").hidden = !isReg;
        document.getElementById("cab-auth-submit").textContent = isReg ? "Створити акаунт" : "Увійти";
        document.getElementById("cab-auth-error").textContent = "";
      });
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const mode = form.dataset.mode;
      const email = document.getElementById("cab-email").value.trim();
      const password = document.getElementById("cab-pass").value;
      const nickname = document.getElementById("cab-nick").value.trim();
      const role = document.getElementById("cab-role").value;
      const errEl = document.getElementById("cab-auth-error");
      const btn = document.getElementById("cab-auth-submit");

      if (mode === "register" && nickname.length < 2) {
        errEl.textContent = "Нікнейм має містити мінімум 2 символи.";
        return;
      }

      errEl.textContent = "";
      btn.disabled = true;
      try {
        if (mode === "register") {
          await registerUser(email, password, nickname, role);
        } else {
          await loginUser(email, password);
        }
        renderHeader();
        renderCabinetPage();
      } catch (err) {
        errEl.textContent = err.message;
        btn.disabled = false;
      }
    });
    return;
  }

  const isOwnerOrMod = currentUser.role === "owner" || currentUser.role === "moderator";
  const isMod = currentUser.role === "moderator";

  root.innerHTML = `
    <div class="cab-box wide">
      <div class="cab-topbar">
        <div class="user-badge">
          <b>${escapeHTML(currentUser.nickname)}</b>
          <span class="role-tag">${ROLE_LABELS[currentUser.role] || "Гравець"}</span>
          <small style="color:var(--muted)">(${escapeHTML(currentUser.email)})</small>
        </div>
        <button type="button" class="cab-link" id="cab-logout-btn">Вийти з акаунта</button>
      </div>

      ${!isOwnerOrMod ? `
        <p style="color:var(--muted)">Ви увійшли як <b>Гравець</b>. Тепер при відкритті відгуків на будь-якому сервері ваш нікнейм підставлятиметься автоматично.</p>
      ` : `
        <h2 style="margin-bottom:14px">Подати сервер на публікацію</h2>
        <form id="cab-server-form" class="cab-form">
          <label>
            Назва сервера
            <input type="text" id="srv-name" placeholder="Напр. KyivCraft" maxlength="40" required>
          </label>
          <label>
            Категорія (ігровий режим)
            <select id="srv-category">
              <option value="survival">Виживання</option>
              <option value="anarchy">Анархія</option>
              <option value="minigames">Мініігри</option>
            </select>
          </label>
          <label>
            IP-адреса сервера
            <input type="text" id="srv-ip" placeholder="play.kyivcraft.ua" maxlength="60" required>
          </label>
          <label>
            Платформа та версія
            <input type="text" id="srv-platform" placeholder="Java · 1.20–1.21" maxlength="40" required>
          </label>
          <label>
            Офіційний сайт або Telegram-канал (необов'язково)
            <input type="url" id="srv-website" placeholder="https://...">
          </label>
          <label>
            Короткий опис для картки в каталозі (до 200 символів)
            <textarea id="srv-desc" rows="2" maxlength="200" placeholder="Лампове виживання з приватами та економікою..." required></textarea>
          </label>
          <label>
            Детальний опис для сторінки сервера (правила, фішки, донат, особливості)
            <textarea id="srv-full-desc" rows="5" maxlength="2500" placeholder="Розкажіть гравцям усе про ваш сервер..."></textarea>
          </label>
          <label class="file-drop">
            Скріншоти сервера (до 5 фото, PNG/JPG/WebP)
            <input type="file" id="srv-images" accept="image/*" multiple>
            <div id="srv-img-preview" class="img-preview-grid"></div>
          </label>
          <div id="srv-error" class="form-error"></div>
          <div id="srv-success" class="form-success"></div>
          <button type="submit" class="submit-btn" id="srv-submit">Відправити на перевірку модератору</button>
        </form>

        <hr style="border-color:var(--line); margin: 32px 0;">
        <h3>Мої подані сервери</h3>
        <div id="my-servers-list" class="mod-grid">Завантаження...</div>
      `}

      ${isMod ? `
        <hr style="border-color:var(--line); margin: 32px 0;">
        <h2>🛡 Панель модератора: заявки на перевірку</h2>
        <div id="mod-servers-list" class="mod-grid">Завантаження заявок...</div>
      ` : ""}
    </div>
  `;

  document.getElementById("cab-logout-btn").addEventListener("click", logoutUser);

  if (isOwnerOrMod) {
    const fileInput = document.getElementById("srv-images");
    const previewGrid = document.getElementById("srv-img-preview");

    fileInput.addEventListener("change", () => {
      previewGrid.innerHTML = "";
      const files = Array.from(fileInput.files).slice(0, 5);
      files.forEach((f) => {
        const url = URL.createObjectURL(f);
        previewGrid.insertAdjacentHTML("beforeend", `<img src="${url}" alt="Прев'ю">`);
      });
    });

    document.getElementById("cab-server-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("srv-error");
      const okEl = document.getElementById("srv-success");
      const btn = document.getElementById("srv-submit");

      errEl.textContent = "";
      okEl.textContent = "";
      btn.disabled = true;
      btn.textContent = "Завантаження фото та збереження...";

      try {
        const files = Array.from(fileInput.files).slice(0, 5);
        const imageUrls = files.length > 0 ? await uploadServerImages(files) : [];

        const payload = {
          owner_id: currentUser.id,
          name: document.getElementById("srv-name").value.trim(),
          category: document.getElementById("srv-category").value,
          ip: document.getElementById("srv-ip").value.trim(),
          platform: document.getElementById("srv-platform").value.trim(),
          website: document.getElementById("srv-website").value.trim() || null,
          description: document.getElementById("srv-desc").value.trim(),
          full_description: document.getElementById("srv-full-desc").value.trim() || null,
          images: imageUrls,
          status: "pending"
        };

        const res = await fetch(`${SUPABASE_URL}/rest/v1/servers`, {
          method: "POST",
          headers: getHeaders(),
          body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error("Не вдалося зберегти заявку в базу");

        e.target.reset();
        previewGrid.innerHTML = "";
        okEl.textContent = "Заявку успішно відправлено! Вона з'явиться в каталозі після перевірки модератором.";
        loadMyServers();
        if (isMod) loadModQueue();
      } catch (err) {
        errEl.textContent = err.message;
      } finally {
        btn.disabled = false;
        btn.textContent = "Відправити на перевірку модератору";
      }
    });

    loadMyServers();
  }

  if (isMod) {
    loadModQueue();
  }
}

async function loadMyServers() {
  const box = document.getElementById("my-servers-list");
  if (!box || !currentUser) return;

  const res = await fetch(`${SUPABASE_URL}/rest/v1/servers?owner_id=eq.${currentUser.id}&select=*&order=created_at.desc`, {
    headers: getHeaders()
  });
  const list = res.ok ? await res.json() : [];

  if (list.length === 0) {
    box.innerHTML = `<p style="color:var(--muted)">Ви ще не подавали жодного сервера.</p>`;
    return;
  }

  box.innerHTML = list.map((s) => `
    <div class="mod-card">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
        <b>${escapeHTML(s.name)}</b>
        <span class="status-pill ${s.status}">${STATUS_LABELS[s.status] || s.status}</span>
      </div>
      <small>IP: <b>${escapeHTML(s.ip)}</b> · ${CATEGORY_NAMES[s.category] || s.category}</small>
      <p style="font-size:0.9rem; color:var(--muted)">${escapeHTML(s.description)}</p>
    </div>
  `).join("");
}

async function loadModQueue() {
  const box = document.getElementById("mod-servers-list");
  if (!box) return;

  const res = await fetch(`${SUPABASE_URL}/rest/v1/servers?status=eq.pending&select=*,profiles(nickname)&order=created_at.asc`, {
    headers: getHeaders()
  });
  const list = res.ok ? await res.json() : [];

  if (list.length === 0) {
    box.innerHTML = `<p style="color:var(--muted)">Нових заявок на перевірку немає ✓</p>`;
    return;
  }

  box.innerHTML = list.map((s) => {
    const imgs = (s.images || []).map((url) => `<a href="${escapeHTML(url)}" target="_blank"><img src="${escapeHTML(url)}" alt="Скріншот"></a>`).join("");
    return `
      <div class="mod-card">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <b>${escapeHTML(s.name)}</b>
          <span class="tag">${CATEGORY_NAMES[s.category] || s.category}</span>
        </div>
        <small>IP: <b>${escapeHTML(s.ip)}</b> (${escapeHTML(s.platform)}) · Від: <b>${escapeHTML(s.profiles?.nickname || "Невідомо")}</b></small>
        <p style="font-size:0.9rem">${escapeHTML(s.description)}</p>
        ${s.full_description ? `<p style="font-size:0.85rem; color:var(--muted)">${escapeHTML(s.full_description)}</p>` : ""}
        ${imgs ? `<div class="img-preview-grid">${imgs}</div>` : ""}
        <div class="mod-actions">
          <button type="button" class="btn-approve" data-mod-id="${s.id}" data-status="approved">✓ Схвалити</button>
          <button type="button" class="btn-reject" data-mod-id="${s.id}" data-status="rejected">✕ Відхилити</button>
        </div>
      </div>
    `;
  }).join("");
}

// ==========================================
// 7. МОДАЛЬНЕ ВІКНО ВІДГУКІВ (для карток каталогу)
// ==========================================
function initReviewModal() {
  if (document.getElementById("review-modal")) return;

  document.body.insertAdjacentHTML("beforeend", `
    <div id="review-modal" class="modal-backdrop" hidden>
      <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="modal-head">
          <div>
            <span class="tag">Відгуки гравців</span>
            <h3 id="modal-title">Сервер</h3>
          </div>
          <button type="button" class="modal-close" aria-label="Закрити вікно">✕</button>
        </div>
        <div id="reviews-list" class="reviews-list"></div>
        <form id="review-form" class="review-form" novalidate>
          <div class="form-row">
            <input type="text" id="rev-author" placeholder="Твій нік у Minecraft" maxlength="24" required>
            <select id="rev-rating" aria-label="Оцінка">
              <option value="5">★★★★★ (5)</option>
              <option value="4">★★★★☆ (4)</option>
              <option value="3">★★★☆☆ (3)</option>
              <option value="2">★★☆☆☆ (2)</option>
              <option value="1">★☆☆☆☆ (1)</option>
            </select>
          </div>
          <textarea id="rev-text" rows="3" placeholder="Напиши свої враження про сервер..." maxlength="300" required></textarea>
          <div id="rev-error" class="form-error"></div>
          <button type="submit" class="submit-btn" id="rev-submit">Опублікувати відгук</button>
        </form>
      </div>
    </div>
  `);

  const modal = document.getElementById("review-modal");
  const form = document.getElementById("review-form");

  modal.addEventListener("click", (e) => {
    if (e.target === modal || e.target.closest(".modal-close")) {
      modal.hidden = true;
      activeReviewServer = null;
    }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeReviewServer) return;

    const author = document.getElementById("rev-author").value.trim();
    const text = document.getElementById("rev-text").value.trim();
    const rating = Number(document.getElementById("rev-rating").value);
    const errorEl = document.getElementById("rev-error");
    const submitBtn = document.getElementById("rev-submit");

    if (author.length < 2) {
      errorEl.textContent = "Вкажи нікнейм (мінімум 2 символи).";
      return;
    }
    if (text.length < 5) {
      errorEl.textContent = "Відгук занадто короткий (мінімум 5 символів).";
      return;
    }

    errorEl.textContent = "";
    submitBtn.disabled = true;
    submitBtn.textContent = "Збереження...";

    try {
      await addReviewToDB(activeReviewServer.ip, author, rating, text);
      form.reset();
      if (currentUser) document.getElementById("rev-author").value = currentUser.nickname;
      renderModalReviews();
      updateAllCounters();
    } catch {
      errorEl.textContent = "Помилка з'єднання з базою. Спробуй ще раз.";
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Опублікувати відгук";
    }
  });
}

function openReviewModal(ip, name) {
  initReviewModal();
  activeReviewServer = { ip, name };
  document.getElementById("modal-title").textContent = name;
  document.getElementById("rev-error").textContent = "";
  const authorInput = document.getElementById("rev-author");
  if (currentUser && !authorInput.value) {
    authorInput.value = currentUser.nickname;
  }
  renderModalReviews();
  document.getElementById("review-modal").hidden = false;
}

function renderModalReviews() {
  const listEl = document.getElementById("reviews-list");
  if (!listEl || !activeReviewServer) return;

  const reviews = getServerReviews(activeReviewServer.ip);
  if (reviews.length === 0) {
    listEl.innerHTML = `<p class="empty-reviews">Поки що немає відгуків. Будь першим, хто оцінить ${escapeHTML(activeReviewServer.name)}!</p>`;
    return;
  }

  listEl.innerHTML = reviews.map((rev) => {
    const dateStr = new Date(rev.created_at).toLocaleDateString("uk-UA");
    const canDelete = rev.owner_token === MY_TOKEN || currentUser?.role === "moderator";
    const deleteBtn = canDelete
      ? `<button type="button" class="del-rev" data-id="${rev.id}" title="Видалити відгук">✕</button>`
      : "";

    return `
      <div class="review-item">
        <div class="review-meta">
          <div>
            <b>${escapeHTML(rev.author)}</b>
            <span class="stars">${"★".repeat(rev.rating)}${"☆".repeat(5 - rev.rating)}</span>
          </div>
          <div class="review-right">
            <small>${dateStr}</small>
            ${deleteBtn}
          </div>
        </div>
        <p>${escapeHTML(rev.text)}</p>
      </div>
    `;
  }).join("");
}

// ==========================================
// 8. ДЕЛЕГУВАННЯ ПОДІЙ І ЗАПУСК
// ==========================================
document.addEventListener("click", async (e) => {
  // Рішення модератора
  const modBtn = e.target.closest("[data-mod-id]");
  if (modBtn) {
    const id = Number(modBtn.dataset.modId);
    const status = modBtn.dataset.status;
    modBtn.disabled = true;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/servers?id=eq.${id}`, {
      method: "PATCH",
      headers: getHeaders(),
      body: JSON.stringify({ status })
    });
    if (res.ok) {
      loadModQueue();
      loadMyServers();
    } else {
      modBtn.disabled = false;
    }
    return;
  }

  // Копіювання IP
  const ipBtn = e.target.closest(".ip");
  if (ipBtn) {
    const label = ipBtn.querySelector("span");
    const origText = label.dataset.orig || label.textContent;
    label.dataset.orig = origText;
    try {
      await navigator.clipboard.writeText(ipBtn.dataset.ip);
      label.textContent = "IP скопійовано ✓";
      ipBtn.classList.add("copied");
    } catch {
      label.textContent = "Скопіюй вручну: " + ipBtn.dataset.ip;
    }
    clearTimeout(ipBtn._timer);
    ipBtn._timer = setTimeout(() => {
      label.textContent = origText;
      ipBtn.classList.remove("copied");
    }, 1500);
    return;
  }

  // Відгуки (модалка в каталозі)
  const revBtn = e.target.closest(".reviews-btn");
  if (revBtn) {
    openReviewModal(revBtn.dataset.ip, revBtn.dataset.name);
    return;
  }

  // Видалення відгуку (працює і в модалці, і на сторінці server.html)
  const delBtn = e.target.closest(".del-rev");
  if (delBtn) {
    const id = Number(delBtn.dataset.id);
    delBtn.disabled = true;
    try {
      await deleteReviewFromDB(id);
      if (activeReviewServer) renderModalReviews();
      if (currentPage === "server.html") renderInlineServerReviews();
      updateAllCounters();
    } catch {
      delBtn.disabled = false;
    }
  }
});

(async function initApp() {
  await restoreSession();
  renderHeader();
  renderFooter();

  if (currentPage === "cabinet.html") {
    renderCabinetPage();
  } else if (currentPage === "server.html") {
    renderServerPage();
  } else {
    renderServers();
  }

  await Promise.all([fetchApprovedServers(), fetchAllReviews()]);
})();