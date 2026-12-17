import { Farm, FarmMasterData } from '../../shared/models/farm.models';
import { AppUser } from '../../shared/models/user.models';
import { FarmWorkerSummary } from '../../shared/models/worker.models';

export interface FertilizerDraft {
  name: string;
  default_unit: string;
}

export interface RegisterFarmInput {
  farmName: string;
  location: string;
  totalArea: number;
}

export interface RegisterFarmResult {
  farm: Farm;
}

export interface RegisterFarmResponse {
  createFarm: Farm;
}

export interface LoginUserResponse {
  me: AppUser;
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
  addWorkerToFarm: FarmWorkerSummary;
}
