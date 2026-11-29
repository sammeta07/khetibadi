import { Farm, FarmMasterData, FarmWorker } from '../../shared/models/domain.models';

export interface FertilizerDraft {
  name: string;
  default_unit: string;
}

export interface RegisterFarmInput {
  farmName: string;
  location: string | null;
  totalArea: number | null;
}

export interface RegisterFarmResult {
  farm: Farm;
}

export interface RegisterFarmResponse {
  createFarm: Farm;
}

export interface LoginUserResponse {
  me: import('../../shared/models/domain.models').AppUser;
}

export interface FarmMasterResponse {
  getFarmMasterData: FarmMasterData;
}

export interface AddWorkerInput {
  farmId: string;
  workerName: string;
  workerMobile: string;
}

export interface FarmWorkerResponse {
  addWorkerToFarm: FarmWorker;
}
