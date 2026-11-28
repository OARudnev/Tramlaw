const assert = require('assert');
const mysql = require('mysql');
const nodemailer = require('nodemailer');
const db = require('../db');

describe('failure handling', function () {
  it('rolls back a failed write on the same connection and releases it', async () => {
    const steps = [];
    const connection = {
      beginTransaction(done) { steps.push('begin'); done(); },
      query(sql, values, done) { steps.push(sql); done(new Error('line insert failed')); },
      commit(done) { steps.push('commit'); done(); },
      rollback(done) { steps.push('rollback'); done(); },
      release() { steps.push('release'); }
    };
    const createPool = mysql.createPool;
    const path = require.resolve('../db');
    const cached = require.cache[path];
    try {
      mysql.createPool = () => ({query() {}, getConnection(done) { done(null, connection); }});
      delete require.cache[path];
      const isolated = require('../db');
      await assert.rejects(isolated.transaction(query => query('insert lines', [])), /line insert failed/);
      assert.deepStrictEqual(steps, ['begin', 'insert lines', 'rollback', 'release']);
    } finally {
      mysql.createPool = createPool;
      require.cache[path] = cached;
    }
  });

  it('handles a rejected delivery after an order is saved', async () => {
    const host = process.env.SMTP_HOST;
    const createTransport = nodemailer.createTransport;
    const originalQuery = db.query;
    const path = require.resolve('../models/order-notifications');
    const cached = require.cache[path];
    const log = console.error;
    const failures = [];
    let recipient;
    try {
      process.env.SMTP_HOST = 'test.invalid';
      nodemailer.createTransport = () => ({
        async sendMail(message) { recipient = message.to; throw new Error('Test delivery failure'); }
      });
      db.query = async () => [{firstName: 'Customer', email: 'customer@example.com'}];
      console.error = (...args) => failures.push(args);
      delete require.cache[path];
      await require('../models/order-notifications')(14, 'Order 14 has been placed', 'Confirmation');
      assert.strictEqual(recipient, 'customer@example.com');
      assert.deepStrictEqual(failures, [['Order notification failed', 14, 'Error']]);
    } finally {
      if (host === undefined) delete process.env.SMTP_HOST;
      else process.env.SMTP_HOST = host;
      console.error = log;
      nodemailer.createTransport = createTransport;
      db.query = originalQuery;
      if (cached) require.cache[path] = cached;
      else delete require.cache[path];
    }
  });
});
