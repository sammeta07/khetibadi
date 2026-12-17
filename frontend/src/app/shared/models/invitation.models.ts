export interface FarmInvitation {
  id: string;
  farm_id: string;
  farm_name: string;
  location: string | null;
  owner_name: string;
  owner_email: string | null;
  owner_mobile: string | null;
  invited_by_name: string;
  invitee_email: string | null;
  invitee_mobile: string | null;
  invitee_name: string | null;
  assigned_chunks: Array<{
    id: string;
    chunk_code: string;
    area_size: number | null;
  }>;
  role: 'SUPERVISOR' | 'WORKER';
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
  created_at: string;
  responded_at: string | null;
  token: string | null;
}
