import { pool } from '../../config/db.js';

export async function loadCurrentUser(user, db = pool) {
  const result = await db.query(
    `SELECT f.id, f.owner_id, f.farm_name, f.location,
            f.total_area::float8 AS total_area, fm.role
     FROM farms f
     LEFT JOIN farm_members fm
       ON fm.farm_id = f.id AND fm.user_id = $1 AND fm.is_active = TRUE
     WHERE f.owner_id = $1 OR fm.user_id = $1
     ORDER BY f.id`,
    [user.id],
  );
  const farms = result.rows;
  const toSummary = ({ id, farm_name, location, total_area }) => ({
    id,
    farm_name,
    location,
    total_area,
  });
  return {
    id: user.id,
    name: user.name,
    mobile: user.mobile,
    email: user.email,
    ownedFarms: farms.filter((farm) => Number(farm.owner_id) === Number(user.id)).map(toSummary),
    managedFarms: farms.filter((farm) => farm.role === 'SUPERVISOR').map(toSummary),
    workerFarms: farms.filter((farm) => farm.role === 'WORKER').map(toSummary),
    farmMemberships: farms
      .filter((farm) => farm.role != null)
      .map((farm) => ({ role: farm.role, farm: toSummary(farm) })),
  };
}
