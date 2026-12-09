ALTER TABLE IF EXISTS farm_invitations
  ALTER COLUMN invitee_email DROP NOT NULL;

ALTER TABLE IF EXISTS farm_invitations
  ADD COLUMN IF NOT EXISTS invitee_mobile VARCHAR(20),
  ADD COLUMN IF NOT EXISTS invitee_name VARCHAR(100),
  ADD COLUMN IF NOT EXISTS chunk_access_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE IF EXISTS farm_members
  ADD COLUMN IF NOT EXISTS chunk_access_enabled BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS farm_invitations_pending_mobile_unique_idx
  ON farm_invitations (farm_id, invitee_mobile)
  WHERE status = 'PENDING' AND invitee_mobile IS NOT NULL;

CREATE TABLE IF NOT EXISTS farm_invitation_chunks (
  invitation_id INT NOT NULL REFERENCES farm_invitations(id) ON DELETE CASCADE,
  chunk_id INT NOT NULL REFERENCES plots(id) ON DELETE CASCADE,
  PRIMARY KEY (invitation_id, chunk_id)
);

CREATE TABLE IF NOT EXISTS farm_member_chunks (
  farm_id INT NOT NULL,
  user_id INT NOT NULL,
  chunk_id INT NOT NULL REFERENCES plots(id) ON DELETE CASCADE,
  PRIMARY KEY (farm_id, user_id, chunk_id),
  FOREIGN KEY (farm_id, user_id)
    REFERENCES farm_members(farm_id, user_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS farm_member_chunks_chunk_idx
  ON farm_member_chunks (farm_id, chunk_id);
