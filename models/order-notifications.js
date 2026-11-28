const nodemailer = require('nodemailer');
const db = require('../db');

const transport = process.env.SMTP_HOST && nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: process.env.SMTP_PORT === '465',
  auth: process.env.SMTP_USER ? {user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD} : undefined
});

// An order has already committed when this runs. Delivery has its own failure path.
async function notifyCustomer(orderID, subject, text) {
  if (!transport) return;
  try {
    const [customer] = await db.query(
      'SELECT u.email, o.firstName FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id=?', [orderID]);
    await transport.sendMail({
      from: process.env.SMTP_FROM,
      to: customer.email,
      subject,
      text: `Dear ${customer.firstName || 'customer'},\n\n${text}\n\nWith best regards,\nTramlaw team`
    });
  } catch (error) {
    console.error('Order notification failed', orderID, error.code || error.name);
  }
}

module.exports = notifyCustomer;
