import { pool } from '../../config/db.js';

export async function loadCurrentUser(user) {
  const [account, owned, managed, workers, memberships] = await Promise.all([
    pool.query(
      'SELECT id, name, mobile, email FROM users WHERE id = $1 AND is_active = TRUE',
      [user.id],
    ),
    pool.query(
      `SELECT id, farm_name, location, total_area::float8 AS total_area
       FROM farms WHERE owner_id = $1 ORDER BY id`,
      [user.id],
    ),
    pool.query(
      `SELECT f.id, f.farm_name, f.location, f.total_area::float8 AS total_area
       FROM farm_members fm
       JOIN farms f ON f.id = fm.farm_id
       WHERE fm.user_id = $1 AND fm.role = 'SUPERVISOR' AND fm.is_active = TRUE
       ORDER BY f.id`,
      [user.id],
    ),
    pool.query(
      `SELECT f.id, f.farm_name, f.location, f.total_area::float8 AS total_area
       FROM farm_members fm
       JOIN farms f ON f.id = fm.farm_id
       WHERE fm.user_id = $1 AND fm.role = 'WORKER' AND fm.is_active = TRUE
       ORDER BY f.id`,
      [user.id],
    ),
    pool.query(
      `SELECT f.id, f.farm_name, f.location, f.total_area::float8 AS total_area, fm.role
       FROM farm_members fm
       JOIN farms f ON f.id = fm.farm_id
       WHERE fm.user_id = $1 AND fm.is_active = TRUE
       ORDER BY f.id`,
      [user.id],
    ),
  ]);
  return {
    ...account.rows[0],
    ownedFarms: owned.rows,
    managedFarms: managed.rows,
    workerFarms: workers.rows,
    farmMemberships: memberships.rows.map((membership) => ({
      role: membership.role,
      farm: {
        id: membership.id,
        farm_name: membership.farm_name,
        location: membership.location,
        total_area: membership.total_area,
      },
    })),
  };
}
