#!/usr/bin/env node
'use strict';

// Local-only fixture. Do not import the API or any cloud administration SDK.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync, execFileSync } = require('node:child_process');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { PrismaClient } = require('@prisma/client');

const BATCH = 'moda-local-products-v1';
const DIRECTORY = '/home/vinh/moda-backups/local-products-v1-ready';
const MANIFEST = path.join(DIRECTORY, 'manifest.json');
const BUCKET = 'moda-938e0.firebasestorage.app';
const PHOTO_NAMES = [
  '1758526714360_1758526714360_shibumi-champagne-silk-slip-dress-satin-silk-collection.webp',
  '1758526716485_1758526716485_champagne-shibumi-satin-silk-slip-dress.webp',
  '1758527120880_1758527120880_Hoodies-for-Men.jpg',
  '1758527123429_1758527123429_38ffdbd0-d7d8-4170-bd0a-57f6a25ff6be.4346c45ae4fbee6beedc3f3e99140558.webp',
];
const PHOTOS = PHOTO_NAMES.map((name) => ({
  name,
  url: `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(`images/${name}`)}?alt=media`,
}));
const PRODUCTS = [
  { name: '[MẪU LOCAL] Váy hai dây champagne', category: '[MẪU LOCAL] Váy', price: 490000, photos: [0, 1], sizes: [['S', 5, 3], ['M', 8, 4], ['L', 0, 0]] },
  { name: '[MẪU LOCAL] Áo khoác hoodie đen', category: '[MẪU LOCAL] Áo khoác', price: 350000, photos: [2, 3], sizes: [['S', 6, 4], ['M', 8, 4], ['L', 0, 4]] },
];
const BRANCHES = [
  { code: 'ONLINE-WH', name: '[MẪU LOCAL] Kho trực tuyến' },
  { code: 'DEMO-STORE-01', name: '[MẪU LOCAL] Cửa hàng thử nghiệm' },
];
const FEATURES = ['Sản phẩm minh họa để thử nghiệm', 'Thông số thực tế chưa được xác minh'];
const DESCRIPTION = 'Dữ liệu mẫu dành riêng cho môi trường local. Tái sử dụng ảnh cũ; tên, giá và tồn kho không phải dữ liệu kinh doanh được khôi phục.';
const MATERIAL = 'Chưa xác minh; thông tin mẫu local';
const INFORMATION = 'Kích cỡ S/M/L là quy ước thử nghiệm, chưa xác minh số đo thực tế.';
const ADDRESS = 'Địa chỉ mô phỏng — không nhận hàng thực tế';

function assert(condition, code) { if (!condition) throw new Error(code); }
function digest(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function saveManifest(value) {
  const temporary = `${MANIFEST}.next`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  fs.renameSync(temporary, MANIFEST);
}
function readManifest() {
  const m = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  assert(m.batch === BATCH && m.database === 'moda_dev', 'UNEXPECTED_MANIFEST');
  return m;
}
async function protectedFingerprint(db) {
  const records = {};
  for (const model of ['user', 'cart', 'cartItem', 'transaction', 'transactionDetail', 'inventory']) {
    records[model] = await db[model].findMany({ orderBy: { id: 'asc' } });
  }
  return digest(JSON.stringify(records));
}
async function checkImages() {
  for (let i = 0; i < PHOTOS.length; i++) {
    const r = await fetch(PHOTOS[i].url, { signal: AbortSignal.timeout(15000) });
    const valid = r.status === 200 && r.headers.get('content-type')?.startsWith('image/');
    await r.body?.cancel();
    assert(valid, `PHOTO_${i + 1}_UNAVAILABLE`);
  }
  console.log('IMAGE_READ_CHECK: 4/4 passed; no cloud writes');
}
async function checkConflicts(db) {
  const limits = await db.$queryRawUnsafe("SELECT COLUMN_NAME AS columnName, CHARACTER_MAXIMUM_LENGTH AS limitValue FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='moda_dev' AND TABLE_NAME='Image' AND COLUMN_NAME IN ('name','url')");
  assert(limits.length === 2, 'IMAGE_SCHEMA_LIMITS_UNAVAILABLE');
  for (const row of limits) assert(PHOTOS.every((p) => p[row.columnName].length <= Number(row.limitValue)), 'IMAGE_FIELD_EXCEEDS_DATABASE_LIMIT');
  assert(await db.clothes.count({ where: { name: { in: PRODUCTS.map((p) => p.name) } } }) === 0, 'PRODUCT_NAME_CONFLICT');
  assert(await db.category.count({ where: { name: { in: PRODUCTS.map((p) => p.category) } } }) === 0, 'CATEGORY_NAME_CONFLICT');
  assert(await db.branch.count({ where: { code: { in: BRANCHES.map((b) => b.code) } } }) === 0, 'BRANCH_CODE_CONFLICT');
  assert(await db.image.count({ where: { url: { in: PHOTOS.map((p) => p.url) } } }) === 0, 'IMAGE_URL_CONFLICT');
}
function backupDatabase() {
  const filename = path.join(DIRECTORY, 'before-seed.sql');
  const fd = fs.openSync(filename, 'wx', 0o600);
  let result;
  try {
    result = spawnSync('docker', ['exec', 'moda-mysql-dev', 'sh', '-c',
      'MYSQL_PWD="$(cat /run/secrets/mysql-app-password)" exec mysqldump --host=127.0.0.1 --user="$MYSQL_USER" --single-transaction --no-tablespaces --skip-lock-tables --set-gtid-purged=OFF moda_dev'],
    { stdio: ['ignore', fd, 'pipe'], timeout: 60000 });
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  assert(!result.error && result.status === 0, 'SQL_BACKUP_FAILED_PARTIAL_FILE_RETAINED');
  const bytes = fs.readFileSync(filename);
  assert(bytes.includes(Buffer.from('CREATE TABLE')) && bytes.includes(Buffer.from('Dump completed')), 'SQL_BACKUP_INCOMPLETE');
  const hash = digest(bytes);
  fs.writeFileSync(path.join(DIRECTORY, 'SHA256SUMS'), `${hash}  before-seed.sql\n`, { flag: 'wx', mode: 0o600 });
  return { file: filename, bytes: bytes.length, sha256: hash };
}
async function verify(db, m) {
  assert(m.state !== 'rolled-back', 'BATCH_WAS_ROLLED_BACK');
  for (let i = 0; i < BRANCHES.length; i++) {
    const b = await db.branch.findUnique({ where: { id: m.branchIds[i] } });
    assert(b?.code === BRANCHES[i].code && b.name === BRANCHES[i].name && b.isActive && b.managerId === null, 'BRANCH_MISMATCH');
  }
  for (let i = 0; i < PRODUCTS.length; i++) {
    const expected = PRODUCTS[i];
    const p = await db.clothes.findUnique({ where: { id: m.productIds[i] }, include: { category: true, mainImg: true, extraImgs: true, features: true, sizes: { include: { stocks: true } } } });
    assert(p?.name === expected.name && p.price === expected.price && p.category.name === expected.category, 'PRODUCT_MISMATCH');
    assert(p.description === DESCRIPTION && p.material === MATERIAL && p.information === INFORMATION, 'PRODUCT_TEXT_MISMATCH');
    assert(p.mainImg?.url === PHOTOS[expected.photos[0]].url && p.extraImgs.length === 1 && p.extraImgs[0].url === PHOTOS[expected.photos[1]].url, 'PRODUCT_IMAGES_MISMATCH');
    assert(p.features.length === FEATURES.length && FEATURES.every((v) => p.features.some((f) => f.value === v)), 'FEATURES_MISMATCH');
    assert(p.sizes.length === expected.sizes.length, 'SIZE_COUNT_MISMATCH');
    for (const [label, warehouse, store] of expected.sizes) {
      const size = p.sizes.find((s) => s.label === label);
      assert(size && size.quantity === warehouse + store && size.stocks.length === 2, 'SIZE_QUANTITY_MISMATCH');
      assert(size.stocks.find((s) => s.branchId === m.branchIds[0])?.quantity === warehouse, 'WAREHOUSE_STOCK_MISMATCH');
      assert(size.stocks.find((s) => s.branchId === m.branchIds[1])?.quantity === store, 'STORE_STOCK_MISMATCH');
    }
  }
  console.log('DATA_VERIFIED: 2 products, 2 categories, 2 branches, 6 sizes, 12 stocks, 4 images, 4 features');
}
async function apply(db) {
  if (fs.existsSync(MANIFEST)) {
    await verify(db, readManifest());
    console.log('EXISTING_BATCH_VERIFIED: no duplicate records created');
    return;
  }
  await checkConflicts(db);
  await checkImages();
  fs.mkdirSync(DIRECTORY, { mode: 0o700 });
  const backup = backupDatabase();
  const before = await protectedFingerprint(db);
  const manifest = await db.$transaction(async (tx) => {
    await checkConflicts(tx);
    const m = { batch: BATCH, database: 'moda_dev', state: 'pending-commit', createdAt: new Date().toISOString(), backup, protectedFingerprint: before, productIds: [], categoryIds: [], branchIds: [], imageIds: [], sizeIds: [], stockIds: [], featureIds: [] };
    for (const data of BRANCHES) {
      const b = await tx.branch.create({ data: { ...data, address: ADDRESS, phone: 'N/A', isActive: true } });
      m.branchIds.push(b.id);
    }
    const images = [];
    for (const data of PHOTOS) { const image = await tx.image.create({ data }); images.push(image); m.imageIds.push(image.id); }
    for (const fixture of PRODUCTS) {
      const category = await tx.category.create({ data: { name: fixture.category } }); m.categoryIds.push(category.id);
      const product = await tx.clothes.create({ data: {
        name: fixture.name, description: DESCRIPTION, price: fixture.price, material: MATERIAL, information: INFORMATION,
        categoryId: category.id, mainImgId: images[fixture.photos[0]].id,
        extraImgs: { connect: { id: images[fixture.photos[1]].id } },
        features: { create: FEATURES.map((value) => ({ value })) },
        sizes: { create: fixture.sizes.map(([label, a, b]) => ({ label, quantity: a + b })) },
      }, include: { sizes: true, features: true } });
      m.productIds.push(product.id); m.featureIds.push(...product.features.map((f) => f.id));
      for (const size of product.sizes) {
        m.sizeIds.push(size.id);
        const [, warehouse, store] = fixture.sizes.find(([label]) => label === size.label);
        for (const [branchId, quantity] of [[m.branchIds[0], warehouse], [m.branchIds[1], store]]) {
          const stock = await tx.stock.create({ data: { branchId, sizeId: size.id, quantity } }); m.stockIds.push(stock.id);
        }
      }
    }
    assert(await protectedFingerprint(tx) === before, 'PREEXISTING_DATA_CHANGED');
    saveManifest(m);
    return m;
  }, { maxWait: 10000, timeout: 30000 });
  manifest.state = 'applied'; saveManifest(manifest);
  await verify(db, manifest);
  assert(await protectedFingerprint(db) === before, 'PREEXISTING_DATA_CHANGED_AFTER_COMMIT');
  console.log(`BACKUP_DIRECTORY: ${DIRECTORY}`);
  console.log('PROTECTED_DATA_UNCHANGED: users, carts, cart items, transactions, inventory');
}
async function rollback(db) {
  const m = readManifest();
  await db.$transaction(async (tx) => {
    await verify(tx, m);
    const products = await tx.clothes.findMany({ where: { id: { in: m.productIds } }, select: { _count: { select: { cartItems: true, transactionDetails: true, inventory: true, c2cListings: true, sharedInMessages: true } } } });
    assert(products.every((p) => Object.values(p._count).every((n) => n === 0)), 'ROLLBACK_BLOCKED_PRODUCT_REFERENCES');
    const branches = await tx.branch.findMany({ where: { id: { in: m.branchIds } }, select: { _count: { select: { shippings: true, transactions: true, notices: true, cartItemsSource: true, cartItemsPickup: true } } } });
    assert(branches.every((b) => Object.values(b._count).every((n) => n === 0)), 'ROLLBACK_BLOCKED_BRANCH_REFERENCES');
    for (const id of m.categoryIds) assert(await tx.clothes.count({ where: { categoryId: id, id: { notIn: m.productIds } } }) === 0, 'ROLLBACK_BLOCKED_CATEGORY_REFERENCES');
    const images = await tx.image.findMany({ where: { id: { in: m.imageIds } }, include: { ClothesMain: true, ClothesExtras: true, Notice: true, UserAvatar: true } });
    assert(images.every((i) => !i.Notice.length && !i.UserAvatar && (!i.ClothesMain || m.productIds.includes(i.ClothesMain.id)) && i.ClothesExtras.every((p) => m.productIds.includes(p.id))), 'ROLLBACK_BLOCKED_IMAGE_REFERENCES');
    assert(await tx.stock.count({ where: { branchId: { in: m.branchIds }, id: { notIn: m.stockIds } } }) === 0, 'ROLLBACK_BLOCKED_NEW_STOCK');
    for (const [model, ids] of [['stock', m.stockIds], ['feature', m.featureIds], ['size', m.sizeIds], ['clothes', m.productIds], ['image', m.imageIds], ['category', m.categoryIds], ['branch', m.branchIds]]) {
      await tx[model].deleteMany({ where: { id: { in: ids } } });
    }
  }, { timeout: 30000 });
  m.state = 'rolled-back'; saveManifest(m);
  console.log('ROLLBACK_COMPLETE: only batch-owned records removed; Firebase untouched');
}
async function main() {
  const mode = process.argv[2];
  assert(process.argv.length === 3 && ['--check', '--apply', '--verify', '--rollback'].includes(mode), 'USE_CHECK_APPLY_VERIFY_OR_ROLLBACK');
  assert(execFileSync('git', ['branch', '--show-current'], { cwd: path.resolve(__dirname, '../..'), encoding: 'utf8' }).trim() === 'vinh', 'BRANCH_MUST_BE_VINH');
  const url = new URL(process.env.DATABASE_URL);
  assert(url.protocol === 'mysql:' && url.hostname === '127.0.0.1' && url.port === '3307' && url.pathname === '/moda_dev' && decodeURIComponent(url.username) === 'moda_dev_user', 'ONLY_EXPECTED_LOCAL_DATABASE_ALLOWED');
  const db = new PrismaClient({ log: [] });
  try {
    if (mode === '--check') {
      await db.$queryRawUnsafe('SELECT 1');
      if (fs.existsSync(MANIFEST)) await verify(db, readManifest()); else await checkConflicts(db);
      await checkImages(); console.log('CHECK_PASSED: no files or database records written');
    } else if (mode === '--apply') await apply(db);
    else if (mode === '--verify') { await verify(db, readManifest()); await checkImages(); }
    else await rollback(db);
  } finally { await db.$disconnect(); }
}
process.umask(0o077);
main().catch((error) => {
  const message = /^[A-Z][A-Z0-9_]+$/.test(error.message || '') ? error.message : 'UNEXPECTED_ERROR_DETAILS_SUPPRESSED';
  console.error(`FAILED: ${message}; code=${error.code || 'none'}`);
  process.exitCode = 1;
});
