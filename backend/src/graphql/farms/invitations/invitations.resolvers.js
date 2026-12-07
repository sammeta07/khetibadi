import { pool } from '../../../config/db.js';
import {
  requireAuth,
  requireFarmSupervisorOrOwner,
  requireFarmMember,
  requireFarmOwner,
} from '../../../authorization/guards.js';
import { withTransaction } from '../../shared/transaction.js';
import { fail } from '../../shared/errors.js';
import { normalizeEmail, positiveId } from '../../shared/validation.js';
import { normalizeLower } from '../../../utils/sanitize.js';
import { createInvitationToken, invitationTokenMatches } from './invitation-token.js';

const invitationSelect = `
  SELECT i.id, i.farm_id, f.farm_name, f.location,
         owner.name AS owner_name, owner.email AS owner_email,
         owner.mobile AS owner_mobile, inviter.name AS invited_by_name,
         i.invitee_email, invitee.name AS invitee_name, i.role, i.status,
         i.created_at::text AS created_at, i.responded_at::text AS responded_at
  FROM farm_invitations i
  JOIN farms f ON f.id = i.farm_id
  JOIN users owner ON owner.id = f.owner_id
  JOIN users inviter ON inviter.id = i.invited_by
  LEFT JOIN users invitee ON LOWER(TRIM(invitee.email)) = LOWER(TRIM(i.invitee_email))
`;

function assertCanInvite(context, farmId, role) {
  if (role === 'SUPERVISOR') {
    requireFarmOwner(context, farmId);
  } else {
    requireFarmSupervisorOrOwner(context, farmId);
  }
}

async function loadInvitation(id) {
  const result = await pool.query(`${invitationSelect} WHERE i.id = $1`, [id]);
  return result.rows[0] ?? null;
}

async function loadMyPendingInvitations(context) {
  const user = requireAuth(context);
  if (!user.email) {
    return [];
  }
  const result = await pool.query(
    `${invitationSelect}
     WHERE LOWER(TRIM(i.invitee_email)) = LOWER(TRIM($1))
       AND i.status = 'PENDING'
     ORDER BY i.created_at DESC, i.id DESC`,
    [user.email],
  );
  return result.rows;
}

async function loadMyReceivedInvitations(context) {
  const user = requireAuth(context);
  if (!user.email) {
    return [];
  }
  const result = await pool.query(
    `${invitationSelect}
     WHERE LOWER(TRIM(i.invitee_email)) = LOWER(TRIM($1))
       AND i.status IN ('PENDING', 'ACCEPTED', 'REJECTED')
     ORDER BY CASE WHEN i.status = 'PENDING' THEN 0 ELSE 1 END,
              COALESCE(i.responded_at, i.created_at) DESC,
              i.created_at DESC, i.id DESC`,
    [user.email],
  );
  return result.rows;
}

export const invitationResolvers = {
  Query: {
    myFarmInvitations: async (_, __, context) => loadMyPendingInvitations(context),
    myPendingInvitations: async (_, __, context) => loadMyPendingInvitations(context),
    myReceivedInvitations: async (_, __, context) => loadMyReceivedInvitations(context),

    mySentInvitations: async (_, __, context) => {
      const user = requireAuth(context);
      const result = await pool.query(
        `${invitationSelect}
         WHERE f.owner_id = $1 AND i.invited_by = $1
         ORDER BY i.created_at DESC, i.id DESC`,
        [user.id],
      );
      return result.rows;
    },

    farmInvitations: async (_, { farmId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      requireFarmOwner(context, id);
      const result = await pool.query(
        `${invitationSelect}
         WHERE i.farm_id = $1
         ORDER BY i.created_at DESC, i.id DESC`,
        [id],
      );
      return result.rows;
    },
  },

  Mutation: {
    inviteFarmMember: async (_, { farmId, email, role }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const inviter = requireAuth(context);
      assertCanInvite(context, id, role);
      const inviteeEmail = normalizeEmail(normalizeLower(email));
      if (!inviteeEmail) {
        throw fail('Invitee email is required.');
      }
      if (inviter.email?.toLowerCase() === inviteeEmail) {
        throw fail('You cannot invite yourself to your own farm.');
      }

      const existingMember = await pool.query(
        `SELECT fm.id
         FROM farm_members fm
         JOIN users u ON u.id = fm.user_id
         WHERE fm.farm_id = $1 AND LOWER(u.email) = LOWER($2) AND fm.is_active = TRUE`,
        [id, inviteeEmail],
      );
      if (existingMember.rowCount > 0) {
        throw fail('This account is already an active member of the farm.', 'CONFLICT');
      }

      let invitationId;
      const { token, tokenHash } = createInvitationToken();
      try {
        const inserted = await pool.query(
          `INSERT INTO farm_invitations
             (farm_id, invited_by, invitee_email, role, token)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [id, inviter.id, inviteeEmail, role, tokenHash],
        );
        invitationId = inserted.rows[0].id;
      } catch (error) {
        if (error.code === '23505') {
          throw fail('A pending invitation already exists for this email and farm.', 'CONFLICT');
        }
        throw error;
      }
      const invitation = await loadInvitation(invitationId);
      return { ...invitation, token };
    },

    respondToFarmInvitation: async (_, { invitationId, token, accept }, context) => {
      const user = requireAuth(context);
      const id = positiveId(invitationId, 'Invitation ID');
      if (!user.email) {
        throw fail('An account email is required to accept farm invitations.', 'FORBIDDEN');
      }

      await withTransaction(async (client) => {
        const result = await client.query(
          `SELECT i.id, i.farm_id, i.invitee_email, i.role, i.status, i.token, f.owner_id
           FROM farm_invitations i
           JOIN farms f ON f.id = i.farm_id
           WHERE i.id = $1
             AND LOWER(TRIM(i.invitee_email)) = LOWER(TRIM($2))
           FOR UPDATE OF i`,
          [id, user.email],
        );
        const invitation = result.rows[0];
        if (
          !invitation ||
          invitation.status !== 'PENDING' ||
          invitation.invitee_email.trim().toLowerCase() !== user.email.trim().toLowerCase() ||
          (token != null && !invitationTokenMatches(token, invitation.token))
        ) {
          throw fail('Pending invitation was not found for this account.', 'NOT_FOUND');
        }
        if (Number(invitation.owner_id) === Number(user.id)) {
          throw fail('A farm owner cannot accept a membership invitation to their own farm.');
        }

        if (accept) {
          const membership = await client.query(
            `INSERT INTO farm_members (farm_id, user_id, role, invited_by, is_active)
             SELECT $1, $2, $3, i.invited_by, TRUE
             FROM farm_invitations i
             WHERE i.id = $4
             ON CONFLICT (farm_id, user_id)
             DO UPDATE SET role = EXCLUDED.role, invited_by = EXCLUDED.invited_by,
                           joined_at = CURRENT_TIMESTAMP, is_active = TRUE
             WHERE farm_members.role <> 'OWNER'`,
            [invitation.farm_id, user.id, invitation.role, id],
          );
          if (membership.rowCount === 0) {
            throw fail('This invitation conflicts with an existing farm owner membership.', 'CONFLICT');
          }
        }

        const status = accept ? 'ACCEPTED' : 'REJECTED';
        await client.query(
          `UPDATE farm_invitations
           SET status = $2, responded_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [id, status],
        );
      });
      return loadInvitation(id);
    },

    revokeFarmInvitation: async (_, { invitationId }, context) => {
      const id = positiveId(invitationId, 'Invitation ID');
      const result = await pool.query(
        `SELECT farm_id, role, status FROM farm_invitations WHERE id = $1`,
        [id],
      );
      const invitation = result.rows[0];
      if (!invitation || invitation.status !== 'PENDING') {
        throw fail('Pending invitation was not found.', 'NOT_FOUND');
      }
      assertCanInvite(context, Number(invitation.farm_id), invitation.role);
      const updated = await pool.query(
        `UPDATE farm_invitations
         SET status = 'CANCELLED', responded_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND status = 'PENDING'`,
        [id],
      );
      if (updated.rowCount === 0) {
        throw fail('Pending invitation was not found.', 'CONFLICT');
      }
      return true;
    },

    removeFarmMember: async (_, { farmId, userId }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const memberId = positiveId(userId, 'User ID');
      requireFarmMember(context, id);
      const result = await pool.query(
        'SELECT role FROM farm_members WHERE farm_id = $1 AND user_id = $2 AND is_active = TRUE',
        [id, memberId],
      );
      const member = result.rows[0];
      if (!member) {
        throw fail('Active farm member was not found.', 'NOT_FOUND');
      }
      if (member.role === 'OWNER') {
        throw fail('The farm owner cannot be removed from the farm.');
      }
      if (member.role === 'SUPERVISOR') {
        requireFarmOwner(context, id);
      } else {
        requireFarmSupervisorOrOwner(context, id);
      }
      const updated = await pool.query(
        `UPDATE farm_members SET is_active = FALSE
         WHERE farm_id = $1 AND user_id = $2 AND is_active = TRUE`,
        [id, memberId],
      );
      if (updated.rowCount === 0) {
        throw fail('Active farm member was not found.', 'CONFLICT');
      }
      return true;
    },
  },
};
