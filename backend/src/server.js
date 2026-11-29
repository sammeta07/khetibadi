import Fastify from 'fastify';
import cors from '@fastify/cors';
import mercurius from 'mercurius';
import { pool } from './db.js';

const app = Fastify({ logger: true });
await app.register(cors, { origin: '*' });

const schema = `
  type Plot {
    id: ID!
    plot_code: String!
  }

  type Fertilizer {
    id: ID!
    name: String!
    default_unit: String!
  }

  type MasterData {
    farm_id: ID
    farm_name: String
    plots: [Plot!]!
    fertilizers: [Fertilizer!]!
  }

  type ReportRow {
    id: ID!
    entry_date: String!
    plot_code: String!
    fertilizer_name: String
    quantity: Float
    unit: String
  }

  input FertilizerEntryInput {
    fertilizer_id: ID
    quantity: Float
    unit: String
  }

  type Query {
    getMasterData(userId: ID!): MasterData!
    getReport(userId: ID!, fromDate: String!, toDate: String!): [ReportRow!]!
  }

  type Mutation {
    setupMaster(
      userId: ID!
      farmName: String!
      plotCodes: [String!]!
      fertilizers: [String!]!
    ): Boolean!

    saveDailyEntries(
      userId: ID!
      entryDate: String!
      plotIds: [ID!]!
      items: [FertilizerEntryInput!]!
    ): Boolean!
  }
`;

const resolvers = {
  Query: {
    getMasterData: async (_, { userId }) => {
      const farmRes = await pool.query('SELECT id, farm_name FROM farms WHERE user_id = $1 LIMIT 1', [userId]);
      const farm = farmRes.rows[0] || null;
      const plotsRes = farm
        ? await pool.query('SELECT id, plot_code FROM plots WHERE farm_id = $1 ORDER BY id', [farm.id])
        : { rows: [] };
      const fertRes = await pool.query('SELECT id, name, default_unit FROM fertilizers WHERE user_id = $1 ORDER BY id', [userId]);

      return {
        farm_id: farm?.id || null,
        farm_name: farm?.farm_name || null,
        plots: plotsRes.rows,
        fertilizers: fertRes.rows
      };
    },
    getReport: async (_, { userId, fromDate, toDate }) => {
      const res = await pool.query(
        `SELECT d.id, TO_CHAR(d.entry_date, 'YYYY-MM-DD') as entry_date,
                p.plot_code, f.name as fertilizer_name, d.quantity, d.unit
         FROM daily_entries d
         JOIN plots p ON d.plot_id = p.id
         LEFT JOIN fertilizers f ON d.fertilizer_id = f.id
         WHERE d.user_id = $1 AND d.entry_date BETWEEN $2 AND $3
         ORDER BY d.entry_date DESC, p.id ASC`,
        [userId, fromDate, toDate]
      );
      return res.rows;
    }
  },
  Mutation: {
    setupMaster: async (_, { userId, farmName, plotCodes, fertilizers }) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        let farmRes = await client.query('SELECT id FROM farms WHERE user_id = $1 LIMIT 1', [userId]);
        let farmId = farmRes.rows[0]?.id;
        if (!farmId) {
          const ins = await client.query('INSERT INTO farms (user_id, farm_name) VALUES ($1, $2) RETURNING id', [userId, farmName]);
          farmId = ins.rows[0].id;
        }
        for (const code of plotCodes) {
          if (code.trim()) {
            await client.query(
              'INSERT INTO plots (farm_id, plot_code) VALUES ($1, $2) ON CONFLICT DO NOTHING',
              [farmId, code.trim().toUpperCase()]
            );
          }
        }
        for (const fert of fertilizers) {
          if (fert.trim()) {
            await client.query(
              'INSERT INTO fertilizers (user_id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING',
              [userId, fert.trim()]
            );
          }
        }
        await client.query('COMMIT');
        return true;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
    saveDailyEntries: async (_, { userId, entryDate, plotIds, items }) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const plotId of plotIds) {
          if (items.length === 0) {
            await client.query(
              'INSERT INTO daily_entries (user_id, entry_date, plot_id, fertilizer_id, quantity) VALUES ($1, $2, $3, NULL, 0)',
              [userId, entryDate, plotId]
            );
          } else {
            for (const item of items) {
              await client.query(
                'INSERT INTO daily_entries (user_id, entry_date, plot_id, fertilizer_id, quantity, unit) VALUES ($1, $2, $3, $4, $5, $6)',
                [userId, entryDate, plotId, item.fertilizer_id, item.quantity || 0, item.unit || 'kg']
              );
            }
          }
        }
        await client.query('COMMIT');
        return true;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    }
  }
};

await app.register(mercurius, { schema, resolvers, graphiql: true });

app.listen({ port: Number(process.env.PORT) || 4000, host: '0.0.0.0' });
