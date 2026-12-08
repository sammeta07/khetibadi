import { requireFarmSupervisorOrOwner } from '../../authorization/guards.js';
import { pool } from '../../config/db.js';
import { fail } from '../shared/errors.js';
import { isValidDate, normalizeMobile, positiveId, requiredText } from '../shared/validation.js';
import { normalizeText } from '../../utils/sanitize.js';

const paymentCycles = new Set(['WEEKLY', 'MONTHLY']);
const roleTags = new Set(['Harvesting', 'Spraying', 'Plucking', 'General']);
const attendanceStatuses = new Set(['PRESENT', 'HALF_DAY', 'ABSENT']);
const paymentTypes = new Set(['ADVANCE', 'SETTLEMENT']);
const paymentModes = new Set(['CASH', 'UPI']);
const workerIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validWorkerId(value) {
  if (typeof value !== 'string' || !workerIdPattern.test(value)) {
    throw fail('Worker ID is invalid.');
  }
  return value;
}

function optionalText(value, label, maxLength) {
  if (value == null || (typeof value === 'string' && value.trim() === '')) {
    return null;
  }
  return requiredText(normalizeText(value), label, maxLength);
}

function validDate(value, label = 'Date') {
  if (!isValidDate(value)) {
    throw fail(`${label} must be a valid YYYY-MM-DD date.`);
  }
  return value;
}

function validMonth(value) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(value) ||
    value.startsWith('0000-')
  ) {
    throw fail('Month must be a valid YYYY-MM value.');
  }
  return value;
}

function validAmount(value, label, allowZero = false) {
  const amount = Number(value);
  if (
    !Number.isFinite(amount) ||
    amount < (allowZero ? 0 : 0.01) ||
    amount > 99999999.99 ||
    Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-8
  ) {
    throw fail(`${label} must be ${allowZero ? 'non-negative' : 'greater than zero'} with at most two decimal places.`);
  }
  return amount;
}

function mapWorkerInput(input) {
  const paymentCycle = input.paymentCycle ?? 'WEEKLY';
  if (!paymentCycles.has(paymentCycle)) {
    throw fail('Payment cycle must be WEEKLY or MONTHLY.');
  }
  if (input.roleTag != null && !roleTags.has(input.roleTag)) {
    throw fail('Work type must be Harvesting, Spraying, Plucking, or General.');
  }
  const mobile = optionalText(input.mobile, 'Mobile', 20);
  return {
    name: requiredText(normalizeText(input.name), 'Worker name', 100),
    mobile: mobile === null ? null : normalizeMobile(mobile),
    roleTag: input.roleTag ?? null,
    paymentCycle,
    dailyWage: validAmount(input.dailyWage, 'Daily wage'),
  };
}

function dateInput(value) {
  return `TO_CHAR(${value}, 'YYYY-MM-DD')`;
}

const workerColumns = `
  id, farm_id AS "farmId", name, mobile, role_tag AS "roleTag",
  payment_cycle AS "paymentCycle", daily_wage::float8 AS "dailyWage",
  is_active AS "isActive", created_at::text AS "createdAt"
`;

const attendanceColumns = `
  id, farm_id AS "farmId", worker_id AS "workerId",
  ${dateInput('date')} AS date, status, wage_earned::float8 AS "wageEarned",
  applied_daily_rate::float8 AS "appliedDailyRate", note
`;

export const workersResolvers = {
  Query: {
    farmWorkers: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const result = await pool.query(
        `SELECT ${workerColumns}
         FROM farm_workers
        WHERE farm_id = $1::integer
         ORDER BY is_active DESC, LOWER(name), id`,
        [id],
      );
      return result.rows;
    },

    workerAttendance: async (_, { farmId, date }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const selectedDate = validDate(date);
      requireFarmSupervisorOrOwner(context, id);
      const result = await pool.query(
        `SELECT ${attendanceColumns}
         FROM worker_attendance
        WHERE farm_id = $1::integer AND date = $2::date
         ORDER BY worker_id`,
        [id, selectedDate],
      );
      return result.rows;
    },

    workerAttendanceMonth: async (_, { farmId, month }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const selectedMonth = validMonth(month);
      requireFarmSupervisorOrOwner(context, id);
      const result = await pool.query(
        `SELECT id, worker_id AS "workerId", ${dateInput('date')} AS date,
                status, wage_earned::float8 AS "wageEarned",
                applied_daily_rate::float8 AS "appliedDailyRate"
         FROM worker_attendance
         WHERE farm_id = $1::integer
           AND date >= ($2::text || '-01')::date
           AND date < (($2::text || '-01')::date + INTERVAL '1 month')
         ORDER BY date, worker_id`,
        [id, selectedMonth],
      );
      return result.rows;
    },

    workerAttendanceRange: async (_, { farmId, fromDate, toDate }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const startDate = validDate(fromDate, 'From date');
      const endDate = validDate(toDate, 'To date');
      requireFarmSupervisorOrOwner(context, id);
      if (startDate > endDate) {
        throw fail('From date must be on or before to date.');
      }
      const result = await pool.query(
        `SELECT id, worker_id AS "workerId", ${dateInput('date')} AS date,
                status, wage_earned::float8 AS "wageEarned",
                applied_daily_rate::float8 AS "appliedDailyRate"
         FROM worker_attendance
         WHERE farm_id = $1::integer
           AND date >= $2::date AND date <= $3::date
         ORDER BY date, worker_id`,
        [id, startDate, endDate],
      );
      return result.rows;
    },

    workerLedger: async (_, { farmId, cycleFilter = 'ALL' }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      if (!['ALL', 'WEEKLY', 'MONTHLY'].includes(cycleFilter)) {
        throw fail('Cycle filter must be ALL, WEEKLY, or MONTHLY.');
      }
      const result = await pool.query(
        `SELECT fw.id AS "workerId", fw.name, fw.mobile, fw.role_tag AS "roleTag",
                fw.payment_cycle AS "paymentCycle",
                COALESCE(attendance.earned, 0)::float8 AS earned,
                COALESCE(payments.paid, 0)::float8 AS paid,
                GREATEST(COALESCE(attendance.earned, 0) - COALESCE(payments.paid, 0), 0)::float8 AS due
         FROM farm_workers fw
         LEFT JOIN LATERAL (
           SELECT SUM(wa.wage_earned) AS earned
           FROM worker_attendance wa
           WHERE wa.farm_id = fw.farm_id AND wa.worker_id = fw.id
             AND wa.date >= CASE fw.payment_cycle
               WHEN 'WEEKLY' THEN DATE_TRUNC('week', CURRENT_DATE)::date
               ELSE DATE_TRUNC('month', CURRENT_DATE)::date
             END
         ) attendance ON TRUE
         LEFT JOIN LATERAL (
           SELECT SUM(wp.amount) AS paid
           FROM worker_payments wp
           WHERE wp.farm_id = fw.farm_id AND wp.worker_id = fw.id
             AND wp.date >= CASE fw.payment_cycle
               WHEN 'WEEKLY' THEN DATE_TRUNC('week', CURRENT_DATE)::date
               ELSE DATE_TRUNC('month', CURRENT_DATE)::date
             END
         ) payments ON TRUE
         WHERE fw.farm_id = $1::integer
           AND ($2::text = 'ALL' OR fw.payment_cycle::text = $2::text)
         ORDER BY fw.is_active DESC, LOWER(fw.name), fw.id`,
        [id, cycleFilter],
      );
      return result.rows;
    },

    workerActivityExists: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const result = await pool.query(
        `SELECT EXISTS (
           SELECT 1 FROM worker_attendance WHERE farm_id = $1::integer
           UNION ALL
           SELECT 1 FROM worker_payments WHERE farm_id = $1::integer
         ) AS "hasActivity"`,
        [id],
      );
      return result.rows[0].hasActivity;
    },
  },

  Mutation: {
    upsertFarmWorker: async (_, { farmId, input }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const values = mapWorkerInput(input);
      if (input.id == null) {
        const inserted = await pool.query(
          `INSERT INTO farm_workers (farm_id, name, mobile, role_tag, payment_cycle, daily_wage)
           VALUES ($1::integer, $2::varchar(100), $3::varchar(20), $4::varchar(20),
                   $5::varchar(10), $6::numeric(10, 2))
           RETURNING ${workerColumns}`,
          [id, values.name, values.mobile, values.roleTag, values.paymentCycle, values.dailyWage],
        );
        return inserted.rows[0];
      }

      const workerId = validWorkerId(input.id);
      const updated = await pool.query(
        `UPDATE farm_workers
        SET name = $3::varchar(100), mobile = $4::varchar(20), role_tag = $5::varchar(20),
            payment_cycle = $6::varchar(10), daily_wage = $7::numeric(10, 2)
        WHERE farm_id = $1::integer AND id = $2::uuid
         RETURNING ${workerColumns}`,
        [id, workerId, values.name, values.mobile, values.roleTag, values.paymentCycle, values.dailyWage],
      );
      if (!updated.rows[0]) {
        throw fail('Worker was not found for this farm.', 'NOT_FOUND');
      }
      return updated.rows[0];
    },

    toggleFarmWorkerActive: async (_, { farmId, workerId, isActive }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const worker = validWorkerId(workerId);
      const result = await pool.query(
        `UPDATE farm_workers
        SET is_active = $3::boolean
        WHERE farm_id = $1::integer AND id = $2::uuid
         RETURNING ${workerColumns}`,
        [id, worker, isActive],
      );
      if (!result.rows[0]) {
        throw fail('Worker was not found for this farm.', 'NOT_FOUND');
      }
      return result.rows[0];
    },

    markWorkerAttendance: async (_, { farmId, workerId, date, status, dailyWage, note }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const worker = validWorkerId(workerId);
      const selectedDate = validDate(date);
      if (!attendanceStatuses.has(status)) {
        throw fail('Attendance status must be PRESENT, HALF_DAY, or ABSENT.');
      }
      const appliedDailyRate = dailyWage == null
        ? null
        : validAmount(dailyWage, 'Daily wage', true);
      const normalizedNote = optionalText(note, 'Attendance note', 500);
      const result = await pool.query(
        `INSERT INTO worker_attendance (
           farm_id, worker_id, date, status, wage_earned, note, applied_daily_rate
         )
         SELECT $1::integer, fw.id, $3::date, $4::varchar(10),
                CASE $4::varchar(10)
                                     WHEN 'PRESENT' THEN COALESCE($5::numeric(10, 2), fw.daily_wage)
                                     WHEN 'HALF_DAY' THEN COALESCE($5::numeric(10, 2), fw.daily_wage) / 2
                                     ELSE 0::numeric END,
                $6::varchar(500),
                COALESCE($5::numeric(10, 2), fw.daily_wage)
         FROM farm_workers fw
         WHERE fw.farm_id = $1::integer AND fw.id = $2::uuid
         ON CONFLICT (farm_id, worker_id, date)
         DO UPDATE SET status = EXCLUDED.status,
                       wage_earned = EXCLUDED.wage_earned,
                       note = EXCLUDED.note,
                       applied_daily_rate = EXCLUDED.applied_daily_rate
         RETURNING ${attendanceColumns}`,
        [id, worker, selectedDate, status, appliedDailyRate, normalizedNote],
      );
      if (!result.rows[0]) {
        throw fail('Worker was not found for this farm.', 'NOT_FOUND');
      }
      return result.rows[0];
    },

    markAllWorkersPresent: async (_, { farmId, date }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const selectedDate = validDate(date);
      const result = await pool.query(
        `INSERT INTO worker_attendance (
           farm_id, worker_id, date, status, wage_earned, applied_daily_rate
         )
         SELECT fw.farm_id, fw.id, $2::date, 'PRESENT'::varchar(10),
                fw.daily_wage, fw.daily_wage
         FROM farm_workers fw
         WHERE fw.farm_id = $1::integer AND fw.is_active = TRUE
         ON CONFLICT (farm_id, worker_id, date)
         DO UPDATE SET status = EXCLUDED.status,
                       wage_earned = EXCLUDED.wage_earned,
                       applied_daily_rate = EXCLUDED.applied_daily_rate,
                       note = NULL
         RETURNING ${attendanceColumns}`,
        [id, selectedDate],
      );
      return result.rows;
    },

    recordWorkerPayment: async (_, { farmId, workerId, date, amount, paymentType, paymentMode, note }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmSupervisorOrOwner(context, id);
      const worker = validWorkerId(workerId);
      const selectedDate = validDate(date);
      const paymentAmount = validAmount(amount, 'Payment amount');
      if (!paymentTypes.has(paymentType)) {
        throw fail('Payment type must be ADVANCE or SETTLEMENT.');
      }
      if (!paymentModes.has(paymentMode)) {
        throw fail('Payment mode must be CASH or UPI.');
      }
      const normalizedNote = optionalText(note, 'Payment note', 500);
      const result = await pool.query(
        `INSERT INTO worker_payments (farm_id, worker_id, date, amount, payment_type, payment_mode, note)
         SELECT $1::integer, fw.id, $3::date, $4::numeric(10, 2),
                $5::varchar(10), $6::varchar(4), $7::varchar(500)
         FROM farm_workers fw
         WHERE fw.farm_id = $1::integer AND fw.id = $2::uuid
         RETURNING id, farm_id AS "farmId", worker_id AS "workerId",
                   ${dateInput('date')} AS date, amount::float8 AS amount,
                   payment_type AS "paymentType", payment_mode AS "paymentMode", note`,
        [id, worker, selectedDate, paymentAmount, paymentType, paymentMode, normalizedNote],
      );
      if (!result.rows[0]) {
        throw fail('Worker was not found for this farm.', 'NOT_FOUND');
      }
      return result.rows[0];
    },
  },
};
