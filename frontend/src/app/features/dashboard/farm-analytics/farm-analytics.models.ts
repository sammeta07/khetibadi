export interface FarmAnalyticsMember {
  user_id: string;
  name: string;
  role: 'OWNER' | 'SUPERVISOR' | 'WORKER';
  is_active: boolean;
}
