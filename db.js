const mysql = require('mysql');
const { promisify } = require('util');

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME
});

const query = promisify(pool.query).bind(pool);

async function transaction(work) {
  const connection = await promisify(pool.getConnection).call(pool);
  try {
    await promisify(connection.beginTransaction).call(connection);
    const result = await work(promisify(connection.query).bind(connection));
    await promisify(connection.commit).call(connection);
    return result;
  } catch (error) {
    try {
      await promisify(connection.rollback).call(connection);
    } catch (rollbackError) {
      connection.destroy();
    }
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = { query, transaction };
