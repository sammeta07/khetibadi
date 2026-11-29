import { pool } from '../../config/db.js';

export async function withTransaction(operation) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('Failed to roll back database transaction.', rollbackError);
    }
    throw error;
  } finally {
    client.release();
  }
}
