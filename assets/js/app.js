/* ChinaBuy — клиентская SPA-логика (порт Flask-приложения в браузер) */
(function () {
  "use strict";

  var CATEGORIES = window.CHINABUY_DATA.categories || [];
  var BASE_PRODUCTS = (window.CHINABUY_DATA.products || []).slice();
  var PRODUCTS = [];
  var USERS = window.CHINABUY_DATA.users || [];

  var CART_KEY = "chinabuy_cart_v1";
  var DELIVERY_KEY = "chinabuy_delivery_v1";
  var SESSION_KEY = "chinabuy_session_v1";
  var ORDERS_KEY = "chinabuy_orders_v1";
  var USERS_KEY = "chinabuy_users_v1";
  var PRODUCTS_KEY = "chinabuy_products_v1";

  var PLACEHOLDER = "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff0e8"/><stop offset="1" stop-color="#e7f5ef"/></linearGradient></defs><rect width="640" height="640" rx="36" fill="url(#g)"/><circle cx="320" cy="260" r="95" fill="#f45b35" opacity=".12"/><path d="M230 390h180l-20 90H250z" fill="#f45b35" opacity=".18"/><text x="320" y="310" text-anchor="middle" font-family="Arial,sans-serif" font-size="54" font-weight="700" fill="#f45b35">ChinaBuy</text><text x="320" y="535" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" fill="#777">Фото скоро появится</text></svg>');

  var DELIVERY_RATES = {
    economy: { base: 350, perItem: 35, label: "Эконом", eta: "20–35 дней" },
    standard: { base: 650, perItem: 55, label: "Стандартная", eta: "12–20 дней" },
    express: { base: 1200, perItem: 90, label: "Ускоренная", eta: "7–12 дней" }
  };
  var ALLOWED_PAYMENTS = ["Visa", "Mastercard", "МИР", "SberPay", "AliExpress", "Alipay", "WeChat Pay"];
  var PER_PAGE = 12;
  var HOME_STEP = 8;
  var STATE = { query: "", page: 1, activeOnly: true, homeLoaded: 8, homeCategory: null };

  /* ---------- Каталог: демо-данные + изменения из админ-панели ---------- */
  function readProductEdits() {
    var v = load(PRODUCTS_KEY, null);
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  }
  function saveProductEdits(edits) {
    store(PRODUCTS_KEY, edits);
    mergeProducts();
  }
  function mergeProducts() {
    var edits = readProductEdits();
    var base = [];
    var seenBase = {};
    for (var i = 0; i < BASE_PRODUCTS.length; i++) {
      var p = BASE_PRODUCTS[i];
      seenBase[p.id] = true;
      if (edits[p.id] && edits[p.id].deleted) continue;
      base.push(edits[p.id] ? edits[p.id] : p);
    }
    var added = Object.keys(edits).filter(function (k) {
      return !seenBase[k] && edits[k] && typeof edits[k] === "object" && !edits[k].deleted;
    }).map(function (k) { return edits[k]; });
    added.sort(function (a, b) { return Number(b.createdAt || 0) - Number(a.createdAt || 0); });
    PRODUCTS.length = 0;
    if (base.length) PRODUCTS.push(base[0]);
    for (var a = 0; a < added.length; a++) PRODUCTS.push(added[a]);
    for (var b = 1; b < base.length; b++) PRODUCTS.push(base[b]);
  }
  mergeProducts();

  /* ---------- Хранилище ---------- */
  function store(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }
  function load(key, fallback) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } }
  function readCart() { return load(CART_KEY, []); }
  function saveCart(cart) { store(CART_KEY, cart); updateCounter(); renderCartUI(); }
  function readSession() { return load(SESSION_KEY, null); }
  function saveSession(u) { store(SESSION_KEY, u); updateHeader(); }
  function readOrders() { return load(ORDERS_KEY, []); }
  function saveOrders(o) { store(ORDERS_KEY, o); }
  function readDeliveryPrefs() { return load(DELIVERY_KEY, {}); }

  function readUsers() {
    var base = USERS.slice();
    var extra = load(USERS_KEY, []);
    return base.concat(extra);
  }
  function saveUsers(list) {
    store(USERS_KEY, list.filter(function (u) { return String(u.email).indexOf("@chinabuy.") < 0 && String(u.email).indexOf("@test.") < 0 && String(u.email).indexOf("@local") < 0; }));
  }

  /* ---------- Утилиты ---------- */
  function money(n) { return new Intl.NumberFormat("ru-RU").format(Math.round(n)) + " ₽"; }
  function formatInt(n) { return new Intl.NumberFormat("ru-RU").format(n); }
  function showToast(message) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(function () { el.classList.remove("show"); }, 2400);
  }
  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function escapeAttr(s) { return escapeHtml(s); }
  function categoryName(catId) {
    for (var i = 0; i < CATEGORIES.length; i++) if (Number(CATEGORIES[i].id) === Number(catId)) return CATEGORIES[i].name;
    return "Товары";
  }
  function productById(id) {
    for (var i = 0; i < PRODUCTS.length; i++) if (Number(PRODUCTS[i].id) === Number(id)) return PRODUCTS[i];
    return null;
  }
  function activeProducts() {
    if (!STATE.activeOnly) return PRODUCTS.slice();
    return PRODUCTS.filter(function (p) { return Number(p.is_active) !== 0; });
  }
  function parsedChars(p) { try { return JSON.parse(p.characteristics || "{}"); } catch (e) { return {}; } }
  function productOrder(a, b) {
    if (Number(a.id) === 1) return -1;
    if (Number(b.id) === 1) return 1;
    return Number(b.id) - Number(a.id);
  }
  function filteredProducts() {
    var q = (STATE.query || "").trim().toLowerCase();
    var list = activeProducts();
    if (q) list = list.filter(function (p) { return p.title.toLowerCase().indexOf(q) >= 0 || (categoryName(p.category_id) || "").toLowerCase().indexOf(q) >= 0; });
    return list.sort(productOrder);
  }
  function upsertProductEdits(product, deleted) {
    var edits = readProductEdits();
    var base = null;
    for (var i = 0; i < BASE_PRODUCTS.length; i++) if (Number(BASE_PRODUCTS[i].id) === Number(product.id)) base = BASE_PRODUCTS[i];
    if (base) {
      var changed = Object.keys(base).some(function (k) { return String(base[k]) !== String(product[k]); });
      if (changed || deleted) edits[product.id] = deleted ? { id: product.id, deleted: true } : product;
      else delete edits[product.id];
    } else if (deleted) {
      delete edits[product.id];
    } else {
      edits[product.id] = product;
    }
    saveProductEdits(edits);
  }
  function removeProduct(id) {
    var p = productById(id);
    if (!p) return false;
    var edits = readProductEdits();
    edits[p.id] = { id: p.id, deleted: true };
    saveProductEdits(edits);
    syncCartWithCatalog();
    updateCounter();
    return true;
  }
  function slugFromTitle(title) {
    var map = { "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e", "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f", "х": "h", "ц": "c", "ч": "ch", "ш": "sh", "щ": "sch", "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya" };
    var s = String(title || "").toLowerCase();
    var out = "";
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (map[ch] !== undefined) out += map[ch];
      else if (/[a-z0-9]/.test(ch)) out += ch;
      else out += "-";
    }
    out = out.replace(/-+/g, "-").replace(/^-|-$/g, "");
    return out.slice(0, 40) || "product";
  }

  /* ---------- Корзина ---------- */
  // Всегда берём актуальные цену/название/картинку из каталога.
  // Товары, которых нет или которые скрыты, удаляются из корзины.
  function syncCartWithCatalog() {
    var cart = readCart();
    var changed = false;
    var next = [];
    for (var i = 0; i < cart.length; i++) {
      var item = cart[i];
      var p = productById(item.id);
      if (!p || (STATE.activeOnly && Number(p.is_active) === 0)) {
        changed = true;
        continue;
      }
      if (Number(item.price) !== Number(p.price) || item.title !== p.title || item.image_url !== p.image_url) {
        item.price = Number(p.price);
        item.title = p.title;
        item.image_url = p.image_url;
        changed = true;
      }
      next.push(item);
    }
    if (changed) store(CART_KEY, next);
    return next;
  }
  function cartSubtotal() { return syncCartWithCatalog().reduce(function (s, x) { return s + Number(x.price) * Number(x.quantity); }, 0); }
  function cartCount() { return syncCartWithCatalog().reduce(function (s, x) { return s + Number(x.quantity); }, 0); }
  function addToCart(p) {
    var cart = syncCartWithCatalog();
    var found = cart.find(function (x) { return Number(x.id) === Number(p.id); });
    if (found) found.quantity = Math.min(99, found.quantity + 1);
    else cart.push({ id: Number(p.id), title: p.title, price: Number(p.price), image_url: p.image_url, quantity: 1 });
    saveCart(cart);
    showToast("Товар добавлен в корзину");
  }
  function changeQty(id, delta) {
    var cart = syncCartWithCatalog();
    var item = cart.find(function (x) { return Number(x.id) === Number(id); });
    if (!item) return;
    item.quantity += delta;
    if (item.quantity < 1) saveCart(cart.filter(function (x) { return Number(x.id) !== Number(id); }));
    else { item.quantity = Math.min(99, item.quantity); saveCart(cart); }
  }
  function removeItem(id) { saveCart(syncCartWithCatalog().filter(function (x) { return Number(x.id) !== Number(id); })); }
  function deliveryRate(method, items) {
    var rule = DELIVERY_RATES[method] || DELIVERY_RATES.standard;
    var count = (items || []).reduce(function (s, item) { return s + Number(item.quantity || 1); }, 0);
    return { cost: rule.base + rule.perItem * count, label: rule.label, eta: rule.eta };
  }

  /* ---------- Аутентификация ---------- */
  function hashDemo(s) {
    var h = 5381;
    s = String(s || "");
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return "demo$" + (h >>> 0).toString(36);
  }
  function demoUsers() {
    return [
      { id: 1, full_name: "Администратор ChinaBuy", phone: "", email: "admin@chinabuy.local", role: "admin", password_hash: hashDemo("admin123") },
      { id: 2, full_name: "Оператор ChinaBuy", phone: "", email: "operator@chinabuy.local", role: "operator", password_hash: hashDemo("operator123") }
    ];
  }
  function allUsers() { return demoUsers().concat(readUsers().filter(function (u) { return u.password_hash; })); }
  function findUserByEmail(em) {
    var list = allUsers();
    for (var i = 0; i < list.length; i++) if (String(list[i].email).toLowerCase() === String(em).toLowerCase()) return list[i];
    return null;
  }

  /* ---------- HEADER ---------- */
  function updateCounter() {
    var el = document.getElementById("cart-count");
    if (el) { var n = cartCount(); el.textContent = n > 99 ? "99+" : String(n); }
  }
  function updateHeader() {
    var user = readSession();
    var slot = document.getElementById("header-profile");
    if (slot) {
      var next = user
        ? '<a class="icon-link profile-link" href="#/profile" aria-label="Профиль"><span class="profile-icon" aria-hidden="true">♙</span><span>Профиль</span></a>'
        : '<button class="icon-link auth-open" type="button"><span class="profile-icon" aria-hidden="true">♙</span><span>Войти</span></button>';
      if (slot.getAttribute("data-sig") !== (user ? "profile" : "guest") || !slot.firstChild) {
        slot.innerHTML = next;
        slot.setAttribute("data-sig", user ? "profile" : "guest");
      }
    }
    updateCounter();
  }

  /* ---------- Hero ---------- */
  var heroTimer = null, heroIdx = 0;
  function heroSlides() {
    return [
      { klass: "slide-one", eyebrow: "Специальное предложение", h1: 'Скидки до 70%<br><em>на спорт</em>', p: "Подготовьтесь к новым целям с полезными товарами для тренировок.", photo: "assets/img/hero-sport.svg", alt: "Спортивная тренировка" },
      { klass: "slide-two", eyebrow: "Обновление каталога", h1: "Новинки <em>2026</em>", p: "Свежие находки, интересные гаджеты и стильные вещи для каждого дня.", photo: "assets/img/hero-tech.svg", alt: "Современные гаджеты" },
      { klass: "slide-three", eyebrow: "Покупать удобно", h1: "Бесплатная<br><em>доставка</em>", p: "Соберите заказ из любимых товаров — условия доставки уточняются при оформлении.", photo: "assets/img/hero-delivery.svg", alt: "Покупки и доставка" }
    ];
  }
  function startHero(slides, dots) {
    clearInterval(heroTimer);
    if (!slides.length) return;
    heroIdx = 0;
    var show = function (n) {
      n = (n + slides.length) % slides.length;
      for (var j = 0; j < slides.length; j++) slides[j].style.display = j === n ? "" : "none";
      for (var k = 0; k < dots.length; k++) dots[k].classList.toggle("selected", k === n);
      heroIdx = n;
    };
    var restart = function () { clearInterval(heroTimer); heroTimer = setInterval(function () { show(heroIdx + 1); }, 5200); };
    var prev = document.querySelector("#hero [data-hp]");
    var next = document.querySelector("#hero [data-hn]");
    if (prev) prev.addEventListener("click", function () { show(heroIdx - 1); restart(); });
    if (next) next.addEventListener("click", function () { show(heroIdx + 1); restart(); });
    for (var d = 0; d < dots.length; d++) dots[d].addEventListener("click", (function (i) { return function () { show(i); restart(); }; })(d));
    show(0); restart();
  }

  /* ---------- Карточки ---------- */
  function smallUrl(url) {
    return String(url || '').replace(/\/?assets\/img\/products\/([^\/]+)$/, "assets/img/products/small/$1");
  }
  function prodImg(url, small, eager) {
    var u = escapeAttr(url || PLACEHOLDER);
    var sm = small ? u.replace(/\/?assets\/img\/products\/([^\/]+)$/, "assets/img/products/small/$1") : u;
    return '<img src="' + sm + '" srcset="' + sm + ' 400w, ' + u + ' 800w" sizes="' + (small ? '(max-width:720px) 50vw, 240px' : '(max-width:720px) 100vw, 560px') + '" alt="" width="800" height="800" decoding="async"' + (eager ? ' fetchpriority="high"' : ' loading="lazy"') + ' onerror="this.onerror=null;this.src=\'' + PLACEHOLDER + '\'">';
  }
  function productCard(p) {
    return '<article class="product-card"><a class="product-image-wrap" href="#/product/' + p.id + '"><img src="' + escapeAttr(smallUrl(p.image_url)) + '" srcset="' + escapeAttr(smallUrl(p.image_url)) + ' 400w, ' + escapeAttr(p.image_url) + ' 800w" sizes="(max-width:720px) 50vw, 240px" alt="' + escapeAttr(p.title) + '" width="800" height="800" decoding="async" loading="lazy" onerror="this.onerror=null;this.src=\'' + PLACEHOLDER + '\'"><span class="image-tag">Находка</span></a>'
      + '<div class="product-info"><div class="rating"><span>★</span> ' + Number(p.rating).toFixed(1) + ' <small>· ' + escapeHtml(categoryName(p.category_id)) + '</small></div>'
      + '<h3><a href="#/product/' + p.id + '">' + escapeHtml(p.title) + '</a></h3>'
      + '<div class="price-row"><div><strong>' + money(p.price) + '</strong>' + (p.old_price ? '<del>' + money(p.old_price) + '</del>' : '') + '</div>'
      + '<button class="add-btn" data-add="' + p.id + '" aria-label="Добавить в корзину">+</button></div></div></article>';
  }
  function miniProduct(p) {
    return '<a class="mini-product" href="#/product/' + p.id + '"><img src="' + escapeAttr(smallUrl(p.image_url)) + '" srcset="' + escapeAttr(smallUrl(p.image_url)) + ' 400w, ' + escapeAttr(p.image_url) + ' 800w" sizes="48px" alt="" width="800" height="800" decoding="async" loading="lazy" onerror="this.onerror=null;this.src=\'' + PLACEHOLDER + '\'"><span><b>' + escapeHtml(p.title) + '</b><strong>' + money(p.price) + '</strong></span></a>';
  }
  function recommendItem(p) {
    return '<a class="recommend-item" href="#/product/' + p.id + '"><img src="' + escapeAttr(smallUrl(p.image_url)) + '" srcset="' + escapeAttr(smallUrl(p.image_url)) + ' 400w, ' + escapeAttr(p.image_url) + ' 800w" sizes="48px" alt="" width="800" height="800" decoding="async" loading="lazy" onerror="this.onerror=null;this.src=\'' + PLACEHOLDER + '\'"><div><b>' + escapeHtml(p.title) + '</b><span>' + money(p.price) + '</span></div></a>';
  }

  /* ---------- Views ---------- */
  function viewIndex() {
    var active = activeProducts().slice().sort(productOrder);
    var bestsellers = active.slice().sort(function (a, b) { return (Number(b.rating) - Number(a.rating)) || (Number(b.id) - Number(a.id)); }).slice(0, 4);
    var recommended = active.slice().sort(function (a, b) { return Number(b.id) - Number(a.id); }).slice(4, 8);
    var slides = heroSlides().map(function (s, i) {
      return '<article class="slide active ' + s.klass + '"' + (i ? ' style="display:none"' : '') + '><div class="hero-copy"><span class="eyebrow">' + escapeHtml(s.eyebrow) + '</span><h1>' + s.h1 + '</h1><p>' + escapeHtml(s.p) + '</p><a class="primary-btn" href="#/catalog">Смотреть каталог →</a></div><img class="hero-photo" src="' + escapeAttr(s.photo) + '" alt="' + escapeAttr(s.alt) + '" width="800" height="600" decoding="async"' + (i === 0 ? ' fetchpriority="high"' : '') + ' onerror="this.onerror=null;this.src=\'' + PLACEHOLDER + '\'"></article>';
    }).join("");
    var dots = heroSlides().map(function (_, i) { return '<button' + (i === 0 ? ' class="selected"' : '') + ' aria-label="Слайд ' + (i + 1) + '" data-hd="' + i + '"></button>'; }).join("");

    return '<section class="hero-wrap"><div class="hero" id="hero">' + slides
      + '<button class="hero-arrow prev" data-hp aria-label="Предыдущий слайд">‹</button><button class="hero-arrow next" data-hn aria-label="Следующий слайд">›</button><div class="hero-dots" id="hero-dots">' + dots + '</div></div></section>'
      + '<section class="section" id="catalog"><div class="section-heading"><div><span class="eyebrow">Выбирайте своё</span><h2>Популярные категории</h2></div></div><div class="category-scroller" id="categories">' + CATEGORIES.map(function (c) { return '<button type="button" class="category-chip" data-cat="' + escapeAttr(c.name) + '"><span>' + escapeHtml(c.icon) + '</span>' + escapeHtml(c.name) + '</button>'; }).join("") + '</div></section>'
      + '<section class="section" id="products"><div class="section-heading"><div><span class="eyebrow">Подборка ChinaBuy</span><h2>Популярные товары</h2></div><span class="muted" id="product-count">' + active.length + ' товаров</span></div>'
      + '<div class="product-grid" id="product-grid" data-loaded="' + Math.min(HOME_STEP, active.length) + '">' + active.slice(0, HOME_STEP).map(productCard).join("") + '</div>'
      + (active.length > HOME_STEP ? '<div class="load-more-wrap"><button class="secondary-btn" id="home-load-more" type="button">Смотреть ещё</button></div>' : '')
      + '</section>'
      + (bestsellers.length ? '<section class="section highlight-section"><div class="section-heading"><div><span class="eyebrow">Выбор покупателей</span><h2>Хиты продаж</h2></div></div><div class="mini-grid">' + bestsellers.map(miniProduct).join("") + '</div></section>' : '')
      + (recommended.length ? '<section class="section"><div class="section-heading"><div><span class="eyebrow">Подобрали для вас</span><h2>Рекомендуем</h2></div></div><div class="recommend-strip">' + recommended.map(recommendItem).join("") + '</div></section>' : '')
      + '<section class="benefits"><div><span>🚚</span><b>Удобная доставка</b><small>Условия заказа — в одном месте</small></div><div><span>💬</span><b>Помощь с выбором</b><small>Подскажем по товарам</small></div><div><span>🧡</span><b>Покупать просто</b><small>Без лишних шагов</small></div></section>';
  }

  function viewCatalog() {
    var list = filteredProducts();
    var start = (STATE.page - 1) * PER_PAGE;
    var pageItems = list.slice(start, start + PER_PAGE);
    var total = list.length;
    var hasMore = start + PER_PAGE < total;
    return '<section class="section"><div class="section-heading"><div><span class="eyebrow">Подборка ChinaBuy</span><h2>' + (STATE.query ? "Результаты поиска" : "Популярные товары") + '</h2></div><span class="muted" id="product-count">' + total + ' товаров</span></div>'
      + (total ? '<div class="product-grid" id="product-grid" data-page="' + STATE.page + '">' + pageItems.map(productCard).join("") + '</div>'
        + (hasMore ? '<div class="load-more-wrap"><button class="secondary-btn" id="load-more-products" type="button">Смотреть ещё</button></div>' : '')
        : '<div class="empty-state">По вашему запросу ничего не найдено.</div>')
      + '</section>';
  }

  function viewProduct(id) {
    var p = productById(id);
    if (!p || (STATE.activeOnly && Number(p.is_active) === 0)) return messageView("Страница не найдена", "Похоже, такого товара не существует.");
    var specs = parsedChars(p);
    var specHtml = '<section class="spec-card"><h2>Характеристики</h2>';
    if (Object.keys(specs).length) {
      specHtml += '<dl>' + Object.keys(specs).map(function (k) { return '<div><dt>' + escapeHtml(k) + '</dt><dd>' + escapeHtml(specs[k]) + '</dd></div>'; }).join("") + '</dl>';
    } else specHtml += '<p>Подробные характеристики уточняются.</p>';
    specHtml += '</section>';
    return '<div class="section product-page"><div class="breadcrumbs"><a href="#/">Главная</a> / <span>' + escapeHtml(p.title) + '</span></div>'
      + '<div class="product-detail"><div class="detail-image"><img src="' + escapeAttr(p.image_url) + '" srcset="' + escapeAttr(smallUrl(p.image_url)) + ' 400w, ' + escapeAttr(p.image_url) + ' 800w" sizes="(max-width:720px) 100vw, 560px" alt="' + escapeAttr(p.title) + '" width="800" height="800" decoding="async" fetchpriority="high" onerror="this.onerror=null;this.src=\'' + PLACEHOLDER + '\'"></div>'
      + '<div class="detail-info"><span class="eyebrow">' + escapeHtml(categoryName(p.category_id)) + '</span><h1>' + escapeHtml(p.title) + '</h1>'
      + '<div class="rating detail-rating"><span>★</span> ' + Number(p.rating).toFixed(1) + ' / 5</div>'
      + '<div class="detail-price"><strong>' + money(p.price) + '</strong>' + (p.old_price ? '<del>' + money(p.old_price) + '</del>' : '') + '</div>'
      + '<p class="detail-description">' + escapeHtml(p.description || "Практичный и стильный товар для повседневного использования.") + '</p>'
      + '<button class="primary-btn detail-add" data-add="' + p.id + '">Добавить в корзину</button><a class="secondary-btn" href="#/cart">Перейти в корзину</a></div></div>'
      + specHtml + '</div>';
  }

  function viewCart() {
    var cart = syncCartWithCatalog();
    var rows = cart.length ? cart.map(function (item) {
      return '<article class="cart-row"><img src="' + escapeAttr(item.image_url || PLACEHOLDER) + '" alt="" width="800" height="800" decoding="async" loading="lazy" onerror="this.onerror=null;this.src=\'' + PLACEHOLDER + '\'"><div class="cart-row-info"><b>' + escapeHtml(item.title) + '</b><strong>' + money(item.price) + '</strong><button class="remove-link" type="button" data-remove="' + item.id + '">Удалить</button></div>'
        + '<div class="quantity"><button type="button" aria-label="Уменьшить" data-qty="' + item.id + ':-1">−</button><span>' + item.quantity + '</span><button type="button" aria-label="Увеличить" data-qty="' + item.id + ':1">+</button></div>'
        + '<strong class="line-total">' + money(item.price * item.quantity) + '</strong></article>';
    }).join("") : '<div class="empty-state">Корзина пока пуста. <a href="#/">Перейти в каталог</a></div>';
    return '<div class="section cart-page"><div class="section-heading"><div><span class="eyebrow">Ваш выбор</span><h1>Корзина</h1></div><a class="text-link" href="#/">← Продолжить покупки</a></div>'
      + '<div id="cart-items" class="cart-items">' + rows + '</div>'
      + '<aside class="cart-summary"><div><span>Итого</span><strong id="cart-total">' + money(cartSubtotal()) + '</strong></div>'
      + '<button id="checkout-button" class="primary-btn full" type="button">Оформить заказ</button><small>Итог будет пересчитан по актуальным ценам каталога.</small></aside></div>';
  }

  function rateDesc(key) {
    var r = DELIVERY_RATES[key];
    if (key === "economy") return "Консолидированная перевозка. Тариф: 350 ₽ + 35 ₽/шт. · " + r.eta;
    if (key === "standard") return "Консолидированная авиаперевозка. Тариф: 650 ₽ + 55 ₽/шт. · " + r.eta;
    return "Приоритетная авиаперевозка. Тариф: 1 200 ₽ + 90 ₽/шт. · " + r.eta;
  }
  function viewDelivery() {
    var cart = syncCartWithCatalog();
    var prefs = readDeliveryPrefs();
    var orderHtml = cart.length ? cart.map(function (item) {
      return '<div class="delivery-order-row"><img src="' + escapeAttr(item.image_url || PLACEHOLDER) + '" alt="" width="800" height="800" decoding="async" loading="lazy" onerror="this.onerror=null;this.src=\'' + PLACEHOLDER + '\'"><span>' + escapeHtml(item.title) + ' × ' + item.quantity + '</span><b>' + money(item.price * item.quantity) + '</b></div>';
    }).join("") : '<div class="empty-state">Корзина пуста. <a href="#/">Выберите товары</a>, чтобы рассчитать доставку.</div>';
    var method = prefs.method || "standard";
    var rates = Object.keys(DELIVERY_RATES).map(function (key) {
      var r = DELIVERY_RATES[key];
      return '<label class="shipping-option"><input type="radio" name="shipping" value="' + key + '"' + (method === key ? " checked" : "") + '><span><b>' + escapeHtml(r.label) + '</b><small>' + rateDesc(key) + '</small></span><strong id="rate-' + key + '">' + money(r.base + r.perItem * cartCount()) + '</strong></label>';
    }).join("");
    return '<div class="section delivery-page"><div class="section-heading"><div><span class="eyebrow">ChinaBuy · логистика</span><h1>Доставка из Китая</h1><p class="muted">Выберите товары в корзине, укажите город и сравните варианты перевозки.</p></div><a class="text-link" href="#/cart">Открыть корзину →</a></div>'
      + '<div class="delivery-layout"><section class="delivery-main"><div class="delivery-box"><h2>Ваш заказ</h2><div class="delivery-order-items">' + orderHtml + '</div><div class="delivery-subtotal"><span>Стоимость товаров</span><strong id="delivery-subtotal">' + money(cartSubtotal()) + '</strong></div></div>'
      + '<div class="delivery-box"><h2>Куда доставить</h2><label class="delivery-destination">Страна, город и почтовый индекс<input id="delivery-destination" type="text" value="' + escapeAttr(prefs.destination || "") + '" placeholder="Например: Латвия, Рига, LV-1001" autocomplete="shipping postal-code"></label></div>'
      + '<div class="delivery-box"><h2>Способ транспортировки</h2><div class="shipping-options">' + rates + '</div><p class="delivery-note">Сроки указаны ориентировочно для демонстрационного тарифа ChinaBuy и отсчитываются после приёмки товара на складе в Китае. Фактический тариф и срок зависят от страны, города, веса, габаритов, таможенного оформления и доступности перевозчика.</p></div></section>'
      + '<aside class="delivery-summary"><h2>Расчёт заказа</h2><div><span>Товары</span><strong id="summary-products">' + money(cartSubtotal()) + '</strong></div><div><span>Доставка</span><strong id="summary-shipping">—</strong></div><div class="delivery-total"><span>Итого</span><strong id="summary-total">—</strong></div><button class="primary-btn full" id="delivery-continue" type="button">Продолжить оформление</button><small>Точная сумма доставки для учебного тарифа будет пересчитана сервером при оформлении заказа.</small></aside></div></div>';
  }

  function viewCheckout() {
    var cart = syncCartWithCatalog();
    var prefs = readDeliveryPrefs();
    var method = prefs.method || "standard";
    var rate = deliveryRate(method, cart);
    var user = readSession();
    var total = cartSubtotal() + rate.cost;
    var pay = [["Visa", "VISA", "visa"], ["Mastercard", "●●", "mastercard"], ["МИР", "МИР", "mir"], ["SberPay", "SberPay", "sber"], ["AliExpress", "AliExpress", "aliexpress"], ["Alipay", "Alipay", "alipay"], ["WeChat Pay", "WeChat Pay", "wechat"]]
      .map(function (m, i) { return '<label class="payment-option"><input type="radio" name="payment_method" value="' + m[0] + '"' + (i === 0 ? " checked" : "") + '><span class="payment-brand ' + m[2] + '"><b>' + m[1] + '</b><small>' + m[0] + '</small></span><span class="payment-check">✓</span></label>'; }).join("");
    return '<div class="section checkout-page"><div class="section-heading"><div><span class="eyebrow">ПОСЛЕДНИЙ ШАГ</span><h1>Оформление заказа<span class="title-spark">✳</span></h1><p class="muted">Заполни данные — и мы передадим заказ в обработку.</p></div></div>'
      + '<form id="checkout-form" class="checkout-form" novalidate><label>ФИО<input name="full_name" required minlength="3" value="' + escapeAttr(user ? user.full_name : "") + '" placeholder="Иванов Иван Иванович"></label>'
      + '<label>Телефон<input name="phone" required data-phone inputmode="tel" value="' + escapeAttr(user ? user.phone : "") + '" placeholder="+7 (999) 123-45-67"></label>'
      + '<label class="wide">Адрес доставки<textarea name="address" required minlength="8" rows="3" placeholder="Город, улица, дом, квартира, индекс">' + escapeHtml(prefs.destination || "") + '</textarea></label>'
      + '<input type="hidden" name="delivery_method" value="' + method + '">'
      + '<div class="checkout-shipping wide"><span>Способ доставки</span><strong id="checkout-delivery-label">' + escapeHtml(rate.label + " · " + rate.eta) + '</strong><a href="#/delivery">Изменить способ и посмотреть тарифы</a></div>'
      + '<section class="payment-section wide" aria-labelledby="payment-heading"><div class="payment-heading"><div><span class="eyebrow">КАК ТЕБЕ УДОБНО</span><h2 id="payment-heading">Способ оплаты</h2></div><span class="payment-secure">⌁ Удобно и просто</span></div><p class="payment-hint">Выбери предпочтительный способ оплаты заказа.</p><div class="payment-methods">' + pay + '</div></section>'
      + '<div class="checkout-total"><span>Итого к оплате с доставкой</span><strong id="checkout-total">' + money(total) + '</strong></div>'
      + '<p class="checkout-legal wide">Нажимая «Подтвердить заказ», ты соглашаешься с <a href="#/terms">пользовательским соглашением</a> и подтверждаешь ознакомление с <a href="#/privacy">политикой конфиденциальности</a>.</p>'
      + '<button class="primary-btn full wide checkout-submit" type="submit">Подтвердить заказ <span>↗</span></button></form></div>';
  }

  function viewSuccess(order) {
    return '<div class="section success-page"><div class="success-icon">✓</div><h1>Спасибо за заказ!</h1>'
      + '<p>Заказ №' + order.id + ' принят. Сумма: <strong>' + money(order.total) + '</strong></p>'
      + '<p>Выбранный способ оплаты: <strong>' + escapeHtml(order.payment_method) + '</strong></p>'
      + '<p>Доставка: <strong>' + escapeHtml(order.delivery_method) + '</strong> · ' + money(order.delivery_cost) + ' · ' + escapeHtml(order.delivery_eta) + '</p>'
      + '<p class="muted">Срок ориентировочный; оператор подтвердит возможность и условия перевозки.</p>'
      + '<a class="primary-btn" href="#/">Вернуться в магазин</a></div>';
  }
  function messageView(title, message) {
    return '<div class="section success-page"><h1>' + escapeHtml(title) + '</h1><p>' + escapeHtml(message) + '</p><a class="primary-btn" href="#/">На главную</a></div>';
  }

  function viewProfile() {
    var user = readSession();
    if (!user) return messageView("Доступ запрещён", "Войдите в аккаунт, чтобы продолжить.");
    var orders = readOrders().filter(function (o) { return o.user_id === user.id; });
    var ordersHtml = orders.length
      ? '<div class="table-wrap"><table><thead><tr><th>Заказ</th><th>Дата</th><th>Сумма</th><th>Доставка</th><th>Срок</th><th>Статус</th></tr></thead><tbody>' + orders.map(function (o) { return '<tr><td>№' + o.id + '</td><td>' + o.created_at + '</td><td>' + money(o.total) + '</td><td>' + escapeHtml(o.delivery_method) + ' · ' + money(o.delivery_cost) + '</td><td>' + escapeHtml(o.delivery_eta) + '</td><td>' + escapeHtml(o.status) + '</td></tr>'; }).join("") + '</tbody></table></div>'
      : '<div class="empty-state">Пока заказов нет. <a href="#/">Перейти к покупкам</a></div>';
    return '<div class="section profile-page"><div class="section-heading"><div><span class="eyebrow">Личный кабинет</span><h1>Профиль</h1><p class="muted">Ваши данные и история заказов ChinaBuy.</p></div><a class="text-link auth-logout" href="#/">Выйти из аккаунта</a></div>'
      + '<div class="profile-card"><div class="profile-avatar">♙</div><div><h2>' + escapeHtml(user.full_name) + '</h2><p>' + escapeHtml(user.email) + '</p><p>' + escapeHtml(user.phone) + '</p></div></div>'
      + '<form class="profile-form" id="profile-form"><h2>Личные данные</h2><label>ФИО<input name="full_name" required minlength="3" value="' + escapeAttr(user.full_name) + '"></label><label>Телефон<input name="phone" required data-phone value="' + escapeAttr(user.phone) + '"></label><label>Email<input value="' + escapeAttr(user.email) + '" disabled></label><button class="primary-btn" type="submit">Сохранить изменения</button></form>'
      + '<section class="profile-orders"><div class="section-heading"><div><span class="eyebrow">Покупки</span><h2>Мои заказы</h2></div></div>' + ordersHtml + '</section></div>';
  }

  function viewStaffLogin() {
    return '<div class="section staff-login-page"><form class="staff-login-card" id="staff-login-form"><span class="eyebrow">Служебный доступ</span><h1>Вход для команды</h1>'
      + '<label>Логин (Email)<input name="username" type="email" required placeholder="admin@chinabuy.local"></label>'
      + '<label>Пароль<input name="password" type="password" required></label>'
      + '<fieldset><legend>Выберите роль</legend><label class="radio"><input type="radio" name="role" value="admin" required><span>Администратор</span></label><label class="radio"><input type="radio" name="role" value="operator" required><span>Оператор</span></label></fieldset>'
      + '<button class="primary-btn full" type="submit">Войти в панель</button>'
      + '<p class="muted">Демо-доступ: admin@chinabuy.local / admin123 · operator@chinabuy.local / operator123</p></form></div>';
  }

  function viewDashboard() {
    var user = readSession();
    if (!user || (user.role !== "admin" && user.role !== "operator")) return messageView("Доступ запрещён", "У вашей учётной записи нет прав для этой страницы.");
    var isAdmin = user.role === "admin";
    var orders = readOrders().slice().reverse();
    var orderRows = orders.length ? orders.map(function (o) {
      return '<tr><td>#' + o.id + '</td><td>' + escapeHtml(o.customer_name) + '</td><td>' + escapeHtml(o.phone) + '</td><td>' + money(o.total) + '</td><td>' + escapeHtml(o.payment_method) + '</td><td>' + escapeHtml(o.status) + '</td><td><div class="status-form"><select data-status="' + o.id + '"><option' + (o.status === "Новый" ? " selected" : "") + '>Новый</option><option' + (o.status === "В работе" ? " selected" : "") + '>В работе</option><option' + (o.status === "Выполнен" ? " selected" : "") + '>Выполнен</option></select><button class="small-btn" data-status-save="' + o.id + '">Сохранить</button></div></td></tr>';
    }).join("") : '<tr><td colspan="7" class="muted">Пока заказов нет.</td></tr>';
    var sortedProducts = PRODUCTS.slice().sort(function (a, b) { return Number(b.id) - Number(a.id) || (Number(b.createdAt || 0) - Number(a.createdAt || 0)); });
    var productRows = isAdmin ? sortedProducts.map(function (p) {
      return '<tr><td>' + escapeHtml(p.title) + '</td><td>' + escapeHtml(categoryName(p.category_id)) + '</td><td>' + money(p.price) + '</td><td>' + (Number(p.is_active) !== 0 ? "Опубликован" : "Скрыт") + '</td><td><div class="status-form">'
        + '<button class="small-btn" type="button" data-edit="' + p.id + '">Изменить</button>'
        + '<button class="small-btn" type="button" data-toggle="' + p.id + '">' + (Number(p.is_active) !== 0 ? "Скрыть" : "Опубликовать") + '</button>'
        + '<button class="small-btn danger" type="button" data-delete="' + p.id + '">Удалить</button></div></td></tr>';
    }).join("") : "";
    var catOptions = CATEGORIES.map(function (c) { return '<option value="' + c.id + '">' + escapeHtml(c.name) + '</option>'; }).join("");
    var adminHtml = isAdmin ? '<section class="spec-card"><h2>Добавить товар</h2>'
      + '<form id="product-form" class="product-form" novalidate>'
      + '<input type="hidden" name="id" value="">'
      + '<div class="product-form-grid">'
      + '<label class="wide">Название<input name="title" required maxlength="80" placeholder="Например: Термокружка 350 мл"></label>'
      + '<label>Цена, ₽<input name="price" type="number" min="1" step="1" required placeholder="790"></label>'
      + '<label>Старая цена, ₽<input name="old_price" type="number" min="0" step="1" placeholder="необязательно"></label>'
      + '<label>Категория<select name="category_id">' + catOptions + '</select></label>'
      + '<label>Рейтинг<input name="rating" type="number" min="0" max="5" step="0.1" value="4.5"></label>'
      + '<label class="wide">Описание<textarea name="description" rows="3" placeholder="Краткое описание товара"></textarea></label>'
      + '<label class="wide">Ссылка на изображение<input name="image_url" placeholder="assets/img/products/102.webp или https://…"></label>'
      + '</div>'
      + '<label class="radio product-form-check"><input type="checkbox" name="is_active" checked><span>Опубликовать на витрине</span></label>'
      + '<div class="product-form-actions"><button class="primary-btn" type="submit" id="product-form-submit">Добавить товар</button><button class="secondary-btn" type="button" id="product-form-cancel" hidden>Отмена</button></div>'
      + '<p class="muted product-form-note">Товар сохраняется в браузере и сразу появляется на витрине. Его можно изменить или удалить в таблице ниже.</p>'
      + '</form></section>' : '';
    var productSection = isAdmin ? '<section class="spec-card"><h2>Товары каталога <span class="muted product-count-badge">' + sortedProducts.length + '</span></h2><div class="table-wrap"><table><thead><tr><th>Товар</th><th>Категория</th><th>Цена</th><th>Видимость</th><th>Действия</th></tr></thead><tbody>' + productRows + '</tbody></table></div></section>' : '';
    return '<div class="section dashboard"><div class="section-heading"><div><span class="eyebrow">Рабочее пространство</span><h1>' + (isAdmin ? "Админ-панель" : "Кабинет оператора") + '</h1></div><a class="secondary-btn auth-logout" href="#/">Выйти</a></div>'
      + '<p class="muted">Вы вошли как ' + escapeHtml(user.full_name) + ' (' + escapeHtml(user.role) + ').</p>'
      + adminHtml
      + productSection
      + '<section class="spec-card"><h2>Заказы</h2>' + (orders.length ? '<div class="table-wrap"><table><thead><tr><th>№</th><th>Покупатель</th><th>Телефон</th><th>Сумма</th><th>Оплата</th><th>Статус</th><th>Обновить</th></tr></thead><tbody>' + orderRows + '</tbody></table></div>' : '<p class="muted">Пока заказов нет.</p>') + '</section>'
      + '</div>';
  }

  var LEGAL = {
    privacy: ['Политика конфиденциальности', 'Настоящая Политика описывает, какие персональные данные обрабатывает ChinaBuy при использовании сайта и оформлении заказов, для каких целей это делается и какие меры применяются для их защиты.',
      ['1. Какие данные мы получаем', 'При оформлении заказа пользователь может предоставить фамилию, имя и отчество, номер телефона, адрес доставки и сведения о составе заказа. При создании учётной записи также обрабатывается адрес электронной почты и пароль. Технически сервер может получать IP-адрес, тип браузера, дату и время обращения.'],
      ['2. Цели обработки', 'Данные используются для оформления и сопровождения заказов, связи с покупателем, доставки товаров, обработки обращений, обеспечения безопасности сайта, предотвращения злоупотреблений и выполнения обязательных требований законодательства.'],
      ['3. Правовые основания', 'Обработка осуществляется в объёме, необходимом для исполнения запроса пользователя и договора купли-продажи, с согласия пользователя в случаях, когда оно требуется, а также для исполнения обязанностей, установленных применимым законодательством.'],
      ['4. Передача третьим лицам', 'Данные могут передаваться службам доставки, платёжным организациям и техническим подрядчикам только в объёме, необходимом для соответствующей услуги. ChinaBuy не продаёт персональные данные пользователей.'],
      ['5. Хранение и защита', 'Мы применяем организационные и технические меры для защиты данных. Данные хранятся столько, сколько необходимо для целей обработки. Пароли не должны храниться в открытом виде.'],
      ['6. Права пользователя', 'Пользователь вправе запросить сведения об обработке своих данных, потребовать исправления неточных данных, отозвать согласие или обратиться с запросом об удалении данных.'],
      ['7. Файлы cookie и локальное хранилище', 'Сайт использует технические cookie и локальное хранилище браузера для поддержания сессии и сохранения содержимого корзины. Очистка данных браузера может удалить сохранённую корзину.'],
      ['8. Контакты', 'По вопросам конфиденциальности можно написать на hello@chinabuy.example.']],
    terms: ['Пользовательское соглашение', 'Настоящее соглашение регулирует использование сайта ChinaBuy. Продолжая пользоваться сайтом или оформляя заказ, пользователь подтверждает, что ознакомился с условиями документа.',
      ['1. Основные положения', 'ChinaBuy предоставляет пользователям возможность просматривать каталог товаров, добавлять товары в корзину, направлять заявки на заказ и получать информацию о статусе обработки заказа.'],
      ['2. Каталог и информация о товарах', 'Описание, фотографии, характеристики, наличие и цены публикуются для информирования покупателя. Итоговая стоимость заказа рассчитывается по актуальным ценам каталога на момент оформления.'],
      ['3. Оформление заказа', 'Для оформления заказа пользователь указывает контактные данные и адрес доставки, проверяет состав и количество товаров и выбирает способ оплаты. После отправки заявки заказ получает статус «Новый».'],
      ['4. Цена и оплата', 'Стоимость заказа определяется по ценам, действующим на момент подтверждения заказа. Фактическое проведение платежа возможно только при наличии подключённого и работающего платёжного сервиса.'],
      ['5. Доставка и связь', 'Сроки, стоимость и условия доставки согласовываются с покупателем. Пользователь обязуется указывать корректный телефон и полный адрес.'],
      ['6. Учётная запись и безопасность', 'Пользователь отвечает за сохранность данных доступа к своей учётной записи. Административные разделы предназначены только для уполномоченных сотрудников.'],
      ['7. Возврат и обращения', 'Вопросы о качестве, возврате, обмене и доставке пользователь может направить на hello@chinabuy.example.'],
      ['8. Ответственность и изменения', 'Пользователь обязуется не нарушать работу сайта и не размещать заведомо недостоверную информацию. Актуальная редакция соглашения публикуется на этой странице.'],
      ['9. Контакты', 'По вопросам работы сайта и заказов: hello@chinabuy.example.']]
  };
  function viewLegal(type) {
    var t = LEGAL[type];
    var body = t.slice(2).map(function (s) { return '<h2>' + escapeHtml(s[0]) + '</h2><p>' + escapeHtml(s[1]) + '</p>'; }).join("");
    return '<div class="section legal-page"><span class="eyebrow">CHINABUY / ДОКУМЕНТЫ</span><h1>' + escapeHtml(t[0]) + '</h1><p class="legal-updated">Последнее обновление: 9 декабря 2026 года</p><p>' + escapeHtml(t[1]) + '</p>' + body + '<a class="primary-btn legal-back" href="#/">Вернуться в магазин <span>↗</span></a></div>';
  }

  /* ---------- Роутер ---------- */
  function parseHash() {
    var h = location.hash.replace(/^#\/?/, "");
    var parts = h.split("?");
    var path = parts[0] || "index";
    var params = {};
    if (parts[1]) parts[1].split("&").forEach(function (kv) {
      var i = kv.indexOf("="); if (i < 0) return;
      params[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1));
    });
    return { seg: path.split("/").filter(Boolean), params: params };
  }
  function router() {
    var r = parseHash();
    var main = document.getElementById("app");
    if (!main) return;
    window.scrollTo(0, 0);
    var afterRender = null;
    document.querySelector(".main-nav") && document.querySelector(".main-nav").classList.remove("open");

    syncCartWithCatalog();
    var t = r.seg[0] || "index";
    if (t === "index" || r.seg.length === 0) { STATE.homeCategory = null; STATE.query = ""; main.innerHTML = viewIndex(); }
    else if (t === "help") { main.innerHTML = viewIndex(); afterRender = scrollToBenefits; }
    else if (t === "catalog") { STATE.query = r.params.q || ""; STATE.page = Number(r.params.page || 1); main.innerHTML = viewCatalog(); }
    else if (t === "product") main.innerHTML = viewProduct(r.seg[1]);
    else if (t === "cart") main.innerHTML = viewCart();
    else if (t === "delivery") main.innerHTML = viewDelivery();
    else if (t === "checkout") { if (!syncCartWithCatalog().length) { showToast("Сначала добавьте товары"); location.hash = "#/cart"; renderCartUI(); return; } main.innerHTML = viewCheckout(); }
    else if (t === "privacy") main.innerHTML = viewLegal("privacy");
    else if (t === "terms") main.innerHTML = viewLegal("terms");
    else if (t === "profile") main.innerHTML = viewProfile();
    else if (t === "staff-login") main.innerHTML = viewStaffLogin();
    else if (t === "admin" || t === "operator") main.innerHTML = viewDashboard();
    else main.innerHTML = messageView("Страница не найдена", "Похоже, такой страницы или товара не существует.");

    updateHeader();
    renderCartUI();
    bindPage();
    if (afterRender) afterRender();
  }

  function scrollToBenefits() {
    var el = document.querySelector(".benefits");
    if (el) {
      setTimeout(function () { el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 60);
    }
  }

  /* ---------- Привязка событий ---------- */
  function bindPage() {
    var qs = document.querySelectorAll("[data-add]");
    for (var i = 0; i < qs.length; i++) {
      (function (btn) {
        btn.addEventListener("click", function () {
          var p = productById(btn.getAttribute("data-add"));
          if (p) addToCart(p);
        });
      })(qs[i]);
    }

    var lm = document.getElementById("load-more-products");
    if (lm) lm.addEventListener("click", function () {
      STATE.page++; renderPagination();
    });

    var hlm = document.getElementById("home-load-more");
    if (hlm) hlm.addEventListener("click", function () {
      renderHomeMore(hlm);
    });

    var cats = document.querySelectorAll(".category-chip[data-cat]");
    for (var ci = 0; ci < cats.length; ci++) (function (chip) {
      chip.addEventListener("click", function () {
        filterHomeByCategory(chip);
      });
    })(cats[ci]);

    var co = document.getElementById("checkout-button");
    if (co) co.addEventListener("click", function () { if (!syncCartWithCatalog().length) { showToast("Сначала добавьте товары"); return; } location.hash = "#/checkout"; });

    var toggle = document.getElementById("menu-toggle");
    if (toggle) toggle.addEventListener("click", function () { var n = document.querySelector(".main-nav"); if (n) n.classList.toggle("open"); });

    var sf = document.getElementById("search-form");
    if (sf) sf.addEventListener("submit", function (e) {
      e.preventDefault();
      var input = sf.querySelector('[name="q"]');
      var q = input ? input.value.trim() : "";
      location.hash = "#/catalog" + (q ? "?q=" + encodeURIComponent(q) : "");
    });

    var slides = document.querySelectorAll("#hero .slide");
    if (slides.length) startHero(slides, document.querySelectorAll("#hero-dots button"));

    bindAuth();
    bindPhoneMasks();
    bindDelivery();
    bindCheckout();
    bindProfile();
    bindStaffLogin();
    bindDashboard();
  }

  function renderPagination() {
    var list = filteredProducts();
    var start = (STATE.page - 1) * PER_PAGE;
    var pageItems = list.slice(start, start + PER_PAGE);
    var grid = document.getElementById("product-grid");
    if (grid) { grid.innerHTML = pageItems.map(productCard).join(""); }
    var count = document.getElementById("product-count");
    if (count) count.textContent = list.length + " товаров";
    var lm = document.getElementById("load-more-products");
    if (start + PER_PAGE >= list.length && lm) lm.remove();
    var qs = document.querySelectorAll("[data-add]");
    for (var i = 0; i < qs.length; i++) (function (btn) {
      btn.addEventListener("click", function () {
        var p = productById(btn.getAttribute("data-add"));
        if (p) addToCart(p);
      });
    })(qs[i]);
    renderCartUI();
  }

  function renderHomeMore(btn) {
    var grid = document.getElementById("product-grid");
    if (!grid) return;
    var list = homeProducts();
    var loaded = Number(grid.getAttribute("data-loaded") || 0);
    if (loaded >= list.length) { if (btn) btn.remove(); return; }
    var more = list.slice(loaded, loaded + HOME_STEP);
    grid.insertAdjacentHTML("beforeend", more.map(productCard).join(""));
    grid.setAttribute("data-loaded", String(loaded + more.length));
    var cards = grid.querySelectorAll(".product-card");
    for (var i = loaded; i < cards.length; i++) (function (card) {
      var add = card.querySelector("[data-add]");
      if (add) add.addEventListener("click", function () {
        var p = productById(add.getAttribute("data-add"));
        if (p) addToCart(p);
      });
    })(cards[i]);
    if (loaded + more.length >= list.length && btn) btn.remove();
  }

  function homeProducts() {
    var list = activeProducts().slice().sort(productOrder);
    if (STATE.homeCategory) {
      list = list.filter(function (p) { return (categoryName(p.category_id) || "") === STATE.homeCategory; });
    }
    return list;
  }

  function filterHomeByCategory(chip) {
    var cat = chip ? chip.getAttribute("data-cat") : "";
    STATE.homeCategory = cat || null;
    var grid = document.getElementById("product-grid");
    var heading = document.querySelector("#products .section-heading h2");
    var count = document.getElementById("product-count");
    var list = homeProducts();
    if (heading) heading.textContent = cat ? cat : "Популярные товары";
    if (count) count.textContent = list.length + " товаров";
    if (grid) {
      grid.innerHTML = list.slice(0, HOME_STEP).map(productCard).join("");
      grid.setAttribute("data-loaded", String(Math.min(HOME_STEP, list.length)));
      var adds = grid.querySelectorAll("[data-add]");
      for (var i = 0; i < adds.length; i++) (function (btn) {
        btn.addEventListener("click", function () {
          var p = productById(btn.getAttribute("data-add"));
          if (p) addToCart(p);
        });
      })(adds[i]);
    }
    var existing = document.getElementById("home-load-more");
    if (list.length > HOME_STEP && !existing) {
      var wrap = document.querySelector("#products .load-more-wrap");
      if (wrap) {
        var b = document.createElement("button");
        b.className = "secondary-btn";
        b.id = "home-load-more";
        b.type = "button";
        b.textContent = "Смотреть ещё";
        b.addEventListener("click", function () { renderHomeMore(b); });
        wrap.appendChild(b);
      }
    } else if (existing && list.length <= HOME_STEP) {
      existing.remove();
    } else if (existing && list.length > HOME_STEP) {
      existing.style.display = "";
    }
    var allChips = document.querySelectorAll(".category-chip[data-cat]");
    for (var j = 0; j < allChips.length; j++) allChips[j].classList.toggle("cat-active", allChips[j].getAttribute("data-cat") === cat);
    var prods = document.getElementById("products");
    if (prods) prods.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderCartUI() {
    var el = document.getElementById("cart-items");
    var tot = document.getElementById("cart-total");
    var cart = syncCartWithCatalog();
    if (el) {
      if (!cart.length) {
        el.innerHTML = '<div class="empty-state">Корзина пока пуста. <a href="#/">Перейти в каталог</a></div>';
      } else {
        el.innerHTML = cart.map(function (item) {
          return '<article class="cart-row"><img src="' + escapeAttr(item.image_url || PLACEHOLDER) + '" alt="" width="800" height="800" decoding="async" loading="lazy" onerror="this.onerror=null;this.src=\'' + PLACEHOLDER + '\'"><div class="cart-row-info"><b>' + escapeHtml(item.title) + '</b><strong>' + money(item.price) + '</strong><button class="remove-link" type="button" data-remove="' + item.id + '">Удалить</button></div>'
            + '<div class="quantity"><button type="button" aria-label="Уменьшить" data-qty="' + item.id + ':-1">−</button><span>' + item.quantity + '</span><button type="button" aria-label="Увеличить" data-qty="' + item.id + ':1">+</button></div>'
            + '<strong class="line-total">' + money(item.price * item.quantity) + '</strong></article>';
        }).join("");
        el.querySelectorAll("[data-qty]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            var pr = btn.getAttribute("data-qty").split(":");
            changeQty(pr[0], Number(pr[1]));
          });
        });
        el.querySelectorAll("[data-remove]").forEach(function (btn) {
          btn.addEventListener("click", function () { removeItem(btn.getAttribute("data-remove")); });
        });
      }
    }
    if (tot) tot.textContent = money(cartSubtotal());
    updateCounter();
  }

  function bindAuth() {
    var modal = document.getElementById("auth-modal");
    document.querySelectorAll(".auth-open").forEach(function (b) {
      b.addEventListener("click", function () {
        if (modal) { modal.classList.add("visible"); modal.setAttribute("aria-hidden", "false"); }
      });
    });
    if (!modal) return;
    var close = modal.querySelector(".modal-close");
    if (close) close.addEventListener("click", closeAuth);
    modal.addEventListener("click", function (e) { if (e.target === modal) closeAuth(); });
    modal.querySelectorAll("[data-auth-tab]").forEach(function (tab) {
      tab.addEventListener("click", function () {
        modal.querySelectorAll("[data-auth-tab]").forEach(function (x) { x.classList.toggle("active", x === tab); });
        modal.querySelectorAll(".auth-form").forEach(function (x) { x.classList.toggle("active", x.id === tab.getAttribute("data-auth-tab") + "-form"); });
        var title = modal.querySelector("#auth-title");
        if (title) title.textContent = tab.getAttribute("data-auth-tab") === "login" ? "Вход в ChinaBuy" : "Создать аккаунт";
      });
    });
    var lf = document.getElementById("login-form");
    if (lf) lf.addEventListener("submit", function (e) {
      e.preventDefault();
      var em = lf.querySelector('[name="email"]').value.trim().toLowerCase();
      var pass = lf.querySelector('[name="password"]').value;
      var u = findUserByEmail(em);
      if (!u || u.password_hash !== hashDemo(pass)) { showToast("Неверный Email или пароль."); return; }
      login(u);
    });
    var rf = document.getElementById("register-form");
    if (rf) rf.addEventListener("submit", function (e) {
      e.preventDefault();
      var fn = rf.querySelector('[name="full_name"]').value.trim();
      var ph = rf.querySelector('[name="phone"]').value.trim();
      var em = rf.querySelector('[name="email"]').value.trim().toLowerCase();
      var pass = rf.querySelector('[name="password"]').value;
      var conf = rf.querySelector('[name="confirm_password"]').value;
      if (fn.length < 3) { showToast("Укажите ФИО (не менее 3 символов)."); return; }
      if (ph.replace(/\D/g, "").length < 10) { showToast("Проверьте номер телефона."); return; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { showToast("Укажите корректный Email."); return; }
      if (pass.length < 8) { showToast("Пароль должен содержать не менее 8 символов."); return; }
      if (pass !== conf) { showToast("Пароли не совпадают."); return; }
      if (findUserByEmail(em)) { showToast("Пользователь с таким Email уже зарегистрирован."); return; }
      var extra = readUsers();
      var id = nextId(extra, "id");
      var nu = { id: id, full_name: fn, phone: ph, email: em, role: "customer", password_hash: hashDemo(pass) };
      extra.push(nu);
      saveUsers(extra);
      login(nu);
    });
  }
  function closeAuth() {
    var modal = document.getElementById("auth-modal");
    if (modal) { modal.classList.remove("visible"); modal.setAttribute("aria-hidden", "true"); }
  }
  function login(u) {
    saveSession({ id: u.id, full_name: u.full_name, phone: u.phone || "", email: u.email, role: u.role || "customer" });
    closeAuth();
    showToast("Вы успешно вошли.");
    updateHeader();
  }
  function nextId(list, key) { var mx = 0; for (var i = 0; i < list.length; i++) if (Number(list[i][key]) > mx) mx = Number(list[i][key]); return mx + 1; }

  function bindPhoneMasks() {
    document.querySelectorAll("[data-phone]").forEach(function (input) {
      input.addEventListener("input", function () {
        var d = input.value.replace(/\D/g, "").slice(0, 15);
        if (d.length > 0 && d[0] === "8") d = "7" + d.slice(1);
        if (d.length > 0 && d[0] !== "7" && d.length <= 10) d = "7" + d;
        var out = d.length ? "+7" : "";
        var rest = d.startsWith("7") ? d.slice(1) : d;
        if (rest.length) out += " (" + rest.slice(0, 3);
        if (rest.length >= 3) out += ")";
        if (rest.length > 3) out += " " + rest.slice(3, 6);
        if (rest.length > 6) out += "-" + rest.slice(6, 8);
        if (rest.length > 8) out += "-" + rest.slice(8, 10);
        input.value = out;
      });
    });
    document.querySelectorAll(".auth-logout").forEach(function (lk) {
      lk.addEventListener("click", function () { saveSession(null); showToast("Вы вышли из аккаунта."); });
    });
  }

  function bindDelivery() {
    var dest = document.getElementById("delivery-destination");
    var sumP = document.getElementById("summary-products");
    var sumS = document.getElementById("summary-shipping");
    var sumT = document.getElementById("summary-total");
    var btn = document.getElementById("delivery-continue");
    var cart = syncCartWithCatalog();
    function update() {
      var sel = document.querySelector('input[name="shipping"]:checked');
      var m = sel ? sel.value : "standard";
      var rate = deliveryRate(m, cart);
      Object.keys(DELIVERY_RATES).forEach(function (k) {
        var node = document.getElementById("rate-" + k);
        if (node) node.textContent = money(DELIVERY_RATES[k].base + DELIVERY_RATES[k].perItem * cartCount());
      });
      if (sumS) sumS.textContent = money(rate.cost);
      if (sumT) sumT.textContent = money(cartSubtotal() + rate.cost);
    }
    document.querySelectorAll('input[name="shipping"]').forEach(function (r) { r.addEventListener("change", update); });
    update();
    if (btn) btn.addEventListener("click", function () {
      if (!cart.length) { showToast("Сначала выберите товары в корзине"); return; }
      var sel = document.querySelector('input[name="shipping"]:checked');
      var m = sel ? sel.value : "standard";
      var place = dest ? dest.value.trim() : "";
      if (place.length < 3) { showToast("Укажите страну и город доставки"); if (dest) dest.focus(); return; }
      store(DELIVERY_KEY, { method: m, destination: place });
      location.hash = "#/checkout";
    });
  }

  function bindCheckout() {
    var f = document.getElementById("checkout-form");
    if (!f) return;
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var cart = syncCartWithCatalog();
      if (!cart.length) { showToast("Корзина пуста"); return; }
      var name = (f.querySelector('[name="full_name"]').value || "").trim();
      var phone = (f.querySelector('[name="phone"]').value || "").trim();
      var address = (f.querySelector('[name="address"]').value || "").trim();
      var delivery = f.querySelector('[name="delivery_method"]').value || "standard";
      var payEl = f.querySelector('input[name="payment_method"]:checked');
      var payment = payEl ? payEl.value : "Не выбран";
      if (name.length < 3 || phone.replace(/\D/g, "").length < 10 || address.length < 8) { showToast("Проверьте ФИО, телефон и адрес доставки."); return; }
      var orderItems = [], subtotal = 0;
      for (var i = 0; i < cart.length; i++) {
        var product = productById(cart[i].id);
        if (!product || Number(product.is_active) === 0) { showToast("Один из товаров больше недоступен."); return; }
        var qty = Number(cart[i].quantity);
        if (qty < 1 || qty > 99) { showToast("Количество товара должно быть от 1 до 99."); return; }
        var line = Number(product.price) * qty;
        subtotal += line;
        orderItems.push({ id: Number(product.id), title: product.title, price: Number(product.price), quantity: qty, image_url: product.image_url, line_total: line });
      }
      var rate = deliveryRate(delivery, orderItems);
      var total = subtotal + rate.cost;
      var session = readSession();
      var orders = readOrders();
      var order = {
        id: nextId(orders, "id"), user_id: session ? session.id : null, product_list: orderItems, total: total,
        status: "Новый", customer_name: name, phone: phone, address: address, payment_method: payment,
        delivery_method: rate.label, delivery_cost: rate.cost, delivery_eta: rate.eta,
        created_at: new Date().toLocaleString("ru-RU")
      };
      orders.push(order);
      saveOrders(orders);
      localStorage.removeItem(CART_KEY);
      updateCounter();
      showSuccess(order);
    });
  }
  function showSuccess(order) {
    var main = document.getElementById("app");
    if (main) main.innerHTML = viewSuccess(order);
    renderCartUI();
    bindPage();
    window.scrollTo(0, 0);
  }

  function bindProfile() {
    var f = document.getElementById("profile-form");
    if (!f) return;
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var s = readSession();
      if (!s) return;
      var fn = (f.querySelector('[name="full_name"]').value || "").trim();
      var ph = (f.querySelector('[name="phone"]').value || "").trim();
      if (fn.length < 3 || ph.replace(/\D/g, "").length < 10) { showToast("Проверьте ФИО и номер телефона."); return; }
      s.full_name = fn; s.phone = ph;
      saveSession(s);
      showToast("Профиль обновлён.");
      location.hash = "#/profile";
    });
  }

  function bindStaffLogin() {
    var f = document.getElementById("staff-login-form");
    if (!f) return;
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var uname = f.querySelector('[name="username"]').value.trim().toLowerCase();
      var pass = f.querySelector('[name="password"]').value;
      var roleEl = f.querySelector('input[name="role"]:checked');
      var role = roleEl ? roleEl.value : "";
      var u = findUserByEmail(uname);
      if (!u || String(u.role || "") !== String(role) || u.password_hash !== hashDemo(pass)) {
        showToast("Не удалось войти: проверьте логин, пароль и выбранную роль."); return;
      }
      saveSession({ id: u.id, full_name: u.full_name, phone: u.phone || "", email: u.email, role: u.role });
      showToast("Вы вошли в панель.");
      location.hash = "#/" + (role === "admin" ? "admin" : "operator");
    });
  }

  function bindDashboard() {
    document.querySelectorAll("[data-status-save]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = Number(btn.getAttribute("data-status-save"));
        var sel = document.querySelector('[data-status="' + id + '"]');
        var status = sel ? sel.value : "Новый";
        var orders = readOrders();
        var o = orders.find(function (x) { return Number(x.id) === Number(id); });
        if (o) { o.status = status; saveOrders(orders); showToast("Статус заказа обновлён."); }
      });
    });
    document.querySelectorAll("[data-toggle]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var p = productById(btn.getAttribute("data-toggle"));
        if (p) {
          var copy = {};
          for (var k in p) if (Object.prototype.hasOwnProperty.call(p, k)) copy[k] = p[k];
          copy.is_active = Number(p.is_active) === 0 ? 1 : 0;
          upsertProductEdits(copy, false);
          syncCartWithCatalog();
          updateCounter();
          showToast("Видимость товара изменена.");
          router();
        }
      });
    });
    document.querySelectorAll("[data-delete]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var p = productById(btn.getAttribute("data-delete"));
        if (!p) return;
        if (p.id === 1) { showToast("Главный товар каталога нельзя удалить — его можно скрыть."); return; }
        var cart = readCart();
        var inCart = cart.some(function (x) { return Number(x.id) === Number(p.id); });
        var msg = "Удалить товар «" + p.title + "» из каталога?" + (inCart ? " Он также будет убран из корзины." : "");
        if (!window.confirm(msg)) return;
        var updated = removeProduct(p.id);
        if (updated) { showToast("Товар удалён из каталога."); router(); }
      });
    });
    bindProductForm();
  }

  function bindProductForm() {
    var form = document.getElementById("product-form");
    if (!form) return;
    var title = form.querySelector('[name="title"]');
    var price = form.querySelector('[name="price"]');
    var oldPrice = form.querySelector('[name="old_price"]');
    var cat = form.querySelector('[name="category_id"]');
    var rating = form.querySelector('[name="rating"]');
    var desc = form.querySelector('[name="description"]');
    var img = form.querySelector('[name="image_url"]');
    var active = form.querySelector('[name="is_active"]');
    var idInput = form.querySelector('[name="id"]');
    var submit = document.getElementById("product-form-submit");
    var cancel = document.getElementById("product-form-cancel");
    var heading = form.closest(".spec-card") ? form.closest(".spec-card").querySelector("h2") : null;

    function resetForm() {
      form.reset();
      idInput.value = "";
      rating.value = "4.5";
      active.checked = true;
      submit.textContent = "Добавить товар";
      cancel.hidden = true;
      if (heading) heading.textContent = "Добавить товар";
    }
    function fillForm(p) {
      idInput.value = String(p.id);
      title.value = p.title;
      price.value = p.price;
      oldPrice.value = p.old_price ? p.old_price : "";
      cat.value = String(p.category_id);
      rating.value = String(p.rating || 4.5);
      desc.value = p.description || "";
      img.value = p.image_url || "";
      active.checked = Number(p.is_active) !== 0;
      submit.textContent = "Сохранить изменения";
      cancel.hidden = false;
      if (heading) heading.textContent = "Редактировать товар";
      form.scrollIntoView({ behavior: "smooth", block: "start" });
      title.focus();
    }

    document.querySelectorAll("[data-edit]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var p = productById(btn.getAttribute("data-edit"));
        if (p) fillForm(p);
      });
    });
    if (cancel) cancel.addEventListener("click", function () { resetForm(); });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var t = (title.value || "").trim();
      var pr = Number(price.value);
      var op = oldPrice.value === "" ? null : Number(oldPrice.value);
      var descText = (desc.value || "").trim();
      if (t.length < 3) { showToast("Укажите название товара (не менее 3 символов)."); title.focus(); return; }
      if (!isFinite(pr) || pr <= 0) { showToast("Укажите цену больше нуля."); price.focus(); return; }
      if (op !== null && (!isFinite(op) || op <= 0)) { showToast("Старая цена должна быть больше нуля или пустой."); oldPrice.focus(); return; }
      var r = Number(rating.value === "" ? 4.5 : rating.value);
      if (isNaN(r) || r < 0 || r > 5) { showToast("Рейтинг должен быть от 0 до 5."); rating.focus(); return; }
      var categoryId = Number(cat.value || 1);
      var edits = readProductEdits();
      if (idInput.value) {
        var cur = productById(idInput.value);
        if (!cur) { showToast("Товар не найден."); resetForm(); return; }
        var upd = {
          id: cur.id, title: t, price: Math.round(pr), old_price: op, image_url: (img.value || "").trim() || cur.image_url,
          rating: Math.round(r * 10) / 10, category_id: categoryId, description: descText,
          characteristics: JSON.stringify({ "Категория": categoryName(categoryId), "Состояние": "Новый", "Коллекция": "ChinaBuy" }),
          is_active: active.checked ? 1 : 0, createdAt: cur.createdAt || 0
        };
        edits[cur.id] = upd;
        saveProductEdits(edits);
        syncCartWithCatalog();
        updateCounter();
        showToast("Товар обновлён.");
        router();
        return;
      }
      var maxId = 0;
      for (var i = 0; i < PRODUCTS.length; i++) if (Number(PRODUCTS[i].id) > maxId) maxId = Number(PRODUCTS[i].id);
      for (var k in edits) if (Number(k) > maxId) maxId = Number(k);
      var newId = maxId + 1;
      var imgUrl = (img.value || "").trim();
      if (!imgUrl) imgUrl = "assets/img/" + slugFromTitle(t) + "-" + newId + ".svg";
      var product = {
        id: newId, title: t, price: Math.round(pr), old_price: op, image_url: imgUrl, rating: Math.round(r * 10) / 10,
        category_id: categoryId, description: descText || (t + ". Практичный товар из каталога ChinaBuy для повседневного использования."),
        characteristics: JSON.stringify({ "Категория": categoryName(categoryId), "Состояние": "Новый", "Коллекция": "ChinaBuy" }),
        is_active: active.checked ? 1 : 0, createdAt: Date.now()
      };
      edits[newId] = product;
      saveProductEdits(edits);
      syncCartWithCatalog();
      updateCounter();
      showToast("Товар добавлен в каталог.");
      var activeFlag = active.checked;
      router();
      if (!activeFlag) showToast("Товар сохранён как скрытый — включите «Опубликовать», чтобы показать его на витрине.");
    });
  }

  /* ---------- Init ---------- */
  window.__chinaBuyApp = { resetDemo: function () { try { localStorage.clear(); } catch (e) {} mergeProducts(); router(); }, refresh: function () { mergeProducts(); syncCartWithCatalog(); updateCounter(); router(); } };
  function init() {
    var themeKey = "chinabuy_theme_v1";
    var savedTheme = null;
    try { savedTheme = localStorage.getItem(themeKey); } catch (e) {}
    var theme = savedTheme === "light" ? "light" : "dark";
    document.body.setAttribute("data-theme", theme);
    var tgl = document.getElementById("theme-toggle");
    if (tgl) {
      tgl.addEventListener("click", function () {
        var now = document.body.getAttribute("data-theme") === "light" ? "dark" : "light";
        document.body.setAttribute("data-theme", now);
        try { localStorage.setItem(themeKey, now); } catch (e) {}
      });
    }
    // Пересчёт при возврате на вкладку (если админ менял цену в другой вкладке)
    window.addEventListener("storage", function (e) {
      if (e.key === PRODUCTS_KEY || e.key === CART_KEY) {
        mergeProducts();
        syncCartWithCatalog();
        updateCounter();
        renderCartUI();
      }
    });
    syncCartWithCatalog();
    updateHeader();
    router();
    window.addEventListener("hashchange", router);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();