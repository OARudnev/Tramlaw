const express = require('express');
const passport = require('passport');
const bcrypt = require('bcrypt');
const Cart = require('../models/cart');
const orders = require('../models/orders');
const notifyCustomer = require('../models/order-notifications');
const db = require('../db');

const router = express.Router();
const saltRounds = 10;
const databaseError = 'There was an error processing your request. Please try again.';

function apiError(res, status, msg) {
  return res.status(status).json({result: 'error', msg});
}

function requireLogin(req, res, next) {
  if (req.isAuthenticated()) return next();
  return res.redirect('/login');
}

function requireApiLogin(req, res, next) {
  if (req.isAuthenticated()) return next();
  return apiError(res, 401, 'Please sign in.');
}

function requireAdmin(req, res, next) {
  if (orders.isAdmin(req.user)) return next();
  return apiError(res, 403, 'Administrator access required.');
}

function textForm(req, res, next) {
  for (const [name, value] of Object.entries(req.body)) {
    if (typeof value !== 'string' && !(name === 'saveInfo' && typeof value === 'boolean')) {
      return apiError(res, 400, 'Invalid form field.');
    }
  }
  next();
}

// Express 4 needs asynchronous failures forwarded explicitly.
function page(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function api(handler) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      console.error('Request failed', req.path, error.code || error.name);
      apiError(res, 500, databaseError);
    }
  };
}

router.get('/', page(async (req, res) => {
  const services = await db.query('SELECT id, service_name, price, uom FROM services');
  const items = await db.query('SELECT service_id, item FROM itemsInServices');
  const byService = new Map();
  for (const row of items) {
    if (!byService.has(row.service_id)) byService.set(row.service_id, []);
    byService.get(row.service_id).push(row.item);
  }
  services.forEach(service => { service.serviceInServices = byService.get(service.id) || []; });
  res.render('home', {title: 'Tramlaw', script: 'home.js', services, homepage: true});
}));

router.get('/orders', requireLogin, (req, res) => {
  res.render('orders', {title: 'Orders', script: 'ordersController.js', active: {orders: true}});
});

function renderCart(res, cart, errors) {
  res.render('cart', {
    title: errors ? 'An error occurred while placing your order' : 'Your shopping cart',
    script: 'cart.js', services: cart.generateArray(), totalPrice: cart.totalPrice,
    active: {cart: true}, errors
  });
}

router.get('/cart', requireLogin, (req, res) => renderCart(res, new Cart(req.session.cart)));
router.get('/login', (req, res) => res.render('login', {title: 'Log in to myTramlaw', notLoggedIn: true}));
router.post('/login', passport.authenticate('local', {successRedirect: '/orders', failureRedirect: '/login'}));
router.get('/logout', (req, res, next) => {
  req.logout();
  req.session.destroy(err => err ? next(err) : res.redirect('/'));
});

router.get('/register', (req, res) => res.render('register', {title: 'Registration', notLoggedIn: true}));
router.post('/register', textForm, page(async (req, res, next) => {
  req.checkBody('username', 'Username field cannot be empty.').notEmpty();
  req.checkBody('username', 'Username must be between 1-15 characters long.').len(1, 15);
  req.checkBody('email', 'The email you entered is invalid, please try again.').isEmail();
  req.checkBody('email', 'Email address must be between 4-100 characters long, please try again.').len(4, 100);
  req.checkBody('password', 'Password must be between 8-100 characters long.').len(8, 100);
  req.checkBody("password", "Password must include one lowercase character, one uppercase character, a number, and a special character.").matches(/^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?!.* )(?=.*[^a-zA-Z0-9]).{0,}$/, "i");
  req.checkBody('passwordMatch', 'Passwords do not match, please try again.').equals(req.body.password);

  const errors = req.validationErrors();
  if (errors) return res.render('register', {title: 'Registration Error', errors});

  const {username, email, password} = req.body;
  const hash = await bcrypt.hash(password, saltRounds);
  let result;
  try {
    result = await db.query('INSERT INTO users (username, email, password) VALUES (?, ?, ?)', [username, email, hash]);
  } catch (error) {
    if (error.code !== 'ER_DUP_ENTRY') throw error;
    const msg = 'An account with this username or email already exists.';
    return res.render('register', {title: 'Registration Error', errors: [{msg}]});
  }
  req.login({user_id: result.insertId}, err => err ? next(err) : res.redirect('/'));
}));

passport.serializeUser((user, done) => done(null, user));
passport.deserializeUser((user, done) => done(null, user));

router.post('/cart', requireLogin, textForm, page(async (req, res) => {
  req.checkBody('firstName', 'Given name field cannot be empty.').notEmpty();
  req.checkBody('firstName', 'Given name field must be between 1-15 characters long.').len(0, 15);
  req.checkBody('lastName', 'Family name field must be between 1-15 characters long.').len(0, 15);
  req.checkBody('phone', 'The phone you entered is invalid, please try again.').matches(/^(?:\+?(61))? ?(?:\((?=.*\)))?(0?[2-57-8])\)? ?(\d\d(?:[- ](?=\d{3})|(?!\d\d[- ]?\d[- ]))\d\d[- ]?\d[- ]?\d{3})$/, "i");
  req.checkBody('address', 'Address field cannot be empty.').notEmpty();
  req.checkBody('address', 'Address field must be between 0-60 characters long.').len(0, 60);
  req.checkBody('orderDescription', 'Short description of the problem field must be between 0-300 characters long.').len(0, 300);

  const cart = new Cart(req.session.cart);
  const errors = req.validationErrors();
  if (errors) return renderCart(res.status(400), cart, errors);
  if (!cart.generateArray().length) {
    return renderCart(res.status(400), cart, [{msg: 'Your shopping cart is empty.'}]);
  }
  let orderID;
  try {
    orderID = await orders.placeOrder(req.user.user_id, req.body, cart);
  } catch (error) {
    console.error('Checkout failed', error.code || error.name);
    return renderCart(res.status(500), cart, [{msg: databaseError}]);
  }
  req.session.cart = {};
  const lines = cart.generateArray().map(({item, qty, price}) => `${item.service_name} x ${qty}: $${price}`);
  notifyCustomer(orderID, `Order ${orderID} has been placed`,
    `We received your order:\n${lines.join('\n')}\nTotal: $${cart.totalPrice}. Our specialists will follow up shortly.`);
  res.redirect('/orders');
}));

router.post('/api', api(async (req, res) => {
  const ids = req.body;
  if (!Array.isArray(ids) || !ids.every(orders.positiveId)) return apiError(res, 400, 'Invalid service IDs.');
  if (!ids.length) return res.json([]);
  const rows = await db.query('SELECT id, service_name, price FROM services WHERE id IN (?)', [ids.map(Number)]);
  const byID = new Map(rows.map(({id, service_name, price}) => [Number(id), {service_name, price}]));
  res.json(ids.map(id => byID.get(Number(id)) || null));
}));

router.get('/addToCart/:id', requireLogin, page(async (req, res) => {
  const id = req.params.id;
  if (!orders.positiveId(id)) return apiError(res, 400, 'Invalid service ID.');
  const [service] = await db.query('SELECT id, service_name, price FROM services WHERE id=?', [Number(id)]);
  if (!service) return apiError(res, 404, 'Service not found.');
  const cart = new Cart(req.session.cart);
  cart.add(service, id);
  req.session.cart = cart;
  res.redirect('/');
}));

router.get('/remove/:id', requireLogin, (req, res) => {
  if (!orders.positiveId(req.params.id)) return apiError(res, 400, 'Invalid service ID.');
  const cart = new Cart(req.session.cart);
  if (!cart.totalQuantity) return res.redirect('/');
  cart.removeItem(req.params.id);
  req.session.cart = cart;
  res.redirect('/cart');
});

const listOrders = `
  SELECT o.id, o.timePlaced, o.status, SUM(l.qty) AS serv_order, SUM(s.price*l.qty) AS orderPrice
  FROM orders o JOIN servicesInOrders l ON o.id=l.order_id JOIN services s ON s.id=l.service_id`;
const groupOrders = ' GROUP BY o.id, o.timePlaced, o.status ORDER BY o.id';

router.post('/getOrders', requireApiLogin, api(async (req, res) => {
  res.json(await db.query(listOrders + ' WHERE o.user_id=?' + groupOrders, [req.user.user_id]));
}));

function orderRequest(handler, field = 'orderID') {
  return api(async (req, res) => {
    const id = req.body[field];
    if (!orders.positiveId(id)) return apiError(res, 400, 'Invalid order ID.');
    await handler(req, res, Number(id));
  });
}

function sendEditResult(res, result) {
  if (result.result === 'error') return apiError(res, result.status, result.msg);
  res.status(result.result === 'statusChanged' ? 409 : 200).json(result);
}

router.post('/getOrderDetails', requireApiLogin, orderRequest(async (req, res, id) => {
  const order = await orders.getDetails(id, req.user);
  if (!order) return apiError(res, 404, 'Order not found.');
  res.json(order);
}));

router.post('/cancelOrder', requireApiLogin, orderRequest(async (req, res, id) => {
  const result = await orders.cancel(id, req.user);
  if (result.result === 'OK') {
    notifyCustomer(id, `Order ${id} has been cancelled`, `Your order ${id} has been cancelled.`);
    return res.json('OK');
  }
  sendEditResult(res, result);
}, 'data'));

router.post('/removeService', requireApiLogin, orderRequest(async (req, res, id) => {
  if (!orders.positiveId(req.body.serviceID)) return apiError(res, 400, 'Invalid service ID.');
  sendEditResult(res, await orders.removeService(id, req.user, Number(req.body.serviceID)));
}));

router.post('/setOrderDescription', requireApiLogin, orderRequest(async (req, res, id) => {
  const description = req.body.description;
  if (typeof description !== 'string' || description.length > 300) {
    return apiError(res, 400, 'Enter an order description of up to 300 characters.');
  }
  sendEditResult(res, await orders.setDescription(id, req.user, description));
}));

router.get('/profile', requireLogin, (req, res) => {
  res.render('profile', {title: 'Profile', script: 'profileController.js', active: {profile: true}});
});

router.post('/updateCredentials', requireApiLogin, textForm, api(async (req, res) => {
  req.checkBody('email', 'The email you entered is invalid, please try again.').isEmail();
  req.checkBody('email', 'Email address must be between 4-100 characters long, please try again.').len(4, 100);
  req.checkBody('firstName', 'Given name field must be between 1-15 characters long.').len(0, 15);
  req.checkBody('lastName', 'Family name field must be between 1-15 characters long.').len(0, 15);
  req.checkBody('phone', 'The phone you entered is invalid, please try again.').matches(/^$|^(?:\+?(61))? ?(?:\((?=.*\)))?(0?[2-57-8])\)? ?(\d\d(?:[- ](?=\d{3})|(?!\d\d[- ]?\d[- ]))\d\d[- ]?\d[- ]?\d{3})$/, "i");
  req.checkBody('address', 'Address field must be between 0-60 characters long.').len(0, 60);

  const errors = req.validationErrors();
  if (errors) return res.status(400).json(errors);
  const {email, firstName, lastName, address, phone} = req.body;
  try {
    await db.query('UPDATE users SET email=?, firstName=?, lastName=?, address=?, phone=? WHERE id=?',
      [email, firstName, lastName, address, phone, req.user.user_id]);
  } catch (error) {
    if (error.code !== 'ER_DUP_ENTRY') throw error;
    return res.status(409).json([{msg: 'An account with this email already exists.'}]);
  }
  res.json({result: 'OK'});
}));

router.post('/getCredentials', requireApiLogin, api(async (req, res) => {
  const [user] = await db.query('SELECT username, email, firstName, lastName, address, phone FROM users WHERE id=?', [req.user.user_id]);
  res.json(user);
}));

router.post('/changePassword', requireApiLogin, textForm, api(async (req, res) => {
  req.checkBody('password', 'Password must be between 8-100 characters long.').len(8, 100);
  req.checkBody("password", "Password must include one lowercase character, one uppercase character, a number, and a special character.").matches(/^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?!.* )(?=.*[^a-zA-Z0-9]).{0,}$/, "i");
  req.checkBody('passwordMatch', 'Passwords do not match, please try again.').equals(req.body.password);

  const errors = req.validationErrors();
  if (errors) return res.status(400).json(errors.map(({msg}) => ({msg})));
  const hash = await bcrypt.hash(req.body.password, saltRounds);
  await db.query('UPDATE users SET password=? WHERE id=?', [hash, req.user.user_id]);
  res.json({result: 'OK'});
}));

router.get('/adm_1', requireLogin, requireAdmin, (req, res) => {
  res.render('adm_1', {title: 'Admin', script: 'admController.js'});
});
router.post('/getAllOrders', requireApiLogin, requireAdmin, api(async (req, res) => {
  res.json(await db.query(listOrders + groupOrders));
}));
router.post('/changeOrderStatus', requireApiLogin, requireAdmin, orderRequest(async (req, res, id) => {
  const status = req.body.status;
  if (!['New', 'Accepted', 'Completed'].includes(status)) return apiError(res, 400, 'Invalid order status.');
  const result = await db.query('UPDATE orders SET status=? WHERE id=?', [status, id]);
  if (!result.affectedRows) return apiError(res, 404, 'Order not found.');
  if (result.changedRows) {
    notifyCustomer(id, `Status of order ${id} has been changed`, `Your order status has changed to '${status}'.`);
  }
  res.json({result: 'OK'});
}));

module.exports = router;
