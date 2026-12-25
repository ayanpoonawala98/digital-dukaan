import { DataTypes } from 'sequelize';
export { sequelize };
import { sequelize } from '../config/db.js';

export const User = sequelize.define('User', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  name: { type: DataTypes.STRING(100), allowNull: false },
  email: { type: DataTypes.STRING, allowNull: false, unique: true, set(value) { this.setDataValue('email', String(value || '').toLowerCase().trim()); } },
  passwordHash: { type: DataTypes.STRING, allowNull: false },
  passwordSetupHash: { type: DataTypes.STRING(64), allowNull: true },
  passwordSetupExpiresAt: { type: DataTypes.DATE, allowNull: true },
  passwordChangedAt: { type: DataTypes.DATE, allowNull: true },
  sessionEpoch: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  role: { type: DataTypes.ENUM('owner', 'superadmin', 'staff'), defaultValue: 'owner' },
  active: { type: DataTypes.BOOLEAN, defaultValue: true },
  managerId: { type: DataTypes.INTEGER, allowNull: true },
  staffBusinessId: { type: DataTypes.INTEGER, allowNull: true },
  permissions: { type: DataTypes.JSONB, allowNull: true }
}, { tableName: 'users', defaultScope: { attributes: { exclude: ['passwordHash', 'passwordSetupHash', 'passwordSetupExpiresAt'] } } });

export const Business = sequelize.define('Business', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  ownerId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
  name: { type: DataTypes.STRING(100), allowNull: false },
  slug: { type: DataTypes.STRING, allowNull: false, unique: true, validate: { is: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ } },
  whatsapp: { type: DataTypes.STRING, allowNull: false, validate: { is: /^[1-9]\d{7,14}$/ } },
  description: { type: DataTypes.STRING(1000), defaultValue: '' },
  location: { type: DataTypes.STRING(120), defaultValue: '' },
  active: { type: DataTypes.BOOLEAN, defaultValue: true },
  deletedAt: { type: DataTypes.DATE, allowNull: true },
  wasActiveBeforeDelete: { type: DataTypes.BOOLEAN, allowNull: true },
  storeType: { type: DataTypes.STRING(20), defaultValue: 'retail', allowNull: false },
  tableCount: { type: DataTypes.INTEGER, defaultValue: 0, allowNull: false },
  bannerText: { type: DataTypes.STRING(200), defaultValue: '' },
  bannerActive: { type: DataTypes.BOOLEAN, defaultValue: false },
  offerPopupActive: { type: DataTypes.BOOLEAN, defaultValue: false },
  offerPopupText: { type: DataTypes.STRING(220), defaultValue: '' },
  offerPopupTitle: { type: DataTypes.STRING(90), defaultValue: '' },
  offerPopupCtaText: { type: DataTypes.STRING(40), defaultValue: '' },
  offerPopupCtaUrl: { type: DataTypes.STRING(500), defaultValue: '' },
  offerPopupImageUrl: { type: DataTypes.STRING, defaultValue: '' },
  isOpen: { type: DataTypes.BOOLEAN, defaultValue: true },
  blockWhenClosed: { type: DataTypes.BOOLEAN, allowNull: true },
  autoHours: { type: DataTypes.BOOLEAN, defaultValue: false },
  openTime: { type: DataTypes.STRING(5), defaultValue: '' },
  closeTime: { type: DataTypes.STRING(5), defaultValue: '' },
  openingHours: { type: DataTypes.STRING(120), defaultValue: '' },
  deliveryCharge: { type: DataTypes.FLOAT, defaultValue: 0, validate: { min: 0 } },
  freeDeliveryAbove: { type: DataTypes.FLOAT, allowNull: true },
  logoUrl: { type: DataTypes.STRING, defaultValue: '' },
  coverUrl: { type: DataTypes.STRING, defaultValue: '' },
  notifyImageUrl: { type: DataTypes.STRING(255), defaultValue: '' },
  latitude: { type: DataTypes.DOUBLE, allowNull: true },
  longitude: { type: DataTypes.DOUBLE, allowNull: true },
  area: { type: DataTypes.STRING(80), defaultValue: '' },
  pincode: { type: DataTypes.STRING(10), defaultValue: '' },
  listInDirectory: { type: DataTypes.BOOLEAN, defaultValue: false },
  serviceRadiusKm: { type: DataTypes.DOUBLE, allowNull: true },
  accentColor: { type: DataTypes.STRING(9), defaultValue: '', validate: { is: /^$|^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/ } },
  upiId: { type: DataTypes.STRING(60), defaultValue: '' },
  gstin: { type: DataTypes.STRING(15), defaultValue: '' },
  gstMode: { type: DataTypes.STRING(10), allowNull: true },
  gstRate: { type: DataTypes.FLOAT, allowNull: true },
  minOrder: { type: DataTypes.FLOAT, defaultValue: 0, validate: { min: 0 } },
  prepMinutes: { type: DataTypes.INTEGER, allowNull: true },
  featureLocks: { type: DataTypes.JSONB, defaultValue: {} },
  orderApproval: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  notifySettings: { type: DataTypes.JSONB, defaultValue: {} }
}, { tableName: 'businesses' });

export const Category = sequelize.define('Category', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  businessId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'businesses', key: 'id' } },
  name: { type: DataTypes.STRING(80), allowNull: false },
  slug: { type: DataTypes.STRING, allowNull: false }
}, { tableName: 'categories', indexes: [{ unique: true, fields: ['businessId', 'slug'] }] });

export const Product = sequelize.define('Product', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  businessId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'businesses', key: 'id' } },
  categoryId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'categories', key: 'id' } },
  name: { type: DataTypes.STRING(120), allowNull: false },
  description: { type: DataTypes.STRING(2000), defaultValue: '' },
  price: { type: DataTypes.FLOAT, allowNull: false, validate: { min: 0 } },
  imageUrl: { type: DataTypes.STRING, defaultValue: '' },
  imageUrls: { type: DataTypes.JSONB, defaultValue: [] },
  kind: { type: DataTypes.ENUM('product', 'service'), defaultValue: 'product' },
  duration: { type: DataTypes.STRING(60), defaultValue: '' },
  stock: { type: DataTypes.INTEGER, allowNull: true, validate: { min: 0 } },
  featured: { type: DataTypes.BOOLEAN, defaultValue: false },
  active: { type: DataTypes.BOOLEAN, defaultValue: true },
  customFields: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  variants: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  addonGroups: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  veg: { type: DataTypes.STRING(8), allowNull: false, defaultValue: '' },
  tags: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  soldOutDate: { type: DataTypes.STRING(10), allowNull: true },
  ratingAvg: { type: DataTypes.DOUBLE, allowNull: false, defaultValue: 0 },
  ratingCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  soldOutToday: { type: DataTypes.VIRTUAL, get() { const d = this.getDataValue('soldOutDate'); return Boolean(d) && d === new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); } }
}, { tableName: 'products', indexes: [{ fields: ['businessId', 'categoryId'] }] });

export const Lead = sequelize.define('Lead', {
  claimCode: { type: DataTypes.STRING(12), allowNull: true }, // one-time WhatsApp claim code for orders placed without a phone
  orderNumber: { type: DataTypes.INTEGER, allowNull: true },
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  businessId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'businesses', key: 'id' } },
  productId: { type: DataTypes.INTEGER, allowNull: true, references: { model: 'products', key: 'id' } },
  productName: { type: DataTypes.STRING, allowNull: false },
  price: { type: DataTypes.FLOAT, allowNull: false },
  items: { type: DataTypes.JSONB, allowNull: true },
  status: { type: DataTypes.ENUM('new', 'confirmed', 'packed', 'shipped', 'out-for-delivery', 'delivered', 'in-progress', 'completed', 'cancelled'), defaultValue: 'new' },
  customerEmail: {type:DataTypes.STRING(160),defaultValue:''},
  customerEmailConsent:{type:DataTypes.BOOLEAN,defaultValue:false},
  customerPhone: { type: DataTypes.STRING, defaultValue: '' },
  customerName: { type: DataTypes.STRING(100), defaultValue: '' },
  source: { type: DataTypes.STRING(80), defaultValue: '' },
  discount: { type: DataTypes.FLOAT, defaultValue: 0 },
  couponCode: { type: DataTypes.STRING(24), allowNull: true },
  paymentStatus: { type: DataTypes.STRING(20), allowNull: false, defaultValue: '' },
  paymentLinkId: { type: DataTypes.STRING(60), allowNull: true },
  paymentLinkUrl: { type: DataTypes.STRING(300), allowNull: true },
  paidAt: { type: DataTypes.DATE, allowNull: true },
  networkFlag: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false } // yellow "same network burst" hint for the owner; never a block
}, { tableName: 'leads', timestamps: true, updatedAt: false, defaultScope: { attributes: { exclude: ['claimCode'] } } });

User.hasMany(Business, { foreignKey: 'ownerId' });
Business.belongsTo(User, { foreignKey: 'ownerId', as: 'owner' });
Business.hasMany(Category, { foreignKey: 'businessId' });
Category.belongsTo(Business, { foreignKey: 'businessId' });
Category.hasMany(Product, { foreignKey: 'categoryId' });
Product.belongsTo(Category, { foreignKey: 'categoryId', as: 'category' });
Business.hasMany(Product, { foreignKey: 'businessId' });
Product.belongsTo(Business, { foreignKey: 'businessId' });
Business.hasMany(Lead, { foreignKey: 'businessId' });
Lead.belongsTo(Business, { foreignKey: 'businessId' });

export const PushSubscription = sequelize.define('PushSubscription', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  businessId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'businesses', key: 'id' } },
  endpoint: { type: DataTypes.TEXT, allowNull: false, unique: true },
  keys: { type: DataTypes.JSONB, allowNull: false }
}, { tableName: 'push_subscriptions', timestamps: true, updatedAt: false });

Business.hasMany(PushSubscription, { foreignKey: 'businessId' });
PushSubscription.belongsTo(Business, { foreignKey: 'businessId' });

// Per-order customer notification subscriptions, separate from store-wide broadcasts.
export const OrderPushSubscription = sequelize.define('OrderPushSubscription', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  businessId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'businesses', key: 'id' } },
  orderType: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'restaurant' }, // restaurant | lead
  orderId: { type: DataTypes.INTEGER, allowNull: false },
  endpoint: { type: DataTypes.TEXT, allowNull: false },
  keys: { type: DataTypes.JSONB, allowNull: false },
  returnPath: { type: DataTypes.STRING(600), allowNull: false }
}, { tableName: 'order_push_subscriptions', timestamps: true, updatedAt: false, indexes: [{ unique: true, fields: ['orderType', 'orderId', 'endpoint'], name: 'order_push_unique' }, { fields: ['businessId', 'endpoint'] }] });
Business.hasMany(OrderPushSubscription, { foreignKey: 'businessId' });
OrderPushSubscription.belongsTo(Business, { foreignKey: 'businessId' });

// Devices of a store's owner/staff that receive new-order alerts. Separate from storefront
// subscriber pushes so order details never reach customers who only followed the shop.
export const OwnerPushSubscription = sequelize.define('OwnerPushSubscription', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  businessId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'businesses', key: 'id' } },
  userId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } },
  endpoint: { type: DataTypes.TEXT, allowNull: false, unique: true },
  keys: { type: DataTypes.JSONB, allowNull: false }
}, { tableName: 'owner_push_subscriptions', timestamps: true, updatedAt: false, indexes: [{ fields: ['businessId'] }] });
Business.hasMany(OwnerPushSubscription, { foreignKey: 'businessId' });
OwnerPushSubscription.belongsTo(Business, { foreignKey: 'businessId' });

// Platform-level shop requests are separate from customer order enquiries.
export const ShopRequest = sequelize.define('ShopRequest', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  name: { type: DataTypes.STRING(100), allowNull: false },
  email: { type: DataTypes.STRING(254), allowNull: false },
  phone: { type: DataTypes.STRING(25), allowNull: false },
  shopName: { type: DataTypes.STRING(100), allowNull: false },
  message: { type: DataTypes.STRING(1000), defaultValue: '' },
  status: { type: DataTypes.ENUM('new', 'contacted'), defaultValue: 'new' }
}, { tableName: 'shop_requests' });

// Restaurant-only orders are intentionally separate from WhatsApp enquiry Leads.
export const RestaurantOrder = sequelize.define('RestaurantOrder', {
  orderNumber: { type: DataTypes.INTEGER, allowNull: true },
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  businessId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'businesses', key: 'id' } },
  orderType: { type: DataTypes.STRING(20), allowNull: false },
  tableNumber: { type: DataTypes.INTEGER, allowNull: true },
  customerName: { type: DataTypes.STRING(100), allowNull: true },
  customerEmail: {type:DataTypes.STRING(160),defaultValue:''},
  customerEmailConsent:{type:DataTypes.BOOLEAN,defaultValue:false},
  customerPhone: { type: DataTypes.STRING(20), allowNull: true },
  deliveryAddress: { type: DataTypes.STRING(500), allowNull: true },
  items: { type: DataTypes.JSONB, allowNull: false },
  subtotal: { type: DataTypes.FLOAT, defaultValue: 0 },
  discount: { type: DataTypes.FLOAT, defaultValue: 0 },
  couponCode: { type: DataTypes.STRING(24), allowNull: true },
  total: { type: DataTypes.FLOAT, allowNull: false },
  status: { type: DataTypes.STRING(20), defaultValue: 'new', allowNull: false },
  deliveryFee: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 0 },
  note: { type: DataTypes.STRING(300), allowNull: false, defaultValue: '' },
  estimateMinutes: { type: DataTypes.INTEGER, allowNull: true },
  paymentStatus: { type: DataTypes.STRING(20), allowNull: false, defaultValue: '' },
  paymentLinkId: { type: DataTypes.STRING(60), allowNull: true },
  paymentLinkUrl: { type: DataTypes.STRING(300), allowNull: true },
  paidAt: { type: DataTypes.DATE, allowNull: true },
  billId: { type: DataTypes.INTEGER, allowNull: true },
  createdByUserId: { type: DataTypes.INTEGER, allowNull: true }, // set when staff or owner typed the order in
  networkFlag: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // yellow "same network burst" hint for the owner; never a block
  approvalStatus: { type: DataTypes.STRING(12), allowNull: false, defaultValue: '' }, // '' not gated | pending | approved | rejected
  approvedByUserId: { type: DataTypes.INTEGER, allowNull: true },
  approvedAt: { type: DataTypes.DATE, allowNull: true }
}, { tableName: 'restaurant_orders', indexes: [{ fields: ['businessId', 'createdAt'] }] });
export const TableRequest = sequelize.define('TableRequest', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  businessId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'businesses', key: 'id' } },
  tableNumber: { type: DataTypes.INTEGER, allowNull: false },
  kind: { type: DataTypes.STRING(10), allowNull: false }, // waiter | bill
  status: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'open' } // open | done
}, { tableName: 'table_requests', indexes: [{ fields: ['businessId', 'status', 'createdAt'] }] });

Business.hasMany(RestaurantOrder, { foreignKey: 'businessId' });
RestaurantOrder.belongsTo(Business, { foreignKey: 'businessId' });
RestaurantOrder.hasMany(OrderPushSubscription, { foreignKey: 'orderId', constraints: false }); // orderId also holds retail lead ids, so no FK to restaurant_orders
OrderPushSubscription.belongsTo(RestaurantOrder, { foreignKey: 'orderId', constraints: false });

export const Coupon = sequelize.define('Coupon', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  businessId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'businesses', key: 'id' } },
  code: { type: DataTypes.STRING(24), allowNull: false },
  percentOff: { type: DataTypes.INTEGER, allowNull: false },
  active: { type: DataTypes.BOOLEAN, defaultValue: true, allowNull: false },
  minOrder: { type: DataTypes.DOUBLE, allowNull: true },
  maxDiscount: { type: DataTypes.DOUBLE, allowNull: true },
  usageLimit: { type: DataTypes.INTEGER, allowNull: true },
  expiresOn: { type: DataTypes.DATEONLY, allowNull: true }
}, { tableName: 'coupons', indexes: [{ unique: true, fields: ['businessId', 'code'] }] });
Business.hasMany(Coupon, { foreignKey: 'businessId' });
Coupon.belongsTo(Business, { foreignKey: 'businessId' });

// Codes are owner-created and attached to a real customer phone by staff confirmation.

// Per-store provider credentials. Kept in their own table (never on Business) so no store/overview/public response can ever carry them.
export const NotifySecret = sequelize.define('NotifySecret', {
  businessId: { type: DataTypes.INTEGER, primaryKey: true, references: { model: 'businesses', key: 'id' }, onDelete: 'CASCADE' },
  payload: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
}, { tableName: 'notify_secrets' });

export const PaymentSecret = sequelize.define('PaymentSecret', {
  businessId: { type: DataTypes.INTEGER, primaryKey: true, references: { model: 'businesses', key: 'id' }, onDelete: 'CASCADE' },
  payload: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
}, { tableName: 'payment_secrets' });
