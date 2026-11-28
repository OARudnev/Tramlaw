const assert = require('assert');
const http = require('http');
const express = require('express');
const validator = require('express-validator');
const router = require('../routes/index');
const db = require('../db');

describe('store routes', function () {
  let server;
  let signedIn;
  let loginID;
  const originalQuery = db.query;
  const originalTransaction = db.transaction;

  before(async function () {
    const app = express();
    app.use(express.json(), validator());
    app.use((req, res, next) => {
      req.isAuthenticated = () => signedIn;
      if (signedIn) req.user = {user_id: 7};
      req.login = (user, done) => { loginID = user.user_id; done(); };
      next();
    });
    app.use(router);
    await new Promise((resolve, reject) => {
      server = app.listen(0, '127.0.0.1', resolve).on('error', reject);
    });
  });

  beforeEach(() => {
    signedIn = false;
    db.query = db.transaction = () => { throw new Error('Unexpected database access'); };
  });
  afterEach(() => { db.query = originalQuery; db.transaction = originalTransaction; });
  after(done => server && server.listening ? server.close(done) : done());

  function request(path, data, method = 'POST') {
    return new Promise((resolve, reject) => {
      const req = http.request({host: '127.0.0.1', port: server.address().port, path, method,
        headers: {'Content-Type': 'application/json'}}, res => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => resolve({status: res.statusCode, body, location: res.headers.location}));
      });
      req.on('error', reject);
      req.end(JSON.stringify(data));
    });
  }

  it('requires a session for every private order API and checkout', async () => {
    for (const route of ['getOrders', 'getOrderDetails', 'cancelOrder', 'removeService', 'setOrderDescription', 'getAllOrders', 'changeOrderStatus']) {
      assert.strictEqual((await request('/' + route, {})).status, 401, route);
    }
    assert.strictEqual((await request('/cart', {})).location, '/login');
  });

  it('rejects malformed IDs and overlong descriptions before database access', async () => {
    signedIn = true;
    assert.strictEqual((await request('/api', [{id: 2}])).status, 400);
    assert.strictEqual((await request('/addToCart/no-id', undefined, 'GET')).status, 400);
    assert.strictEqual((await request('/removeService', {orderID: 1, serviceID: []})).status, 400);
    assert.strictEqual((await request('/setOrderDescription', {orderID: 1, description: 'a'.repeat(301)})).status, 400);
  });

  it('keeps duplicate service IDs in order and handles unavailable services', async () => {
    db.query = async (sql, params) => {
      assert(sql.includes('IN (?)'));
      assert.deepStrictEqual(params, [[2, 1, 2]]);
      return [{id: 2, service_name: 'Repair', price: 10}];
    };
    const service = {service_name: 'Repair', price: 10};
    assert.deepStrictEqual(JSON.parse((await request('/api', [2, '1', 2])).body), [service, null, service]);
  });

  it('logs the new user in using the registration insert result', async () => {
    db.query = async (sql, values) => {
      assert(sql.startsWith('INSERT INTO users'));
      assert.strictEqual(values[0], 'NewUser');
      return {insertId: 91};
    };
    const response = await request('/register', {username: 'NewUser', email: 'user@example.com',
      password: 'ValidExample1!', passwordMatch: 'ValidExample1!'});
    assert.strictEqual(response.location, '/');
    assert.strictEqual(loginID, 91);
  });
});
