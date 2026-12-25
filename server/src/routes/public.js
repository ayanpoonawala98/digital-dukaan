import { catalogCursor, afterCatalogCursor, catalogResult } from '../features/catalog/catalog-page.js';
import { populatedCategories } from '../features/catalog/storefront-categories.js';
import {shopCardPdf} from '../features/stores/shop-card-pdf.js';
import {campaignPublicRoutes} from '../features/notifications/campaigns.js';
import { publicBusiness, effectiveOpen, blocksOrders } from '../features/stores/hours.js';
import { gateReservedTable } from '../features/restaurant/table-reserve-gate.js';
import { recordNetworkSignal } from '../features/orders/network-flags.js';
import { Router } from 'express';
import { couponPreviewLimits, verifyLimit, verifyPollLimit, orderLimits, tableRequestLimits, shopRequestLimit, isAllowedPushEndpoint } from '../shared/abuse-limits.js';
import { haversineKm } from '../shared/utils/geo.js';
import jwt from 'jsonwebtoken';
import { orderPhone } from '../features/crm/customer-pure.js';
import { Op, fn, col, where as sqlWhere } from 'sequelize';
import { storeUrl } from '../shared/utils/store-domain.js';
import { signKey, verifyTrackingToken } from '../shared/tracking-secret.js';
import {shopQrSvg, tableQrSvg} from '../features/stores/shop-qr.js';
import { recordCustomerOrder, attachCustomerDevice, removeCustomerDevice } from '../features/crm/customer-sync.js';
import { Business, Category, Product, Lead, PushSubscription, ShopRequest, RestaurantOrder, OrderPushSubscription, Coupon, TableRequest } from '../models/index.js';
import { reviewPublicRoutes } from '../features/reviews/reviews.js';
import { buildLine, cleanNote } from '../features/restaurant/menu-options.js';
import { isLocked } from '../features/platform/feature-locks.js';
import { notifyNewOrder } from '../features/notifications/notify.js';
import { notifyOwnerDevices } from '../features/orders/order-push-wired.js';
import { validateAnswers } from '../features/catalog/custom-fields.js';
import { invoiceSigValid, streamBill } from '../features/billing/invoice.js';
import { bad, validEmail, wrap, publicImageUrl, whatsappUrl, whatsappCartUrl, escapeLike, clientBase } from '../shared/utils/core.js';
import { couponDiscount } from '../features/coupons/coupon-rules.js';
import { orderBotEnabledFor, withOrderRef, newClaimCode } from '../features/whatsapp/whatsapp-orders.js';
import { notifyNewOrder as notifyNewOrderWhatsApp } from '../features/whatsapp/whatsapp-byo.js';
import { notifyShopRequest } from '../features/platform/platform-alerts.js';
import { publicDomainRoutes } from '../features/domains/domain-public.js';
import { installVerifyRoutes, requireVerifiedPhone, enabledForSlug, platformSession } from '../features/whatsapp/storefront-verify.js';
const r = Router();
r.use(publicDomainRoutes);
r.post('/stores/:slug/restaurant-orders', ...orderLimits);
r.post('/stores/:slug/products/:id/enquire', ...orderLimits);
r.post('/stores/:slug/enquire-cart', ...orderLimits);
r.post('/stores/:slug/coupon-preview', ...couponPreviewLimits);
r.post('/stores/:slug/table-requests', ...tableRequestLimits);
r.post('/shop-requests', shopRequestLimit);
r.use(campaignPublicRoutes);
r.use(reviewPublicRoutes);
// The storefront is edited by its owner. Keep this short so pauses and stock changes propagate quickly.
const storefrontCache = (req, res, next) => { res.set('Cache-Control', 'public, s-maxage=20, stale-while-revalidate=10'); next(); };
const shop = async slug => { const b = await Business.findOne({ where: { slug, active: true, deletedAt: null } }); if (!b) throw bad(404, 'Shop not found'); return b; };
const numId = value => { const n = Number(value); return Number.isInteger(n) && n > 0 ? n : null; };
const shopUrl = slug => process.env.STORE_SUBDOMAINS_READY === 'true' ? storeUrl(slug) : `${clientBase()}/store/${slug}`;
const categoryInclude = { model: Category, as: 'category', attributes: ['name', 'slug'] };
const applyCoupon = async (business, subtotal, code) => {
  if (!code) return { discount: 0, code: null };
  if (isLocked(business, 'coupons')) throw bad(400, 'Coupons are currently unavailable for this store');
  if (typeof code !== 'string' || !/^[A-Z0-9-]{3,24}$/.test(code.trim().toUpperCase())) throw bad(400, 'Invalid coupon code');
  const coupon = await Coupon.findOne({ where: { businessId: business.id, code: code.trim().toUpperCase(), active: true } });
  if (!coupon) throw bad(400, 'Coupon not found or no longer active');
  const used = coupon.usageLimit ? await Lead.count({ where: { businessId: business.id, couponCode: coupon.code, status: { [Op.ne]: 'cancelled' } } }) + await RestaurantOrder.count({ where: { businessId: business.id, couponCode: coupon.code, status: { [Op.ne]: 'cancelled' } } }) : 0;
  const result = couponDiscount(coupon, subtotal, new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10), used);
  if (result.error) throw bad(400, result.error);
  return { discount: result.discount, code: coupon.code };
};


// Creates only an enquiry. It never creates a login or a store.
r.post('/shop-requests', wrap(async (req, res) => {
  const { name, email, phone, shopName, message = '' } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100 || !validEmail(email) ||
      typeof phone !== 'string' || !/^[+\d()\s-]{8,25}$/.test(phone.trim()) ||
      typeof shopName !== 'string' || !shopName.trim() || shopName.trim().length > 100 ||
      typeof message !== 'string' || message.length > 1000) throw bad(400, 'Name, email, phone and shop name are required');
  await ShopRequest.sync(); // Targeted first-deploy table creation, never alter existing tables.
  const created = await ShopRequest.create({ name: name.trim(), email: email.toLowerCase().trim(), phone: phone.trim(), shopName: shopName.trim(), message: message.trim() });
  void notifyShopRequest(created);
  res.status(201).json({ ok: true });
}));


// Only online, non-deleted shops belong in search discovery.
// Nearby shops directory. POST so the visitor's coordinates never appear in a URL or access log, and they are never stored.
r.post('/nearby', wrap(async (req, res) => {
  const lat = Number(req.body?.lat), lng = Number(req.body?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180 || req.body?.lat === '' || req.body?.lng === '') throw bad(400, 'Location is not valid');
  const radius = Math.min(100, Math.max(1, Number(req.body?.radiusKm) || 25));
  const type = ['retail', 'restaurant', 'services'].includes(req.body?.type) ? req.body.type : null;
  const rows = await Business.findAll({ where: { active: true, deletedAt: null, listInDirectory: true, latitude: { [Op.ne]: null }, longitude: { [Op.ne]: null }, ...(type ? { storeType: type } : {}) }, attributes: ['name', 'slug', 'description', 'logoUrl', 'coverUrl', 'storeType', 'area', 'pincode', 'isOpen', 'autoHours', 'openTime', 'closeTime', 'latitude', 'longitude', 'serviceRadiusKm', 'createdAt'] });
  const now = Date.now();
  let shops = rows.map(b => { const d = haversineKm(lat, lng, b.latitude, b.longitude); return { name: b.name, slug: b.slug, description: (b.description || '').slice(0, 120), logoUrl: b.logoUrl || '', coverUrl: b.coverUrl || '', storeType: b.storeType, area: b.area || '', pincode: b.pincode || '', isOpen: effectiveOpen(b), latitude: b.latitude, longitude: b.longitude, distanceKm: Number(d.toFixed(1)), deliversToYou: b.serviceRadiusKm ? d <= b.serviceRadiusKm : null, serviceRadiusKm: b.serviceRadiusKm, isNew: now - new Date(b.createdAt).getTime() < 14 * 86400000, _d: d }; }).filter(s => s._d <= radius);
  if (req.body?.openNow === true) shops = shops.filter(s => s.isOpen);
  shops.sort((a, b) => a._d - b._d); res.set('Cache-Control', 'no-store');
  res.json({ shops: shops.slice(0, 60).map(({ _d, ...s }) => s), radiusKm: radius });
}));
r.get('/sitemap-stores', wrap(async (req, res) => {
  const stores = await Business.findAll({ where: { active: true, deletedAt: null }, attributes: ['slug'], order: [['slug', 'ASC']], limit: 5000 });
  res.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=300');
  res.json({ slugs: stores.map(store => store.slug) });
}));

r.get('/sitemap-products', wrap(async (req, res) => {
  const rows = await Product.findAll({ where: { active: true }, attributes: ['id'], include: [{ model: Business, attributes: ['slug'], where: { active: true, deletedAt: null }, required: true }], order: [['id', 'ASC']], limit: 20000 });
  res.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=300');
  res.json({ products: rows.map(p => ({ id: p.id, slug: p.Business.slug })) });
}));
r.get('/stores/:slug', storefrontCache, wrap(async (req, res) => {
  const business = await Business.findOne({ where: { slug: req.params.slug } });
  if (!business || business.deletedAt) throw bad(404, 'Shop not found');
  // Only the storefront metadata endpoint reveals a paused shop. All catalog, QR,
  // subscription and enquiry endpoints continue to reject it through shop().
  if (!business.active) return res.json({ paused: true, business: { name: business.name, slug: business.slug }, categories: [] });
  const categories = await Category.findAll({ where: { businessId: business.id }, order: [['name', 'ASC']] });
  const visibleProducts = await Product.findAll({ where: { businessId: business.id, active: true }, attributes: ['categoryId'], group: ['categoryId'] });
  res.json({ business: publicBusiness(business), categories: populatedCategories(categories, visibleProducts) });
}));

r.post('/stores/:slug/table-requests', wrap(async (req, res) => {
  const business = await shop(req.params.slug);
  if (business.storeType !== 'restaurant') throw bad(404, 'Table requests unavailable');
  if (blocksOrders(business)) throw bad(409, 'The restaurant is closed right now.');
  const table = Number(req.body?.tableNumber), kind = req.body?.kind;
  if (!['waiter', 'bill'].includes(kind)) throw bad(400, 'Choose call waiter or ask for bill');
  if (!Number.isInteger(table) || table < 1 || table > business.tableCount) throw bad(400, 'Select a valid table number');
  const open = await TableRequest.findOne({ where: { businessId: business.id, tableNumber: table, kind, status: 'open' } });
  const request = open || await TableRequest.create({ businessId: business.id, tableNumber: table, kind });
  res.set('Cache-Control', 'no-store');
  res.status(201).json({ ok: true, alreadyAsked: Boolean(open) });
}));

r.post('/stores/:slug/restaurant-orders', wrap(async (req, res) => {
  const business = await shop(req.params.slug);
  if (blocksOrders(business)) throw bad(409, 'The shop is closed right now and is not taking orders. Please try again when it opens.');
  if (business.storeType !== 'restaurant') throw bad(404, 'Restaurant orders unavailable');
  const { orderType, tableNumber, customerName, customerPhone, deliveryAddress } = req.body || {};
  const verifyOn = enabledForSlug(business.slug); // when on, every order type (dine-in included) needs a verified phone
  if (verifyOn || orderType !== 'dine-in') await requireVerifiedPhone(req, business, customerPhone);
  if (!['dine-in', 'takeaway', 'delivery'].includes(orderType)) throw bad(400, 'Select order type');
  const table = Number(tableNumber);
  if (orderType === 'dine-in' && (!Number.isInteger(table) || table < 1 || table > business.tableCount)) throw bad(400, 'Select a valid table number');
  if (orderType !== 'dine-in' && (typeof customerName !== 'string' || !customerName.trim() || customerName.trim().length > 100)) throw bad(400, 'Please enter your name');
  if ((verifyOn || orderType !== 'dine-in') && (typeof customerPhone !== 'string' || !customerPhone.trim())) throw bad(400, 'Please enter your phone number');
  if ((verifyOn || orderType !== 'dine-in') && !/^[+\d()\s-]{8,25}$/.test(customerPhone.trim())) throw bad(400, 'Phone number looks wrong. Use digits only, 8 to 15 digits, with country code');
  if (orderType === 'delivery' && (typeof deliveryAddress !== 'string' || !deliveryAddress.trim() || deliveryAddress.trim().length > 500)) throw bad(400, 'Delivery address required');
  const raw = req.body?.items;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 50) throw bad(400, 'Select items');
  const ids = [...new Set(raw.map(e => Number(e?.id)))];
  if (raw.some(e => !Number.isInteger(Number(e?.id)) || Number(e.id) < 1)) throw bad(400, 'Invalid items');
  const products = await Product.findAll({ where: { id: { [Op.in]: ids }, businessId: business.id, active: true } });
  if (products.length !== ids.length) throw bad(400, 'An item is no longer available');
  const byId = new Map(products.map(p => [p.id, p]));
  const perProduct = new Map();
  const items = raw.map(entry => {
    const product = byId.get(Number(entry.id)), qty = Number(entry.qty);
    if (product.soldOutToday) throw bad(400, `${product.name} is sold out for today`);
    perProduct.set(product.id, (perProduct.get(product.id) || 0) + (Number.isInteger(qty) ? qty : 0));
    if (!Number.isInteger(qty) || qty < 1 || qty > 99 || product.stock === 0 || (product.stock !== null && perProduct.get(product.id) > product.stock)) throw bad(400, 'Invalid quantity or insufficient stock');
    const answers = validateAnswers(product.customFields, entry.answers, product.name);
    const line = buildLine(product, entry, qty);
    return { ...line, ...(answers.length ? { answers } : {}) };
  });
  const lineKeys = items.map(i => JSON.stringify([i.productId, i.variant || '', (i.addons || []).map(a => a.group + a.name).sort(), i.note || '', i.answers || null]));
  if (new Set(lineKeys).size !== lineKeys.length) throw bad(400, 'Invalid items');
  const subtotal = Number(items.reduce((sum, item) => sum + Number(item.price) * item.qty, 0).toFixed(2));
  if (business.minOrder > 0 && subtotal < business.minOrder) throw bad(400, `Minimum order is Rs.${business.minOrder.toFixed(0)}`);
  const { discount, code } = await applyCoupon(business, subtotal, req.body?.couponCode);
  const freeAbove = business.freeDeliveryAbove;
  const deliveryFee = orderType === 'delivery' && !(freeAbove !== null && freeAbove !== undefined && subtotal >= freeAbove) ? Number(business.deliveryCharge || 0) : 0;
  const total = Number((subtotal - discount + deliveryFee).toFixed(2));
  const orderNote = cleanNote(req.body?.note, 200);
  const estimateMinutes = orderType === 'takeaway' && business.prepMinutes ? business.prepMinutes : null;
  if (orderType === 'dine-in') await gateReservedTable(req, business, table, customerPhone);
  const pendingApproval = business.orderApproval === true;
  const order = await RestaurantOrder.create({ deliveryFee, note: orderNote, estimateMinutes, businessId: business.id, orderType, tableNumber: orderType === 'dine-in' ? table : null, deliveryAddress: orderType === 'delivery' ? deliveryAddress.trim() : null, ...optionalContact(req.body), customerName:orderType==='dine-in'?null:customerName.trim(), customerPhone:orderType==='dine-in'&&!verifyOn?null:customerPhone.trim(), items, subtotal, discount, couponCode: code, total, status: 'new', ...(pendingApproval ? { approvalStatus: 'pending' } : {}) });
  void notifyNewOrder(business, 'restaurant', order);
  void recordCustomerOrder(business.id, order);
  void notifyOwnerDevices(business, 'restaurant', order);
  if (orderType !== 'dine-in' && (await recordNetworkSignal(req, business, 'restaurant', order.id, customerPhone)).networkFlag) await RestaurantOrder.update({ networkFlag: true }, { where: { id: order.id } });
  const trackingToken = signTracking('restaurant', order.id, business.id);
  res.set('Cache-Control', 'no-store');
  res.status(201).json({ orderId: order.id, orderNumber: order.orderNumber, status: order.status, subtotal, discount, deliveryFee, estimateMinutes: pendingApproval ? null : estimateMinutes, total, trackingToken, ...(pendingApproval ? { pendingApproval: true } : {}) });
}));

const TRACKING_KINDS = { 'restaurant-orders': { kind: 'restaurant', model: () => RestaurantOrder, allowed: b => b.storeType === 'restaurant' }, 'lead-orders': { kind: 'lead', model: () => Lead, allowed: b => b.storeType !== 'restaurant' } };
const kindModel = kind => (kind === 'restaurant' ? RestaurantOrder : Lead);
function signTracking(kind, orderId, businessId, scope) { return jwt.sign({ orderId, businessId, kind, ...(scope ? { scope } : {}) }, signKey(), { audience: 'restaurant-tracking', issuer: 'digital-dukaan', expiresIn: '30d' }); }
const verifyTracking = (token, id, kind) => {
  let access;
  try { access = verifyTrackingToken(token, { audience: 'restaurant-tracking', issuer: 'digital-dukaan', algorithms: ['HS256'] }); } catch { throw bad(404, 'Order tracking link is invalid or expired'); }
  if (!id || access.orderId !== id || (access.kind || 'restaurant') !== kind) throw bad(404, 'Order tracking link is invalid or expired');
  return access;
};
const bearer = req => req.header('authorization')?.match(/^Bearer (.+)$/)?.[1];
const trackingPath = (slug, kind, id, token) => `/store/${slug}/order/${kind === 'lead' ? 'lead/' : ''}${id}#token=${token}`;
// Order-time tracking links return the full item lines the customer placed. History-scoped links (phone history) return a whitelisted view only.
// Phone-history reads (verified session, any device) never include customer-written text: per-item notes and answers can hold names, phones or addresses.
const safeItem = i => ({ name: i?.name, qty: i?.qty, price: i?.price, ...(i?.variant ? { variant: i.variant } : {}), ...(Array.isArray(i?.addons) && i.addons.length ? { addons: i.addons.map(a => ({ group: a?.group, name: a?.name, price: a?.price })) } : {}) });
const serializePhoneHistory = (kind, o) => { const full = serializeOrder(kind, o); return { ...full, items: (Array.isArray(full.items) ? full.items : []).map(safeItem) }; };
const serializeOrder = (kind, o) => kind === 'restaurant'
  ? { id: o.id, orderNumber: o.orderNumber, kind, status: o.status, orderType: o.orderType, tableNumber: o.tableNumber, approvalStatus: o.approvalStatus || '', items: o.items, subtotal: o.subtotal, discount: o.discount, deliveryFee: o.deliveryFee, estimateMinutes: o.approvalStatus === 'pending' ? null : o.estimateMinutes, total: o.total, createdAt: o.createdAt, updatedAt: o.updatedAt }
  : { id: o.id, orderNumber: o.orderNumber, kind, status: o.status, items: Array.isArray(o.items) && o.items.length ? o.items.map(i => ({ name: i.name, qty: i.qty, price: i.price })) : [{ name: o.productName, qty: 1, price: o.price }], discount: o.discount, total: o.price, createdAt: o.createdAt };
const trackedBusiness = async (slug, cfg, access) => {
  // A paused store may still have outstanding orders; deleted stores remain private.
  const business = await Business.findOne({ where: { slug, deletedAt: null } });
  if (!business || !cfg.allowed(business) || access.businessId !== business.id) throw bad(404, 'Order not found');
  return business;
};
const validPushBody = body => {
  const endpoint = typeof body?.endpoint === 'string' ? body.endpoint : '';
  let url;
  try { url = new URL(endpoint); } catch { return null; }
  const keys = body?.keys;
  if (url.protocol !== 'https:' || !isAllowedPushEndpoint(endpoint) || endpoint.length > 1000 || !keys || typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string' || !keys.p256dh || !keys.auth || keys.p256dh.length > 300 || keys.auth.length > 300) return null;
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
};
const savePushSubscription = async (business, kind, orderId, token, push, order, userAgent) => {
  const returnPath = trackingPath(business.slug, kind, orderId, token).slice(0, 600);
  const [row, created] = await OrderPushSubscription.findOrCreate({ where: { orderType: kind, orderId, endpoint: push.endpoint }, defaults: { businessId: business.id, keys: push.keys, returnPath } });
  if (!created) await row.update({ keys: push.keys, returnPath });
  if (order) await attachCustomerDevice(business.id, order, push, userAgent);
};
for (const [segment, cfg] of Object.entries(TRACKING_KINDS)) {
  const { kind } = cfg;
  // A scoped capability, never a guessable order-ID lookup.
  r.get(`/stores/:slug/${segment}/:id`, wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const id = numId(req.params.id), access = verifyTracking(bearer(req), id, kind);
    const business = await trackedBusiness(req.params.slug, cfg, access);
    const order = await cfg.model().findOne({ where: { id, businessId: business.id } });
    if (!order) throw bad(404, 'Order not found');
    res.json({ scope: access.scope || null, order: (access.scope === 'history' ? serializePhoneHistory : serializeOrder)(kind, order), restaurant: { name: business.name, slug: business.slug }, store: { name: business.name, slug: business.slug, storeType: business.storeType, logoUrl: business.logoUrl } });
  }));
  r.get(`/stores/:slug/${segment}/:id/push-subscription`, wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const id = numId(req.params.id), access = verifyTracking(bearer(req), id, kind);
    const business = await trackedBusiness(req.params.slug, cfg, access);
    if (!(await cfg.model().findOne({ where: { id, businessId: business.id } }))) throw bad(404, 'Order not found');
    const endpoint = typeof req.query.endpoint === 'string' ? req.query.endpoint : '';
    const row = endpoint && await OrderPushSubscription.findOne({ where: { businessId: business.id, orderType: kind, orderId: id, endpoint } });
    res.json({ enrolled: Boolean(row) });
  }));
  // Same tracking capability as the status read: only the holder of the private link can register or remove.
  r.post(`/stores/:slug/${segment}/:id/push-subscription`, wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const id = numId(req.params.id), token = bearer(req), access = verifyTracking(token, id, kind);
    const business = await trackedBusiness(req.params.slug, cfg, access);
    const order = await cfg.model().findOne({ where: { id, businessId: business.id } });
    if (!order) throw bad(404, 'Order not found');
    const push = validPushBody(req.body);
    if (!push) throw bad(400, 'Invalid push subscription');
    await savePushSubscription(business, kind, id, token, push, order, req.get('user-agent'));
    res.status(201).json({ ok: true });
  }));
  r.delete(`/stores/:slug/${segment}/:id/push-subscription`, wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const id = numId(req.params.id), access = verifyTracking(bearer(req), id, kind);
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
    await OrderPushSubscription.destroy({ where: { businessId: access.businessId, orderType: kind, orderId: id, endpoint } });
    await removeCustomerDevice(access.businessId, endpoint);
    res.status(204).end();
  }));
}

// "My Orders": the customer's browser identifies itself by its push endpoint (an unguessable capability
// URL only this browser holds) plus any private tracking tokens saved on the device. No login, no PII.
const myOrderRefs = (body, businessId) => {
  const refs = new Map();
  for (const item of (Array.isArray(body?.orders) ? body.orders.slice(0, 50) : [])) {
    const kind = item?.kind === 'lead' ? 'lead' : 'restaurant', id = Number(item?.id);
    try { verifyTracking(item?.token, id, kind); } catch { continue; }
    const access = jwt.decode(item.token);
    if (access.businessId !== businessId) continue;
    refs.set(`${kind}:${id}`, { kind, id, token: item.token, phoneOnly: access.scope === 'history' });
  }
  return refs;
};
r.post('/stores/:slug/my-orders', wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const business = await Business.findOne({ where: { slug: req.params.slug, deletedAt: null } });
  if (!business) throw bad(404, 'Store not found');
  const refs = myOrderRefs(req.body, business.id);
  const endpoint = typeof req.body?.endpoint === 'string' && req.body.endpoint.length <= 1000 ? req.body.endpoint : '';
  const paths = new Map();
  if (endpoint) {
    const subs = await OrderPushSubscription.findAll({ where: { businessId: business.id, endpoint }, order: [['createdAt', 'DESC']], limit: 50 });
    for (const sub of subs) {
      const key = `${sub.orderType}:${sub.orderId}`;
      if (!refs.has(key)) {
        // The saved return link carries the signed access the subscription was made with. Only a verified, bound, ordinary order-time
        // link keeps the full view. A history-scoped link (even expired), or anything unknown, unverifiable or mismatched, stays restricted:
        // age or a bad link must never loosen the view. Nothing is renewed here; fresh access needs a valid verified session.
        let phoneOnly = true;
        try {
          const t = decodeURIComponent(String(sub.returnPath || '').split('#token=')[1] || '');
          const acc = verifyTrackingToken(t, { audience: 'restaurant-tracking', issuer: 'digital-dukaan', algorithms: ['HS256'], ignoreExpiration: true });
          if (acc.orderId === sub.orderId && (acc.kind || 'restaurant') === sub.orderType && acc.businessId === business.id && !acc.scope) phoneOnly = false;
        } catch { /* unverifiable: stays restricted */ }
        refs.set(key, { kind: sub.orderType, id: sub.orderId, phoneOnly });
      }
      paths.set(key, sub.returnPath);
    }
  }
  // A verified session (WhatsApp, ds_id cookie) also lists the latest 50 orders at THIS store placed with that verified phone, on any browser.
  // Their tracking links carry a "history" scope: status and menu items only, never customer-written notes/answers, address or phone.
  let verifiedPhone = '';
  if (enabledForSlug(business.slug)) {
    const a = await platformSession(req).catch(() => null);
    const phone = a && String(a.identity.phone).replace(/\D/g, '');
    if (phone && /^[1-9]\d{7,14}$/.test(phone)) {
      verifiedPhone = phone;
      // Every stored spelling that normalizes to this number, matched in SQL BEFORE the limit so look-alikes can never crowd the real shopper out.
      const spellings = [phone]; if (/^91[6-9]\d{9}$/.test(phone)) spellings.push(phone.slice(2), `0${phone.slice(2)}`);
      for (const kind of ['restaurant', 'lead']) {
        const rows = await kindModel(kind).findAll({ where: { businessId: business.id, [Op.and]: [sqlWhere(fn('regexp_replace', col('customerPhone'), '\\D', '', 'g'), { [Op.in]: spellings })] }, order: [['createdAt', 'DESC']], limit: 50 });
        for (const row of rows) {
          if (orderPhone(row.customerPhone) !== phone) continue; // exact normalized number as a final guard
          // Always a fresh, history-scoped access: it replaces any stale browser/push capability for the same order.
          refs.set(`${kind}:${row.id}`, { kind, id: row.id, token: signTracking(kind, row.id, business.id, 'history'), phoneOnly: true });
        }
      }
    }
  }
  const out = [];
  for (const kind of ['restaurant', 'lead']) {
    const ids = [...refs.values()].filter(x => x.kind === kind).map(x => x.id);
    if (!ids.length) continue;
    const rows = await kindModel(kind).findAll({ where: { businessId: business.id, id: { [Op.in]: ids } } });
    for (const row of rows) {
      const key = `${kind}:${row.id}`, ref = refs.get(key);
      out.push({ ...(ref?.phoneOnly ? serializePhoneHistory : serializeOrder)(kind, row), path: ref?.token ? trackingPath(business.slug, kind, row.id, ref.token) : paths.get(key) || null });
    }
  }
  out.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  res.json({ orders: out.slice(0, 50), verified: verifiedPhone ? { phoneEnding: verifiedPhone.slice(-4) } : null, store: { name: business.name, slug: business.slug, storeType: business.storeType, logoUrl: business.logoUrl } });
}));
r.post('/stores/:slug/my-orders/push-subscription', wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const business = await Business.findOne({ where: { slug: req.params.slug, deletedAt: null } });
  if (!business) throw bad(404, 'Store not found');
  const push = validPushBody(req.body);
  if (!push) throw bad(400, 'Invalid push subscription');
  const refs = [...myOrderRefs(req.body, business.id).values()];
  for (const ref of refs) {
    const order = await kindModel(ref.kind).findOne({ where: { id: ref.id, businessId: business.id } });
    if (order) await savePushSubscription(business, ref.kind, ref.id, ref.token, push, order, req.get('user-agent'));
  }
  res.status(201).json({ ok: true, registered: refs.length });
}));
r.delete('/stores/:slug/my-orders/push-subscription', wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const business = await Business.findOne({ where: { slug: req.params.slug, deletedAt: null } });
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
  if (business && endpoint) { await OrderPushSubscription.destroy({ where: { businessId: business.id, endpoint } }); await removeCustomerDevice(business.id, endpoint); }
  res.status(204).end();
}));

r.get('/stores/:slug/products', storefrontCache, wrap(async (req, res) => {
  const business = await shop(req.params.slug);
  const where = { businessId: business.id, active: true };
  if (req.query.category) {
    const category = await Category.findOne({ where: { businessId: business.id, slug: String(req.query.category) } });
    if (!category) return res.json({ products: [],total:0,hasMore:false,nextCursor:null });
    where.categoryId = category.id;
  }
  if (req.query.search) where.name = { [Op.iLike]: `%${escapeLike(String(req.query.search).slice(0, 80))}%` };
  const page = catalogCursor(req.query);
  if (!page) {
    const products = await Product.findAll({ where, include: [categoryInclude], order: [['featured','DESC'],['createdAt','DESC'],['id','DESC']], limit:100 });
    return res.json({products});
  }
  const [rows,total] = await Promise.all([
    Product.findAll({where:{...where,...afterCatalogCursor(page.cursor)},include:[categoryInclude],order:[['featured','DESC'],['createdAt','DESC'],['id','DESC']],limit:page.limit+1}),
    Product.count({where})
  ]);
  res.json(catalogResult(rows,total,page.limit));
}));

r.get('/stores/:slug/products/:id', wrap(async (req, res) => {
  const business = await shop(req.params.slug);
  const id = numId(req.params.id);
  const product = id && await Product.findOne({ where: { id, businessId: business.id, active: true }, include: [categoryInclude] });
  if (!product) throw bad(404, 'Product not found');
  res.json({ business: publicBusiness(business), product });
}));

const optionalContact = body => {
  const name = typeof body?.customerName === 'string' ? body.customerName.trim().slice(0, 100) : '';
  const phone = typeof body?.customerPhone === 'string' ? body.customerPhone.trim() : '';
  if (phone && !/^[+\d()\s-]{8,25}$/.test(phone)) throw bad(400, 'Enter a valid phone number or leave it blank');
  const email=typeof body?.customerEmail==='string'?body.customerEmail.trim().toLowerCase():'';
  if(email&&(email.length>160||!validEmail(email)))throw bad(400,'Enter a valid email or leave it blank');
  if(body?.customerEmailConsent===true&&!email)throw bad(400,'Add an email for order updates');
  return { customerName: name, customerPhone: phone, customerEmail:email, customerEmailConsent:body?.customerEmailConsent===true };
};
r.post('/stores/:slug/products/:id/enquire', wrap(async (req, res) => {
  const business = await shop(req.params.slug);
  if (blocksOrders(business)) throw bad(409, 'The shop is closed right now and is not taking orders. Please try again when it opens.');
  if (business.storeType === 'restaurant') throw bad(400, 'Order from the menu instead');
  const id = numId(req.params.id);
  const product = id && await Product.findOne({ where: { id, businessId: business.id, active: true } });
  if (!product) throw bad(404, 'Product not found');
  const qty=Number(req.body?.qty??1);
  if(!Number.isInteger(qty)||qty<1||qty>99)throw bad(400,'Invalid quantity');
  if (product.stock === 0) throw bad(400, 'This product is out of stock right now');
  if(product.stock!==null&&qty>product.stock)throw bad(400,`Only ${product.stock} left in stock for ${product.name}`);
  await requireVerifiedPhone(req, business, req.body?.customerPhone); // no blank-phone exception when verification is on
  const subtotal=Number((product.price*qty).toFixed(2));
  if(business.minOrder>0&&subtotal<business.minOrder)throw bad(400,`Minimum order is Rs.${business.minOrder.toFixed(0)}. Add more quantity or use the cart.`);
  const answers = validateAnswers(product.customFields, req.body?.answers, product.name);
  const lines=[{productId:product.id,name:product.name,price:product.price,qty,...(answers.length?{answers}:{})}];
  const lead = await Lead.create({ businessId: business.id, productId: product.id, productName: product.name, price: subtotal, items:lines, claimCode: orderBotEnabledFor(business.id) ? newClaimCode() : null, ...optionalContact(req.body) });
  if ((await recordNetworkSignal(req, business, 'lead', lead.id, req.body?.customerPhone)).networkFlag) await Lead.update({ networkFlag: true }, { where: { id: lead.id } });
  void notifyNewOrder(business, 'lead', lead);
  void recordCustomerOrder(business.id, lead);
  void notifyOwnerDevices(business, 'lead', lead);
  void notifyNewOrderWhatsApp(business, lead);
  res.set('Cache-Control', 'no-store');
  const waUrl = whatsappUrl({ ...(typeof business.get === 'function' ? business.get({ plain: true }) : business), orderNumber: lead.orderNumber }, {...(typeof product.get==='function'?product.get({plain:true}):product),price:subtotal,orderQty:qty,unitPrice:product.price}, publicImageUrl(product.imageUrl, process.env.PUBLIC_API_URL), answers);
  res.status(201).json({ url: orderBotEnabledFor(business.id) ? withOrderRef(waUrl, lead.id, lead.claimCode) : waUrl, tracking: { kind: 'lead', id: lead.id, orderNumber: lead.orderNumber, token: signTracking('lead', lead.id, business.id), total: subtotal } });
}));

// Shows the discount before the customer places the order. Same rules as the order itself, which recomputes everything.
r.post('/stores/:slug/coupon-preview', wrap(async (req, res) => {
  const business = await shop(req.params.slug);
  const subtotal = Number(req.body?.subtotal);
  if (!Number.isFinite(subtotal) || subtotal <= 0 || subtotal > 10000000) throw bad(400, 'Add items first');
  const { discount, code } = await applyCoupon(business, Number(subtotal.toFixed(2)), req.body?.couponCode);
  res.set('Cache-Control', 'no-store');
  res.json({ code, discount });
}));

r.post('/stores/:slug/enquire-cart', wrap(async (req, res) => {
  const business = await shop(req.params.slug);
  if (blocksOrders(business)) throw bad(409, 'The shop is closed right now and is not taking orders. Please try again when it opens.');
  if (business.storeType === 'restaurant') throw bad(400, 'Order from the menu instead');
  const raw = Array.isArray(req.body.items) ? req.body.items.slice(0, 50) : [];
  if (!raw.length) throw bad(400, 'Your cart is empty');
  const lines = [];
  for (const entry of raw) {
    const id = numId(entry.id), qty = Number(entry.qty);
    if (!id || !Number.isInteger(qty) || qty < 1 || qty > 99) throw bad(400, 'Invalid cart item');
    const product = await Product.findOne({ where: { id, businessId: business.id, active: true } });
    if (!product) throw bad(400, 'A product in your cart is no longer available');
    if (product.stock !== null && qty > product.stock) throw bad(400, `Only ${product.stock} left in stock for ${product.name}`);
    const answers = validateAnswers(product.customFields, entry.answers, product.name);
    lines.push({ productId: product.id, name: product.name, price: product.price, qty, ...(answers.length ? { answers } : {}) });
  }
  await requireVerifiedPhone(req, business, req.body?.customerPhone); // no blank-phone exception when verification is on
  const subtotal = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
  if (business.minOrder > 0 && subtotal < business.minOrder) throw bad(400, `Minimum order is Rs.${business.minOrder.toFixed(0)}`);
  const { discount, code } = await applyCoupon(business, subtotal, req.body?.couponCode);
  const delivery = business.freeDeliveryAbove !== null && subtotal >= business.freeDeliveryAbove ? 0 : Number(business.deliveryCharge || 0);
  const total = Number((subtotal - discount + delivery).toFixed(2));
  const lead = await Lead.create({ businessId: business.id, productId: null, productName: (n => `${n} item${n === 1 ? '' : 's'}`)(lines.reduce((s, l) => s + l.qty, 0)), price: total, items: lines, discount, couponCode: code, claimCode: orderBotEnabledFor(business.id) ? newClaimCode() : null, ...optionalContact(req.body) });
  if ((await recordNetworkSignal(req, business, 'lead', lead.id, req.body?.customerPhone)).networkFlag) await Lead.update({ networkFlag: true }, { where: { id: lead.id } });
  void notifyNewOrder(business, 'lead', lead);
  void recordCustomerOrder(business.id, lead);
  void notifyOwnerDevices(business, 'lead', lead);
  void notifyNewOrderWhatsApp(business, lead);
  const url = whatsappCartUrl({ ...(typeof business.get === 'function' ? business.get({ plain: true }) : business), orderNumber: lead.orderNumber }, lines, subtotal, delivery, total, shopUrl(req.params.slug), code, discount);
  const finalUrl = new URL(url);
  res.set('Cache-Control', 'no-store');
  res.status(201).json({ url: orderBotEnabledFor(business.id) ? withOrderRef(finalUrl.toString(), lead.id, lead.claimCode) : finalUrl.toString(), total, discount, tracking: { kind: 'lead', id: lead.id, orderNumber: lead.orderNumber, token: signTracking('lead', lead.id, business.id), total } });
}));

r.get('/bill/:kind(lead|restaurant)/:id/:sig', wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || !invoiceSigValid(req.params.kind, id, req.params.sig)) throw bad(404, 'Bill not found');
  const order = await (req.params.kind === 'lead' ? Lead : RestaurantOrder).findByPk(id);
  const shopRow = order && await Business.findByPk(order.businessId);
  if (!order || !shopRow || shopRow.deletedAt) throw bad(404, 'Bill not found');
  await streamBill(res, shopRow, order, req.params.kind);
}));

// Preview data for the shareable bill page. Same signature gate as the PDF. Store name, image, bill number and total
// only: never customer name, phone, address or items.
r.get('/bill/:kind(lead|restaurant)/:id/:sig/meta', wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || !invoiceSigValid(req.params.kind, id, req.params.sig)) throw bad(404, 'Bill not found');
  const order = await (req.params.kind === 'lead' ? Lead : RestaurantOrder).findByPk(id);
  const shopRow = order && await Business.findByPk(order.businessId, { attributes: ['name', 'logoUrl', 'coverUrl', 'deletedAt'] });
  if (!order || !shopRow || shopRow.deletedAt) throw bad(404, 'Bill not found');
  res.set('Cache-Control', 'private, no-store');
  res.json({ store: { name: shopRow.name, logoUrl: shopRow.logoUrl || '', coverUrl: shopRow.coverUrl || '' }, number: order.orderNumber ?? order.id, total: Number(req.params.kind === 'restaurant' ? order.total : order.price) || 0 });
}));

r.get('/stores/:slug/qr', wrap(async (req, res) => {
  const business = await shop(req.params.slug);
  const table = Number(req.query.table);
  if (req.query.table !== undefined && (business.storeType !== 'restaurant' || !Number.isInteger(table) || table < 1 || table > business.tableCount)) throw bad(400, 'Invalid restaurant table');
  const destination = req.query.table === undefined ? shopUrl(business.slug) : `${shopUrl(business.slug)}?table=${table}`;
  res.set('Cache-Control', 'public, max-age=600');
  if (req.query.table !== undefined && req.query.style !== 'card') return res.type('image/svg+xml').send(await tableQrSvg(business, destination, table));
  const mark = await shopQrSvg(business, destination, req.query.table === undefined ? null : table);
  res.type('image/svg+xml').send(mark);
}));

// The card is rendered from a ~280 KB SVG through svg-to-pdfkit (about 2-3 s). Cache the finished PDF per store version for 10 minutes.
const cardPdfCache = new Map();
const CARD_TTL_MS = 10 * 60 * 1000;
const renderCardPdf = (business, url) => new Promise(async (resolve, reject) => {
  try { const doc = await shopCardPdf(business, url), chunks = []; doc.on('data', c => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); doc.end(); } catch (e) { reject(e); }
});
r.get('/stores/:slug/business-card.pdf', wrap(async(req,res)=>{
 const business=await shop(req.params.slug);
 const key=`${business.id}:${business.updatedAt?.getTime?.() || ''}:${shopUrl(business.slug)}`;
 let hit=cardPdfCache.get(key);
 if(!hit || Date.now()-hit.at>CARD_TTL_MS){
  const pdf=await renderCardPdf(business,shopUrl(business.slug));
  hit={pdf,at:Date.now()};
  for(const k of [...cardPdfCache.keys()].filter(k=>k.startsWith(`${business.id}:`)))cardPdfCache.delete(k);
  if(cardPdfCache.size>=50)cardPdfCache.delete(cardPdfCache.keys().next().value);
  cardPdfCache.set(key,hit);
 }
 res.set('Cache-Control','public, max-age=600').type('application/pdf').attachment(`${business.slug}-business-card.pdf`).send(hit.pdf);
}));


r.get('/stores/:slug/push-key', wrap(async (req, res) => {
  await shop(req.params.slug);
  res.json({ vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '' });
}));

r.post('/stores/:slug/push-subscription', wrap(async (req, res) => {
  const business = await shop(req.params.slug);
  const { endpoint, keys } = req.body || {};
  if (typeof endpoint !== 'string' || !isAllowedPushEndpoint(endpoint) || typeof keys?.p256dh !== 'string' || typeof keys?.auth !== 'string') throw bad(400, 'Invalid push subscription');
  const existing = await PushSubscription.findOne({ where: { endpoint: endpoint.slice(0, 1000) } });
  if (existing && existing.businessId !== business.id) return res.status(201).json({ ok: true }); // never re-point another store's subscription
  await PushSubscription.upsert({ businessId: business.id, endpoint: endpoint.slice(0, 1000), keys: { p256dh: keys.p256dh, auth: keys.auth } });
  res.status(201).json({ ok: true });
}));

installVerifyRoutes(r, shop, { strict: [verifyLimit], poll: [verifyPollLimit] });
export default r;
