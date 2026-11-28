const db = require('../db');

function positiveId(value) {
  return (typeof value === 'number' || typeof value === 'string') &&
    /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value));
}

function isAdmin(user) {
  return positiveId(process.env.ADMIN_USER_ID) && String(user.user_id) === process.env.ADMIN_USER_ID;
}

const orderScope = 'o.id = ? AND (o.user_id = ? OR ? = 1)';

function scopeValues(orderID, user) {
  return [orderID, user.user_id, isAdmin(user) ? 1 : 0];
}

async function placeOrder(userID, details, cart) {
  const items = cart.generateArray();
  if (!items.length) throw new Error('Cannot place an empty order');
  const contact = [details.firstName, details.lastName, details.address, details.phone];
  return db.transaction(async query => {
    if (details.saveInfo) {
      await query('UPDATE users SET firstName=?, lastName=?, address=?, phone=? WHERE id=?',
        contact.concat(userID));
    }
    const order = await query(
      "INSERT INTO orders (user_id, description, timePlaced, status, firstName, lastName, address, phone) VALUES (?, ?, CURRENT_TIMESTAMP(), 'New', ?, ?, ?, ?)",
      [userID, details.orderDescription, ...contact]);
    const lines = items.map(({item, qty}) => [order.insertId, item.id, qty]);
    await query('INSERT INTO servicesInOrders (order_id, service_id, qty) VALUES ?', [lines]);
    return order.insertId;
  });
}

async function getDetails(orderID, user) {
  const [order] = await db.query(`
    SELECT o.id, o.timePlaced, o.status, o.firstName, o.lastName, o.address, o.phone, o.description,
           u.email, SUM(l.qty) AS serv_order, SUM(l.qty * s.price) AS orderPrice
    FROM orders o JOIN users u ON u.id = o.user_id
    JOIN servicesInOrders l ON l.order_id = o.id JOIN services s ON s.id = l.service_id
    WHERE ${orderScope}
    GROUP BY o.id, o.timePlaced, o.status, o.firstName, o.lastName, o.address, o.phone, o.description, u.email`,
    scopeValues(orderID, user));
  if (!order) return null;
  order.servicesInOrders = await db.query(`
    SELECT s.id, s.service_name, l.qty, l.qty * s.price AS price
    FROM servicesInOrders l JOIN services s ON s.id = l.service_id
    WHERE l.order_id = ?`, [orderID]);
  return order;
}

// Hold the order lock through the write, including any count of remaining lines.
async function editOrder(orderID, user, allowedStatuses, edit) {
  return db.transaction(async query => {
    const [order] = await query(`SELECT o.status FROM orders o WHERE ${orderScope} FOR UPDATE`,
      scopeValues(orderID, user));
    if (!order) return {result: 'error', msg: 'Order not found.', status: 404};
    if (!allowedStatuses.includes(order.status)) return {result: 'statusChanged', msg: order.status};
    return edit(query);
  });
}

function cancel(orderID, user) {
  return editOrder(orderID, user, ['New', 'Accepted'], async query => {
    await query("UPDATE orders SET status='Cancelled' WHERE id=?", [orderID]);
    return {result: 'OK'};
  });
}

function setDescription(orderID, user, description) {
  return editOrder(orderID, user, ['New'], async query => {
    await query('UPDATE orders SET description=? WHERE id=?', [description, orderID]);
    return {result: 'OK'};
  });
}

function removeService(orderID, user, serviceID) {
  return editOrder(orderID, user, ['New'], async query => {
    const [lines] = await query('SELECT COUNT(*) AS total FROM servicesInOrders WHERE order_id=?', [orderID]);
    if (lines.total <= 1) return {result: 'error', msg: 'An order needs at least one service.', status: 409};
    const result = await query('DELETE FROM servicesInOrders WHERE order_id=? AND service_id=?', [orderID, serviceID]);
    if (!result.affectedRows) return {result: 'error', msg: 'Service not found.', status: 404};
    return {result: 'OK'};
  });
}

module.exports = { positiveId, isAdmin, placeOrder, getDetails, cancel, setDescription, removeService };
