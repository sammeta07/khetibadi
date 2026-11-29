export interface Farm {
  id: string;
  owner_id?: string;
  farm_name: string;
  location: string | null;
  total_area?: number | null;
}

export interface FarmOption extends Farm {
  role: 'Owner' | 'Leader' | 'Worker';
}

export interface AppUser {
  id: string;
  name: string;
  mobile: string;
  email: string | null;
  ownedFarms: Farm[];
  managedFarms: Farm[];
  workerFarms: Farm[];
  farmMemberships: FarmMembership[];
}

export interface FarmMembership {
  farm: Farm;
  role: 'OWNER' | 'LEADER' | 'WORKER';
}

export interface Plot {
  id: string;
  farm_id: string;
  plot_code: string;
  is_active: boolean;
}

export interface Fertilizer {
  id: string;
  farm_id: string;
  name: string;
  default_unit: string;
  is_active: boolean;
}

export interface FarmWorker {
  id: string;
  name: string;
  mobile: string;
  is_active: boolean;
}

export interface FarmMasterData {
  farm: Farm;
  plots: Plot[];
  fertilizers: Fertilizer[];
  workers: FarmWorker[];
}

export interface ReportRow {
  id: string;
  entry_date: string;
  plot_code: string;
  fertilizer_name: string | null;
  quantity: number;
  unit: string;
  notes: string | null;
  entered_by: string;
}
