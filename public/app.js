'use strict';

/* ==========================================================================
   FABRINY BAKERY — expérience boutique
   Catalogue, panier, commande, fiche produit, animations au scroll.
   Deux modes : API (serveur local / Vercel) et statique (GitHub Pages),
   ce dernier envoyant la commande par WhatsApp.
   ========================================================================== */

const TZ = 'Africa/Lubumbashi';
const CART_KEY = 'fabriny.cart.v2';
const LAST_ORDER_KEY = 'fabriny.last-order.v2';

const RAIL_IDS = [
  'donut-chocolat',
  'donut-fraise',
  'box-donuts',
  'shawarma-poulet',
  'burger-fabriny',
  'shawarma-xxl'
];

const state = {
  shop: null,
  categories: [],
  products: [],
  cart: [],
  mode: 'retrait',
  filter: 'tout',
  query: '',
  backend: 'api',
  activeProduct: null,
  modalQty: 1,
  submitting: false
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* ------------------------------------------------------------------ utils */

const nf = new Intl.NumberFormat('fr-FR');

function money(amount) {
  const currency = (state.shop && state.shop.currency) || 'FC';
  return `${nf.format(Number(amount) || 0)} ${currency}`;
}

function digits(value) {
  return String(value || '').replace(/\D+/g, '');
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

function imageUrl(product, width = 800) {
  return `${product.image}-${width}.webp`;
}

function srcset(product) {
  return `${imageUrl(product, 800)} 800w, ${imageUrl(product, 1600)} 1600w`;
}

function loadStored(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* stockage indisponible */
  }
}

let toastTimer;
function toast(message) {
  const el = $('[data-toast]');
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('is-visible'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('is-visible');
    setTimeout(() => { el.hidden = true; }, 320);
  }, 2800);
}

const productById = (id) => state.products.find((p) => p.id === id);
const isPriced = (product) => product && product.price !== null && product.price !== undefined;

/* ------------------------------------------------------------ horaires */

const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function lubumbashiNow() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(now);
  const get = (type) => (parts.find((p) => p.type === type) || {}).value;
  return {
    day: WEEKDAY_INDEX[get('weekday')] ?? now.getDay(),
    minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute'))
  };
}

function toMinutes(hhmm) {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function hoursForToday(shop) {
  const hours = (shop && shop.hours) || [];
  const { day } = lubumbashiNow();
  return hours.find((h) => (h.days || []).includes(day)) || null;
}

const DAY_SHORT = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];

function humanSchedule(range) {
  const days = [...(range.days || [])].sort((a, b) => a - b);
  let label = 'Tous les jours';
  if (days.length === 1) label = DAY_SHORT[days[0]];
  else if (days.length > 1) label = `${DAY_SHORT[days[0]]} – ${DAY_SHORT[days[days.length - 1]]}`;
  return `${label} ${humanRange(range)}`;
}

function humanRange(range) {
  if (!range) return 'Fermé aujourd’hui';
  return `${range.open.replace(':', 'h')} – ${range.close.replace(':', 'h')}`;
}

function isOpenNow(shop) {
  const range = hoursForToday(shop);
  if (!range) return false;
  const { minutes } = lubumbashiNow();
  return minutes >= toMinutes(range.open) && minutes <= toMinutes(range.close);
}

/* --------------------------------------------------------- chargement */

async function loadCatalog() {
  try {
    const [configRes, productsRes] = await Promise.all([
      fetch('/api/config'),
      fetch('/api/products')
    ]);
    if (configRes.ok && productsRes.ok) {
      const config = await configRes.json();
      const catalog = await productsRes.json();
      return {
        backend: 'api',
        shop: config.shop || {},
        categories: config.categories || catalog.categories || [],
        products: (catalog.products || []).map(withImageBase)
      };
    }
  } catch {
    /* pas d'API : hébergement statique */
  }

  const response = await fetch(new URL('data/catalog.json', document.baseURI).href);
  if (!response.ok) throw new Error('catalogue indisponible');
  const catalog = await response.json();
  return {
    backend: 'static',
    shop: catalog.shop || {},
    categories: catalog.categories || [],
    products: (catalog.products || []).map(withImageBase)
  };
}

/** Normalise le chemin d'image : accepte assets/img/x ou assets/img/x.jpg. */
function withImageBase(product) {
  const raw = String(product.image || '').replace(/\.(jpe?g|png|webp)$/i, '');
  return { ...product, image: raw.replace(/^\/+/, '') };
}

/* ------------------------------------------------------------- rendu */

function renderShopFields() {
  const shop = state.shop || {};
  const address = shop.address || {};
  const addressLine = [address.line1, address.line2, address.city].filter(Boolean).join(' · ');
  const wa = digits(shop.whatsapp);

  $$('[data-shop-address]').forEach((el) => { el.textContent = addressLine || '—'; });
  const hoursLabel = (shop.hours || []).map(humanSchedule).join(' · ');
  $$('[data-shop-hours]').forEach((el) => { el.textContent = hoursLabel || '—'; });
  const todayEl = $('[data-shop-hours-today]');
  if (todayEl) todayEl.textContent = humanRange(hoursForToday(shop));
  const prepEl = $('[data-shop-prep]');
  if (prepEl) prepEl.textContent = `${shop.prepMinutes || 20} min`;
  const sinceEl = $('[data-shop-since]');
  if (sinceEl) sinceEl.textContent = shop.since || '2019';
  const tagline = $('[data-shop-tagline]');
  if (tagline) tagline.textContent = shop.tagline || '';

  const productsCount = $('[data-stat-products]');
  if (productsCount) productsCount.textContent = state.products.length;

  $$('[data-shop-tel]').forEach((el) => {
    el.href = `tel:${digits(shop.phone)}`;
    if (el.tagName === 'A' && ['', '—'].includes(el.textContent.trim())) {
      el.textContent = shop.phone || '—';
    }
  });
  $$('[data-shop-wa]').forEach((el) => {
    el.href = `https://wa.me/${wa}?text=${encodeURIComponent('Bonjour Fabriny Bakery ! Je souhaite passer une commande.')}`;
  });

  const year = $('[data-year]');
  if (year) year.textContent = new Date().getFullYear();

  renderOpeningState();
  setInterval(renderOpeningState, 60_000);
}

function renderOpeningState() {
  const open = isOpenNow(state.shop);
  const header = $('[data-header]');
  if (header) header.classList.toggle('is-closed', !open);
  $$('[data-open-label]').forEach((el) => {
    el.textContent = open ? 'Ouvert' : 'Fermé';
  });
  const badge = $('[data-open-badge]');
  if (badge) badge.title = open ? 'La boutique est ouverte' : 'La boutique est fermée';
}

function renderChapters() {
  $$('[data-chapter-list]').forEach((list) => {
    const family = list.getAttribute('data-chapter-list');
    const items = state.products.filter((p) => p.family === family);
    list.innerHTML = items.map((product) => {
      const price = isPriced(product)
        ? `<span class="cl-price">${money(product.price)}</span>`
        : '<span class="cl-price is-ask">sur demande</span>';
      return `<li>
        <button type="button" data-open-product="${escapeHtml(product.id)}">${escapeHtml(product.name)}</button>
        ${price}
      </li>`;
    }).join('');
  });
}

function railCard(product) {
  const price = isPriced(product)
    ? `<span class="rail-price">${money(product.price)}</span>
       <button type="button" class="rail-add" data-add="${escapeHtml(product.id)}">Ajouter</button>`
    : `<span class="rail-price is-ask">Sur demande</span>
       <button type="button" class="rail-add" data-open-product="${escapeHtml(product.id)}">Voir</button>`;
  return `<article class="rail-card">
    <div class="rail-media">
      <img src="${imageUrl(product, 800)}" srcset="${srcset(product)}" sizes="(max-width: 900px) 78vw, 22rem"
           width="800" height="600" alt="${escapeHtml(product.name)}" loading="lazy" decoding="async" />
      ${product.badge ? `<span class="rail-badge">${escapeHtml(product.badge)}</span>` : ''}
    </div>
    <div class="rail-body">
      <h3>${escapeHtml(product.name)}</h3>
      <p>${escapeHtml(product.description)}</p>
      <div class="rail-foot-row">
        ${price}
      </div>
    </div>
  </article>`;
}

function renderRail() {
  const rail = $('[data-rail]');
  if (!rail) return;
  const items = RAIL_IDS.map(productById).filter(Boolean);
  rail.innerHTML = items.map(railCard).join('');
}

function categoryLabel(id) {
  const cat = state.categories.find((c) => c.id === id);
  return cat ? cat.label : id;
}

function productCard(product) {
  const price = isPriced(product)
    ? `<span class="product-price">${money(product.price)}</span>
       <button type="button" class="product-cta" data-add="${escapeHtml(product.id)}">Ajouter</button>`
    : `<span class="product-price is-ask">Sur demande</span>
       <button type="button" class="product-cta" data-open-product="${escapeHtml(product.id)}">Demander</button>`;
  return `<article class="product-card" data-card>
    <button type="button" class="product-media" data-open-product="${escapeHtml(product.id)}" aria-label="Voir ${escapeHtml(product.name)}">
      <img src="${imageUrl(product, 800)}" srcset="${srcset(product)}" sizes="(max-width: 700px) 92vw, 22rem"
           width="800" height="600" alt="${escapeHtml(product.name)}" loading="lazy" decoding="async" />
      ${product.badge ? `<span class="product-badge">${escapeHtml(product.badge)}</span>` : ''}
    </button>
    <div class="product-body">
      <span class="product-cat">${escapeHtml(categoryLabel(product.category))}</span>
      <h3>${escapeHtml(product.name)}</h3>
      <p class="product-desc">${escapeHtml(product.description)}</p>
      <div class="product-foot">${price}</div>
    </div>
  </article>`;
}

function renderFilters() {
  const wrap = $('[data-filters]');
  if (!wrap) return;
  const entries = [{ id: 'tout', label: 'Tout' }, ...state.categories];
  wrap.innerHTML = entries.map((cat) => `
    <button type="button" data-filter="${escapeHtml(cat.id)}"
      aria-pressed="${state.filter === cat.id ? 'true' : 'false'}">${escapeHtml(cat.label)}</button>
  `).join('');
}

function visibleProducts() {
  const q = state.query.trim().toLowerCase();
  return state.products.filter((product) => {
    const matchCat = state.filter === 'tout' || product.category === state.filter;
    const matchQuery = !q
      || product.name.toLowerCase().includes(q)
      || product.description.toLowerCase().includes(q)
      || categoryLabel(product.category).toLowerCase().includes(q);
    return matchCat && matchQuery;
  });
}

function renderGrid() {
  const grid = $('[data-grid]');
  if (!grid) return;
  const items = visibleProducts();
  grid.innerHTML = items.map(productCard).join('');
  const empty = $('[data-empty]');
  if (empty) empty.hidden = items.length > 0;
}

/* ------------------------------------------------------------ panier */

function cartLines() {
  return state.cart
    .map((line) => {
      const product = productById(line.id);
      if (!product) return null;
      return { ...line, product, lineTotal: (Number(product.price) || 0) * line.qty };
    })
    .filter(Boolean);
}

function totals() {
  const lines = cartLines();
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  const shop = state.shop || {};
  const freeFrom = Number(shop.freeDeliveryFrom) || 0;
  const deliveryFee = state.mode === 'livraison' && subtotal > 0 && subtotal < freeFrom
    ? Number(shop.deliveryFee) || 0
    : 0;
  return { lines, subtotal, deliveryFee, total: subtotal + deliveryFee };
}

function cartCount() {
  return state.cart.reduce((sum, line) => sum + line.qty, 0);
}

function persistCart() {
  store(CART_KEY, state.cart);
}

function addToCart(id, qty = 1) {
  const product = productById(id);
  if (!product) return;
  if (!isPriced(product)) {
    openProduct(id);
    return;
  }
  const existing = state.cart.find((line) => line.id === id);
  if (existing) existing.qty = Math.min(20, existing.qty + qty);
  else state.cart.push({ id, qty: Math.min(20, qty) });
  persistCart();
  renderCart();
  toast(`${product.name} ajouté au panier`);
}

function setQty(id, qty) {
  const line = state.cart.find((l) => l.id === id);
  if (!line) return;
  line.qty = Math.max(0, Math.min(20, qty));
  if (line.qty === 0) state.cart = state.cart.filter((l) => l.id !== id);
  persistCart();
  renderCart();
}

function removeLine(id) {
  state.cart = state.cart.filter((l) => l.id !== id);
  persistCart();
  renderCart();
}

function renderCart() {
  const count = cartCount();
  $$('[data-cart-count]').forEach((el) => {
    el.textContent = count;
    el.hidden = count === 0;
  });

  const list = $('[data-cart-lines]');
  const empty = $('[data-cart-empty]');
  const foot = $('[data-cart-foot]');
  const { lines, subtotal, deliveryFee, total } = totals();

  if (list) {
    list.innerHTML = lines.map((line) => `
      <li class="cart-line">
        <img src="${imageUrl(line.product, 800)}" alt="" width="68" height="68" loading="lazy" />
        <div>
          <h4>${escapeHtml(line.product.name)}</h4>
          <p class="cl-meta">${money(line.product.price)} l’unité</p>
          <div class="cart-qty">
            <button type="button" data-qty="${escapeHtml(line.id)}" data-delta="-1" aria-label="Diminuer ${escapeHtml(line.product.name)}">−</button>
            <span>${line.qty}</span>
            <button type="button" data-qty="${escapeHtml(line.id)}" data-delta="1" aria-label="Augmenter ${escapeHtml(line.product.name)}">+</button>
          </div>
          <button type="button" class="cart-remove" data-remove="${escapeHtml(line.id)}">Retirer</button>
        </div>
        <span class="cl-total">${money(line.lineTotal)}</span>
      </li>
    `).join('');
  }

  if (empty) empty.hidden = lines.length > 0;
  if (list) list.hidden = lines.length === 0;
  const cartView = $('[data-cart-view]');
  const inCartView = !cartView || !cartView.hidden;
  if (foot) foot.hidden = !inCartView || lines.length === 0;

  const setText = (sel, value) => { const el = $(sel); if (el) el.textContent = value; };
  setText('[data-total-subtotal]', money(subtotal));
  setText('[data-total-grand]', money(total));

  const deliveryLine = $('[data-delivery-line]');
  if (deliveryLine) {
    if (state.mode === 'livraison') {
      deliveryLine.hidden = false;
      setText('[data-total-delivery]', deliveryFee === 0 && subtotal > 0 ? 'Offerte' : money(deliveryFee));
    } else {
      deliveryLine.hidden = true;
    }
  }
}

/* --------------------------------------------------------- fiche produit */

function openProduct(id) {
  const product = productById(id);
  if (!product) return;
  state.activeProduct = product;
  state.modalQty = 1;

  const modal = $('[data-product-modal]');
  const img = $('[data-pm-img]');
  if (!modal || !img) return;

  img.src = imageUrl(product, 800);
  img.srcset = srcset(product);
  img.sizes = '(max-width: 900px) 92vw, 30rem';
  img.alt = product.name;

  $('[data-pm-cat]').textContent = categoryLabel(product.category);
  $('[data-pm-name]').textContent = product.name;
  $('[data-pm-desc]').textContent = product.description;

  const priceEl = $('[data-pm-price]');
  const availEl = $('[data-pm-avail]');
  const addBtn = $('[data-pm-add]');
  const stepper = $('[data-pm-qty-stepper]');
  const waBtn = $('[data-pm-wa]');

  if (isPriced(product)) {
    priceEl.textContent = money(product.price);
    priceEl.classList.remove('is-ask');
    availEl.textContent = 'Disponible aujourd’hui';
    if (addBtn) addBtn.hidden = false;
    if (stepper) stepper.hidden = false;
    if (waBtn) waBtn.hidden = true;
  } else {
    priceEl.textContent = 'Prix sur demande';
    priceEl.classList.add('is-ask');
    availEl.textContent = 'Fabriqué sur commande';
    if (addBtn) addBtn.hidden = true;
    if (stepper) stepper.hidden = true;
    if (waBtn) {
      waBtn.hidden = false;
      const text = `Bonjour Fabriny Bakery ! Je souhaite commander : ${product.name}. Quel est le prix et le délai ?`;
      waBtn.href = `https://wa.me/${digits((state.shop && state.shop.whatsapp) || '')}?text=${encodeURIComponent(text)}`;
    }
  }

  $('[data-pm-qty]').textContent = '1';
  modal.hidden = false;
  document.body.classList.add('is-locked');
  const close = $('.pm-close');
  if (close) close.focus({ preventScroll: true });
}

function closeModal() {
  const modal = $('[data-product-modal]');
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  state.activeProduct = null;
  if (!isDrawerOpen()) document.body.classList.remove('is-locked');
}

/* -------------------------------------------------------------- tiroir */

function isDrawerOpen() {
  const drawer = $('[data-cart-drawer]');
  return !!drawer && drawer.classList.contains('is-open');
}

function openCart() {
  const drawer = $('[data-cart-drawer]');
  const scrim = $('[data-scrim]');
  if (!drawer) return;
  drawer.classList.add('is-open');
  drawer.inert = false;
  if (scrim) scrim.hidden = false;
  document.body.classList.add('is-locked');
  closeMobileMenu();
}

function closeCart() {
  const drawer = $('[data-cart-drawer]');
  const scrim = $('[data-scrim]');
  if (!drawer) return;
  drawer.classList.remove('is-open');
  drawer.inert = true;
  if (scrim) scrim.hidden = true;
  document.body.classList.remove('is-locked');
}

/** Bascule entre les trois vues du tiroir : panier, formulaire, confirmation. */
function setDrawerView(view) {
  const cartView = $('[data-cart-view]');
  const form = $('[data-checkout]');
  const success = $('[data-success]');
  const foot = $('[data-cart-foot]');
  const title = $('[data-drawer-title]');

  if (cartView) cartView.hidden = view !== 'cart';
  if (form) form.hidden = view !== 'checkout';
  if (success) success.hidden = view !== 'success';
  if (foot) foot.hidden = view !== 'cart' || cartCount() === 0;
  if (title) {
    title.textContent = view === 'cart' ? 'Votre panier' : view === 'checkout' ? 'Votre commande' : 'Commande envoyée';
  }

  const drawer = $('[data-cart-drawer]');
  if (drawer) drawer.scrollTop = 0;
}

function showCheckout() {
  const { lines } = totals();
  if (!lines.length) {
    toast('Votre panier est vide.');
    return;
  }
  setDrawerView('checkout');
  const nameInput = $('#order-name');
  if (nameInput) nameInput.focus({ preventScroll: true });
}

function backToCart() {
  setDrawerView('cart');
}

/* ------------------------------------------------------------ commande */

function setFieldError(input, message) {
  const wrapper = input ? input.closest('.field') : null;
  if (!wrapper) return;
  wrapper.classList.toggle('has-error', Boolean(message));
  let error = wrapper.querySelector('.field-error');
  if (!message) {
    if (error) error.remove();
    return;
  }
  if (!error) {
    error = document.createElement('p');
    error.className = 'field-error';
    wrapper.appendChild(error);
  }
  error.textContent = message;
}

function showFormError(message) {
  const el = $('[data-form-error]');
  if (!el) return;
  el.textContent = message || '';
  el.hidden = !message;
}

function clearFormErrors() {
  $$('.field.has-error').forEach((el) => el.classList.remove('has-error'));
  $$('.field-error').forEach((el) => el.remove());
  showFormError('');
}

function whatsappOrderUrl(order) {
  const lines = order.items.map((item) => `• ${item.qty} × ${item.name} — ${money(item.price * item.qty)}`);
  const text = [
    'Bonjour Fabriny Bakery ! Je souhaite commander :',
    '',
    ...lines,
    '',
    `Total : ${money(order.total)}`,
    `Mode : ${order.mode === 'livraison' ? 'livraison dans le quartier' : 'retrait au comptoir'}`,
    order.address ? `Adresse : ${order.address}` : '',
    `Nom : ${order.customer.name}`,
    `Téléphone : ${order.customer.phone}`,
    order.note ? `Note : ${order.note}` : ''
  ].filter((line) => line !== '').join('\n');
  return `https://wa.me/${digits((state.shop && state.shop.whatsapp) || '')}?text=${encodeURIComponent(text)}`;
}

async function submitOrder(event) {
  if (event) event.preventDefault();
  if (state.submitting) return;

  const nameInput = $('#order-name');
  const phoneInput = $('#order-phone');
  const addressInput = $('#order-address');
  const noteInput = $('#order-note');
  const name = (nameInput?.value || '').trim();
  const phone = (phoneInput?.value || '').trim();
  const address = (addressInput?.value || '').trim();
  const note = (noteInput?.value || '').trim();

  clearFormErrors();
  let invalid = false;
  if (name.length < 2) { setFieldError(nameInput, 'Indiquez votre nom.'); invalid = true; }
  if (digits(phone).length < 8) { setFieldError(phoneInput, 'Numéro incomplet.'); invalid = true; }
  if (state.mode === 'livraison' && address.length < 5) {
    setFieldError(addressInput, 'Précisez l’adresse de livraison.');
    invalid = true;
  }
  if (invalid) return;

  const button = $('[data-submit-order]');
  const original = button ? button.innerHTML : '';
  state.submitting = true;
  if (button) { button.disabled = true; button.textContent = 'Envoi…'; }

  const { lines, total } = totals();
  const items = lines.map((line) => ({ id: line.id, qty: line.qty }));

  try {
    if (state.backend === 'static') {
      const order = {
        code: null,
        mode: state.mode,
        customer: { name, phone },
        address,
        note,
        total,
        items: lines.map((line) => ({
          name: line.product.name,
          qty: line.qty,
          price: line.product.price
        }))
      };
      const url = whatsappOrderUrl(order);
      window.open(url, '_blank', 'noopener');
      finishOrder(order, url, 'static');
      return;
    }

    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: state.mode, customer: { name, phone }, address, note, items })
    });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
      if (payload.fields) {
        const form = $('[data-checkout]');
        Object.entries(payload.fields).forEach(([field, message]) => {
          setFieldError(form ? form.querySelector(`[name="${field}"]`) : null, message);
        });
      }
      showFormError(payload.error || 'La commande n’a pas pu être envoyée. Réessayez.');
      return;
    }

    finishOrder(payload.order, null, 'api');
  } catch {
    showFormError('Connexion impossible. Vérifiez votre réseau puis réessayez.');
  } finally {
    state.submitting = false;
    if (button) { button.disabled = false; button.innerHTML = original; }
  }
}

function finishOrder(order, whatsappUrl, mode) {
  state.cart = [];
  persistCart();
  renderCart();

  setDrawerView('success');
  const success = $('[data-success]');
  const heading = success?.querySelector('h3');
  const lead = $('[data-success-lead]');
  const codeBox = $('[data-success-code-box]');
  const meta = $('[data-success-meta]');
  const waBtn = $('[data-success-wa]');

  if (mode === 'static') {
    if (heading) heading.textContent = 'Dernière étape : WhatsApp';
    if (lead) lead.textContent = 'Votre commande est prête. Envoyez le message WhatsApp qui vient de s’ouvrir : nous confirmons la préparation dans les minutes qui suivent.';
    if (codeBox) codeBox.hidden = true;
    if (meta) {
      meta.textContent = `${order.mode === 'livraison' ? 'Livraison dans le quartier' : 'Retrait au comptoir'} · Total ${money(order.total)} — paiement à la récupération.`;
    }
    if (waBtn) { waBtn.textContent = 'Rouvrir WhatsApp'; if (whatsappUrl) waBtn.href = whatsappUrl; }
    toast('Commande rédigée : envoyez le message WhatsApp.');
  } else {
    if (heading) heading.textContent = 'Commande envoyée';
    if (lead) lead.textContent = 'Gardez ce code, il permet de suivre la préparation.';
    if (codeBox) codeBox.hidden = false;
    const codeEl = $('[data-success-code]');
    if (codeEl) codeEl.textContent = order.code;
    if (meta) {
      meta.textContent = `${order.mode === 'livraison' ? `Livraison prévue dans 30 à 45 min` : `Retrait au comptoir dans ~${order.eta || 20} min`} · ${money(order.total)} — paiement à la récupération.`;
    }
    if (waBtn) {
      waBtn.textContent = 'Envoyer sur WhatsApp';
      waBtn.href = whatsappOrderUrl({
        mode: order.mode,
        items: order.items.map((item) => ({ ...item, price: item.price ?? 0 })),
        total: order.total,
        customer: order.customer,
        address: order.address,
        note: order.note,
        code: order.code
      });
    }
    state.lastOrder = order;
    store(LAST_ORDER_KEY, order);
  }

  const drawer = $('[data-cart-drawer]');
  if (drawer) drawer.scrollTop = 0;
}

async function trackOrder(event) {
  event.preventDefault();
  const form = $('[data-track-form]');
  const errorEl = $('[data-track-error]');
  const resultEl = $('[data-track-result]');
  if (!form) return;

  if (state.backend === 'static') {
    if (errorEl) {
      errorEl.textContent = 'Le suivi en ligne est disponible sur la version connectée. Écrivez-nous sur WhatsApp : nous vous répondons avec l’avancement.';
      errorEl.hidden = false;
    }
    if (resultEl) resultEl.hidden = true;
    return;
  }

  const code = (form.querySelector('[name="code"]')?.value || '').trim().toUpperCase();
  const phone = (form.querySelector('[name="phone"]')?.value || '').trim();
  if (errorEl) errorEl.hidden = true;

  if (code.length < 4 || digits(phone).length < 8) {
    if (errorEl) {
      errorEl.textContent = 'Renseignez le code de commande et le téléphone utilisé.';
      errorEl.hidden = false;
    }
    return;
  }

  try {
    const response = await fetch(`/api/orders?code=${encodeURIComponent(code)}&phone=${encodeURIComponent(phone)}`);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (errorEl) {
        errorEl.textContent = payload.error || 'Commande introuvable.';
        errorEl.hidden = false;
      }
      if (resultEl) resultEl.hidden = true;
      return;
    }
    const order = payload.order;
    const codeEl = $('[data-track-code]');
    const statusEl = $('[data-track-status]');
    const timeline = $('[data-timeline]');
    if (codeEl) codeEl.textContent = order.code;
    if (statusEl) statusEl.textContent = String(order.status || '').replace(/^./, (c) => c.toUpperCase());
    if (timeline) {
      const steps = ['recue', 'preparation', 'prete', 'retiree'];
      const flow = order.status === 'annulee' ? ['recue', 'annulee'] : steps;
      const current = flow.indexOf(order.status);
      const labels = { recue: 'Reçue', preparation: 'En préparation', prete: 'Prête', retiree: 'Récupérée', annulee: 'Annulée' };
      timeline.innerHTML = flow.map((step, index) => {
        const at = (order.history || []).filter((h) => h.status === step).pop();
        return `<li class="${index <= current ? 'done' : ''}"><span>${labels[step]}</span><em>${at ? new Date(at.at).toLocaleTimeString('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : '—'}</em></li>`;
      }).join('');
    }
    if (resultEl) resultEl.hidden = false;
  } catch {
    if (errorEl) {
      errorEl.textContent = 'Connexion impossible. Réessayez dans un instant.';
      errorEl.hidden = false;
    }
  }
}

/* ------------------------------------------------------------ menu mobile */

function closeMobileMenu() {
  const menu = $('[data-mobile-menu]');
  const burger = $('[data-burger]');
  const header = $('[data-header]');
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  if (burger) burger.setAttribute('aria-expanded', 'false');
  if (header) header.classList.remove('menu-open');
  document.body.classList.remove('is-locked');
  window.dispatchEvent(new Event('scroll'));
}

function toggleMobileMenu() {
  const menu = $('[data-mobile-menu]');
  const burger = $('[data-burger]');
  if (!menu) return;
  const open = menu.hidden;
  menu.hidden = !open;
  if (burger) burger.setAttribute('aria-expanded', String(open));
  const header = $('[data-header]');
  if (header) header.classList.toggle('menu-open', open);
  document.body.classList.toggle('is-locked', open);
}

/* ----------------------------------------------------------- événements */

function bindEvents() {
  document.addEventListener('click', (event) => {
    const target = event.target;

    const addBtn = target.closest('[data-add]');
    if (addBtn) { event.preventDefault(); addToCart(addBtn.getAttribute('data-add')); return; }

    const openBtn = target.closest('[data-open-product]');
    if (openBtn) { event.preventDefault(); openProduct(openBtn.getAttribute('data-open-product')); return; }

    const qtyBtn = target.closest('[data-qty]');
    if (qtyBtn) {
      const id = qtyBtn.getAttribute('data-qty');
      const delta = Number(qtyBtn.getAttribute('data-delta'));
      const line = state.cart.find((l) => l.id === id);
      if (line) setQty(id, line.qty + delta);
      return;
    }

    const removeBtn = target.closest('[data-remove]');
    if (removeBtn) { removeLine(removeBtn.getAttribute('data-remove')); return; }

    const filterBtn = target.closest('[data-filter]');
    if (filterBtn) {
      state.filter = filterBtn.getAttribute('data-filter');
      $$('[data-filter]').forEach((el) => el.setAttribute('aria-pressed', String(el === filterBtn)));
      renderGrid();
      if (window.ScrollTrigger) window.ScrollTrigger.refresh();
      return;
    }

    if (target.closest('[data-open-cart]')) { event.preventDefault(); openCart(); return; }
    if (target.closest('[data-close-cart]')) { event.preventDefault(); closeCart(); return; }
    if (target.closest('[data-close-modal]')) { event.preventDefault(); closeModal(); return; }
    if (target.closest('[data-checkout-start]')) { event.preventDefault(); showCheckout(); return; }
    if (target.closest('[data-new-order]')) {
      event.preventDefault();
      backToCart();
      closeCart();
      return;
    }

    const pmPlus = target.closest('[data-pm-plus]');
    if (pmPlus) {
      state.modalQty = Math.min(20, state.modalQty + 1);
      $('[data-pm-qty]').textContent = state.modalQty;
      return;
    }
    const pmMinus = target.closest('[data-pm-minus]');
    if (pmMinus) {
      state.modalQty = Math.max(1, state.modalQty - 1);
      $('[data-pm-qty]').textContent = state.modalQty;
      return;
    }
    if (target.closest('[data-pm-add]')) {
      if (state.activeProduct) {
        const { id } = state.activeProduct;
        closeModal();
        addToCart(id, state.modalQty);
      }
      return;
    }

    if (target.closest('[data-burger]')) { toggleMobileMenu(); return; }
    if (target.closest('[data-mobile-menu] a')) { closeMobileMenu(); return; }

    const copyBtn = target.closest('[data-copy-code]');
    if (copyBtn) {
      const code = $('[data-success-code]')?.textContent || '';
      if (navigator.clipboard) navigator.clipboard.writeText(code).then(() => toast('Code copié')).catch(() => {});
      return;
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeModal();
      closeCart();
      closeMobileMenu();
    }
  });

  const checkoutForm = $('[data-checkout]');
  if (checkoutForm) {
    checkoutForm.addEventListener('submit', submitOrder);
    checkoutForm.addEventListener('change', (event) => {
      if (event.target.name === 'mode') {
        state.mode = event.target.value;
        const addressField = $('[data-address-field]');
        if (addressField) addressField.hidden = state.mode !== 'livraison';
        renderCart();
      }
    });
  }

  const trackForm = $('[data-track-form]');
  if (trackForm) trackForm.addEventListener('submit', trackOrder);

  const search = $('[data-search]');
  if (search) {
    let timer;
    search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        state.query = search.value;
        renderGrid();
        if (window.ScrollTrigger) window.ScrollTrigger.refresh();
      }, 140);
    });
  }

  const scrim = $('[data-scrim]');
  if (scrim) scrim.addEventListener('click', closeCart);
}

/* --------------------------------------------------- état du header */

const LIGHT_SECTIONS = ['.cakes', '.story', '.catalog'];

function initHeaderState() {
  const header = $('[data-header]');
  if (!header) return;
  let queued = false;

  const update = () => {
    queued = false;
    const line = 70;
    const onLight = LIGHT_SECTIONS.some((sel) => {
      const section = $(sel);
      if (!section) return false;
      const rect = section.getBoundingClientRect();
      return rect.top <= line && rect.bottom >= line;
    });
    const menuOpen = header.classList.contains('menu-open');
    header.classList.toggle('is-light', onLight && !menuOpen);
    header.classList.toggle('is-solid', !onLight && !menuOpen && window.scrollY > 40);
  };

  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  };

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  update();
}

/* ---------------------------------------------------------- animations */

function initAnimations() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const gsap = window.gsap;
  const ScrollTrigger = window.ScrollTrigger;

  if (reduced || !gsap || !ScrollTrigger) {
    document.documentElement.classList.add('no-motion');
    $$('[data-hero-el]').forEach((el) => { el.style.opacity = '1'; });
    return;
  }

  gsap.registerPlugin(ScrollTrigger);

  // — entrée du hero
  gsap.from('[data-hero-el]', {
    y: 28,
    opacity: 0,
    duration: 1.1,
    ease: 'power3.out',
    stagger: 0.09,
    delay: 0.15
  });
  const heroImg = $('[data-hero-img]');
  if (heroImg) {
    gsap.to(heroImg, {
      scale: 1,
      duration: 2.4,
      ease: 'power2.out',
      delay: 0.1
    });
  }

  // — parallax hero
  gsap.to('.hero-media', {
    yPercent: 12,
    ease: 'none',
    scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true }
  });

  // — scène pains : défilement horizontal piloté par le scroll
  const hscroll = $('[data-hscroll]');
  const track = $('[data-track]');
  const progress = $('[data-progress]');
  if (hscroll && track && window.matchMedia('(min-width: 901px)').matches) {
    const distance = () => Math.max(0, track.scrollWidth - window.innerWidth + 24);
    gsap.to(track, {
      x: () => -distance(),
      ease: 'none',
      scrollTrigger: {
        trigger: hscroll,
        start: 'top top',
        end: () => `+=${distance() * 1.15}`,
        pin: true,
        scrub: 0.6,
        anticipatePin: 1,
        invalidateOnRefresh: true,
        onUpdate: (self) => {
          if (progress) progress.style.width = `${Math.round(self.progress * 100)}%`;
        }
      }
    });
  }

  // — scène cakes : l'image collante suit le texte
  const blocks = $$('[data-cake-block]');
  const shots = $$('.cake-shot');
  const indexEl = $('[data-cake-index]');
  blocks.forEach((block, index) => {
    ScrollTrigger.create({
      trigger: block,
      start: 'top 62%',
      end: 'bottom 38%',
      onEnter: () => setCakeShot(index),
      onEnterBack: () => setCakeShot(index)
    });
  });
  function setCakeShot(index) {
    blocks.forEach((b, i) => b.classList.toggle('is-active', i === index));
    shots.forEach((s, i) => s.classList.toggle('is-active', i === index));
    if (indexEl) indexEl.textContent = `${String(index + 1).padStart(2, '0')} / ${String(shots.length).padStart(2, '0')}`;
  }

  // — histoire : léger glissement de la photo
  const storyImg = $('[data-story-img]');
  if (storyImg) {
    gsap.fromTo(storyImg, { yPercent: -5, scale: 1.12 }, {
      yPercent: 5,
      scale: 1.12,
      ease: 'none',
      scrollTrigger: { trigger: '.story', start: 'top bottom', end: 'bottom top', scrub: true }
    });
  }

  // — gaufres : zoom arrière au scroll
  const waffleImg = $('[data-waffle-img]');
  if (waffleImg) {
    gsap.to(waffleImg, {
      scale: 1,
      ease: 'none',
      scrollTrigger: { trigger: '.waffles', start: 'top bottom', end: 'bottom top', scrub: true }
    });
  }

  // — fiche produit / cartes : apparition douce
  ScrollTrigger.batch('[data-card]', {
    start: 'top 88%',
    onEnter: (batch) => gsap.from(batch, {
      y: 26, opacity: 0, duration: 0.7, ease: 'power2.out', stagger: 0.06, overwrite: true
    })
  });

  ScrollTrigger.refresh();
}

/* ---------------------------------------------------------------- init */

async function init() {
  state.cart = loadStored(CART_KEY, []).filter(
    (line) => line && typeof line.id === 'string' && Number.isInteger(line.qty) && line.qty > 0
  );

  bindEvents();
  initHeaderState();

  try {
    const data = await loadCatalog();
    state.backend = data.backend;
    state.shop = data.shop;
    state.categories = data.categories;
    state.products = data.products;

    state.cart = state.cart.filter((line) => {
      const product = productById(line.id);
      return product && isPriced(product);
    });

    renderShopFields();
    renderChapters();
    renderRail();
    renderFilters();
    renderGrid();
    renderCart();

    if (state.backend === 'static') {
      const trackForm = $('[data-track-form]');
      const hint = trackForm?.parentElement;
      if (trackForm) trackForm.hidden = true;
      if (hint) {
        const note = document.createElement('p');
        note.className = 'footer-note';
        note.textContent = 'Suivi en ligne indisponible sur cet hébergement : écrivez-nous sur WhatsApp.';
        hint.appendChild(note);
      }
      const adminLink = document.querySelector('a[href$="admin.html"]');
      if (adminLink) adminLink.hidden = true;
    }

    initAnimations();
  } catch {
    toast('Impossible de charger la carte. Rechargez la page.');
    document.documentElement.classList.add('no-motion');
  }
}

document.addEventListener('DOMContentLoaded', init);
