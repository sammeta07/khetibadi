import { pool } from '../../../config/db.js';
import {
  requireAuth,
  requireFarmSupervisorOrOwner,
  requireFarmMember,
  requireFarmOwner,
} from '../../../authorization/guards.js';
import { withTransaction } from '../../shared/transaction.js';
import { fail } from '../../shared/errors.js';
import { normalizeEmail, normalizeMobile, positiveId, requiredText } from '../../shared/validation.js';
import { normalizeLower, normalizeText } from '../../../utils/sanitize.js';
import { createInvitationToken, invitationTokenMatches } from './invitation-token.js';

const invitationSelect = `
  SELECT i.id, i.farm_id, f.farm_name, f.location,
         owner.name AS owner_name, owner.email AS owner_email,
         owner.mobile AS owner_mobile, inviter.name AS invited_by_name,
         i.invitee_email, i.invitee_mobile,
         COALESCE(i.invitee_name, invitee.name) AS invitee_name,
         COALESCE((
           SELECT json_agg(
             json_build_object('id', p.id, 'chunk_code', p.chunk_code, 'area_size', p.area_size)
             ORDER BY p.chunk_code
           )
           FROM farm_invitation_chunks fic
           JOIN plots p ON p.id = fic.chunk_id
           WHERE fic.invitation_id = i.id
         ), '[]'::json) AS assigned_chunks,
         i.role, i.status,
         i.created_at::text AS created_at, i.responded_at::text AS responded_at
  FROM farm_invitations i
  JOIN farms f ON f.id = i.farm_id
  JOIN users owner ON owner.id = f.owner_id
  JOIN users inviter ON inviter.id = i.invited_by
  LEFT JOIN users invitee ON (
    (i.invitee_email IS NOT NULL AND LOWER(TRIM(invitee.email)) = LOWER(TRIM(i.invitee_email)))
    OR (i.invitee_mobile IS NOT NULL AND invitee.mobile = i.invitee_mobile)
  )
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
  const mobile = user.mobile ? normalizeMobile(user.mobile) : null;
  if (!user.email && !mobile) {
    return [];
  }
  const result = await pool.query(
    `${invitationSelect}
     WHERE (
         (i.invitee_email IS NOT NULL AND LOWER(TRIM(i.invitee_email)) = LOWER(TRIM($1)))
         OR (i.invitee_mobile IS NOT NULL AND i.invitee_mobile = $2)
       )
       AND i.status = 'PENDING'
     ORDER BY i.created_at DESC, i.id DESC`,
    [user.email, mobile],
  );
  return result.rows;
}

async function loadMyReceivedInvitations(context) {
  const user = requireAuth(context);
  const mobile = user.mobile ? normalizeMobile(user.mobile) : null;
  if (!user.email && !mobile) {
    return [];
  }
  const result = await pool.query(
    `${invitationSelect}
     WHERE (
         (i.invitee_email IS NOT NULL AND LOWER(TRIM(i.invitee_email)) = LOWER(TRIM($1)))
         OR (i.invitee_mobile IS NOT NULL AND i.invitee_mobile = $2)
       )
       AND i.status IN ('PENDING', 'ACCEPTED', 'REJECTED')
     ORDER BY CASE WHEN i.status = 'PENDING' THEN 0 ELSE 1 END,
              COALESCE(i.responded_at, i.created_at) DESC,
              i.created_at DESC, i.id DESC`,
    [user.email, mobile],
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
    inviteFarmMember: async (_, { farmId, email, mobile, name, chunkIds, role }, context) => {
      const id = positiveId(farmId, 'Farm ID');
      const inviter = requireAuth(context);
      assertCanInvite(context, id, role);
      const inviteeEmail = normalizeEmail(normalizeLower(email));
      const inviteeMobile = mobile ? normalizeMobile(mobile) : null;
      if (!inviteeEmail && !inviteeMobile) {
        throw fail('Enter an email address or mobile number for the supervisor.');
      }
      if (inviteeEmail && inviteeMobile) {
        throw fail('Use either an email address or a mobile number, not both.');
      }
      const inviteeName = name == null || !String(name).trim()
        ? null
        : requiredText(normalizeText(name), 'Supervisor name', 100);
      const assignedChunkIds = [...new Set(
        (Array.isArray(chunkIds) ? chunkIds : []).map((chunkId) => positiveId(chunkId, 'Chunk ID')),
      )];
      if (role === 'SUPERVISOR' && assignedChunkIds.length === 0) {
        throw fail('Select at least one active chunk for the supervisor.');
      }
      if (
        (inviteeEmail && inviter.email?.trim().toLowerCase() === inviteeEmail) ||
        (inviteeMobile && inviter.mobile && normalizeMobile(inviter.mobile) === inviteeMobile)
      ) {
        throw fail('You cannot invite yourself to your own farm.');
      }

      if (assignedChunkIds.length) {
        const chunks = await pool.query(
          `SELECT id
           FROM plots
           WHERE farm_id = $1 AND is_active = TRUE AND is_disabled = FALSE
             AND id = ANY($2::int[])`,
          [id, assignedChunkIds],
        );
        if (chunks.rowCount !== assignedChunkIds.length) {
          throw fail('One or more selected chunks are unavailable for this farm.');
        }
      }

      const existingMember = await pool.query(
        `SELECT fm.id
         FROM farm_members fm
         JOIN users u ON u.id = fm.user_id
         WHERE fm.farm_id = $1 AND fm.is_active = TRUE
           AND (
             ($2::text IS NOT NULL AND LOWER(u.email) = LOWER($2))
             OR ($3::text IS NOT NULL AND u.mobile = $3)
           )`,
        [id, inviteeEmail, inviteeMobile],
      );
      if (existingMember.rowCount > 0) {
        throw fail('This account is already an active member of the farm.', 'CONFLICT');
      }

      const { token, tokenHash } = createInvitationToken();
      try {
        const invitationId = await withTransaction(async (client) => {
          const inserted = await client.query(
            `INSERT INTO farm_invitations
               (farm_id, invited_by, invitee_email, invitee_mobile, invitee_name,
                role, chunk_access_enabled, token)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING id`,
            [
              id,
              inviter.id,
              inviteeEmail,
              inviteeMobile,
              inviteeName,
              role,
              role === 'SUPERVISOR' && assignedChunkIds.length > 0,
              tokenHash,
            ],
          );
          const newId = inserted.rows[0].id;
          if (assignedChunkIds.length) {
            await client.query(
              `INSERT INTO farm_invitation_chunks (invitation_id, chunk_id)
               SELECT $1, chunk_id FROM UNNEST($2::int[]) AS chunk_id`,
              [newId, assignedChunkIds],
            );
          }
          return newId;
        });
        const invitation = await loadInvitation(invitationId);
        return { ...invitation, token };
      } catch (error) {
        if (error.code === '23505') {
          throw fail('A pending invitation already exists for this contact and farm.', 'CONFLICT');
        }
        throw error;
      }
    },

    respondToFarmInvitation: async (_, { invitationId, token, accept }, context) => {
      const user = requireAuth(context);
      const id = positiveId(invitationId, 'Invitation ID');
      const userMobile = user.mobile ? normalizeMobile(user.mobile) : null;
      if (!user.email && !userMobile) {
        throw fail('An account email or mobile number is required to accept farm invitations.', 'FORBIDDEN');
      }

      await withTransaction(async (client) => {
        const result = await client.query(
          `SELECT i.id, i.farm_id, i.invitee_email, i.invitee_mobile,
                  i.role, i.status, i.token, i.chunk_access_enabled, f.owner_id
           FROM farm_invitations i
           JOIN farms f ON f.id = i.farm_id
           WHERE i.id = $1
             AND (
               (i.invitee_email IS NOT NULL AND LOWER(TRIM(i.invitee_email)) = LOWER(TRIM($2)))
               OR (i.invitee_mobile IS NOT NULL AND i.invitee_mobile = $3)
             )
           FOR UPDATE OF i`,
          [id, user.email, userMobile],
        );
        const invitation = result.rows[0];
        if (
          !invitation ||
          invitation.status !== 'PENDING' ||
          (token != null && !invitationTokenMatches(token, invitation.token))
        ) {
          throw fail('Pending invitation was not found for this account.', 'NOT_FOUND');
        }
        if (Number(invitation.owner_id) === Number(user.id)) {
          throw fail('A farm owner cannot accept a membership invitation to their own farm.');
        }

        if (accept) {
          const chunkAccessEnabled = Boolean(invitation.chunk_access_enabled);
          const membership = await client.query(
            `INSERT INTO farm_members
               (farm_id, user_id, role, invited_by, is_active, chunk_access_enabled)
             SELECT $1, $2, $3, i.invited_by, TRUE, $5
             FROM farm_invitations i
             WHERE i.id = $4
             ON CONFLICT (farm_id, user_id)
             DO UPDATE SET role = EXCLUDED.role, invited_by = EXCLUDED.invited_by,
                           joined_at = CURRENT_TIMESTAMP, is_active = TRUE,
                           chunk_access_enabled = EXCLUDED.chunk_access_enabled
             WHERE farm_members.role <> 'OWNER'`,
            [invitation.farm_id, user.id, invitation.role, id, chunkAccessEnabled],
          );
          if (membership.rowCount === 0) {
            throw fail('This invitation conflicts with an existing farm owner membership.', 'CONFLICT');
          }
          await client.query(
            'DELETE FROM farm_member_chunks WHERE farm_id = $1 AND user_id = $2',
            [invitation.farm_id, user.id],
          );
          await client.query(
            `INSERT INTO farm_member_chunks (farm_id, user_id, chunk_id)
             SELECT $1, $2, chunk_id
             FROM farm_invitation_chunks
             WHERE invitation_id = $3`,
            [invitation.farm_id, user.id, id],
          );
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
