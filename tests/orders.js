const assert = require('assert');
const Cart = require('../models/cart');
const db = require('../db');
const orders = require('../models/orders');

describe('orders', function () {
  const original = {query: db.query, transaction: db.transaction};
  const owner = {user_id: 7};
  const adminID = process.env.ADMIN_USER_ID;

  beforeEach(() => { delete process.env.ADMIN_USER_ID; });
  afterEach(() => {
    Object.assign(db, original);
    if (adminID === undefined) delete process.env.ADMIN_USER_ID;
    else process.env.ADMIN_USER_ID = adminID;
  });

  it('binds the signed-in user and checks ownership before reading line items', async () => {
    let calls = 0;
    db.query = async (sql, params) => {
      calls++;
      assert(sql.includes('o.user_id = ?'));
      assert.deepStrictEqual(params, [12, 7, 0]);
      return [];
    };
    assert.strictEqual(await orders.getDetails(12, owner), null);
    assert.strictEqual(calls, 1);
  });

  it('requires an explicitly configured admin for cross-customer access', () => {
    assert.strictEqual(orders.isAdmin({user_id: 30}), false);
    process.env.ADMIN_USER_ID = '42';
    assert.strictEqual(orders.isAdmin(owner), false);
    assert.strictEqual(orders.isAdmin({user_id: 42}), true);
  });

  it('stops all three edits at the ownership check when the order is unavailable', async () => {
    let checks = 0;
    db.transaction = work => work(async (sql, params) => {
      assert(sql.includes('o.user_id = ?') && sql.includes('FOR UPDATE'));
      assert.deepStrictEqual(params, [12, 7, 0]);
      checks++;
      return [];
    });
    for (const result of await Promise.all([
      orders.cancel(12, owner), orders.removeService(12, owner, 2), orders.setDescription(12, owner, 'Repair')
    ])) assert.strictEqual(result.status, 404);
    assert.strictEqual(checks, 3);
  });

  it('refuses completed order changes and leaves the final service in place', async () => {
    db.transaction = work => work(async sql => {
      assert(sql.startsWith('SELECT o.status'));
      return [{status: 'Completed'}];
    });
    assert.deepStrictEqual(await orders.cancel(12, owner), {result: 'statusChanged', msg: 'Completed'});
    db.transaction = work => work(async sql => {
      if (sql.startsWith('SELECT o.status')) return [{status: 'New'}];
      assert(sql.startsWith('SELECT COUNT'));
      return [{total: 1}];
    });
    assert.strictEqual((await orders.removeService(12, owner, 2)).status, 409);
  });

  it('uses each checkout’s own insert ID for its line items during concurrent orders', async () => {
    const writes = [];
    let nextId = 100;
    db.transaction = work => {
      const id = nextId++;
      return work(async (sql, values) => {
        if (sql.startsWith('INSERT INTO orders')) return {insertId: id};
        assert(sql.startsWith('INSERT INTO servicesInOrders'));
        writes.push(values[0]);
      });
    };
    const first = new Cart();
    const second = new Cart();
    first.add({id: 2, price: 10}, 2);
    second.add({id: 3, price: 15}, 3);
    const ids = await Promise.all([orders.placeOrder(7, {}, first), orders.placeOrder(8, {}, second)]);
    assert.deepStrictEqual(ids, [100, 101]);
    assert.deepStrictEqual(writes, [[[100, 2, 1]], [[101, 3, 1]]]);
  });

  it('handles repeat removal and refuses to place an empty cart', async () => {
    const cart = new Cart();
    cart.add({id: 2, price: 5}, 2);
    cart.add({id: 3, price: 7}, 3);
    cart.removeItem(2);
    cart.removeItem(2);
    assert.strictEqual(cart.totalQuantity, 1);
    assert.strictEqual(cart.totalPrice, 7);
    cart.removeItem(3);
    await assert.rejects(orders.placeOrder(7, {}, cart), /empty order/);
  });
});
