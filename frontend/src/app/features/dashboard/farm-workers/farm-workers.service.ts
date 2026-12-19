import { Injectable, inject } from '@angular/core';
import { GraphqlService } from '../../../core/graphql/graphql.service';

export type WorkerRoleTag = 'Harvesting' | 'Spraying' | 'Plucking' | 'General';
export type WorkerPaymentCycle = 'WEEKLY' | 'MONTHLY';
export type WorkerAttendanceStatus = 'PRESENT' | 'HALF_DAY' | 'ABSENT';
export type WorkerPaymentType = 'ADVANCE' | 'SETTLEMENT';
export type WorkerPaymentMode = 'CASH' | 'UPI';
export type WorkerCycleFilter = 'ALL' | WorkerPaymentCycle;

export interface FarmWorker {
  id: string;
  farmId: string;
  name: string;
  mobile: string | null;
  roleTag: WorkerRoleTag | null;
  paymentCycle: WorkerPaymentCycle;
  dailyWage: number;
  isActive: boolean;
  createdAt: string;
}

export interface WorkerAttendance {
  id: string;
  farmId: string;
  workerId: string;
  date: string;
  status: WorkerAttendanceStatus;
  wageEarned: number;
  appliedDailyRate?: number | null;
  note: string | null;
}

export interface WorkerAttendanceRecord {
  id: string;
  workerId: string;
  date: string;
  status: WorkerAttendanceStatus;
  wageEarned: number;
  appliedDailyRate?: number | null;
}

export interface WorkerLedgerEntry {
  workerId: string;
  name: string;
  mobile: string | null;
  roleTag: WorkerRoleTag | null;
  paymentCycle: WorkerPaymentCycle;
  earned: number;
  paid: number;
  due: number;
}

export interface FarmWorkerInput {
  id?: string;
  name: string;
  mobile: string | null;
  roleTag: WorkerRoleTag | null;
  paymentCycle: WorkerPaymentCycle;
  dailyWage: number;
}

export interface WorkerPaymentInput {
  workerId: string;
  date: string;
  amount: number;
  paymentType: WorkerPaymentType;
  paymentMode: WorkerPaymentMode;
  note: string | null;
}

@Injectable({ providedIn: 'root' })
export class FarmWorkersService {
  private readonly graphql = inject(GraphqlService);

  async getFarmWorkers(farmId: string): Promise<FarmWorker[]> {
    const response = await this.graphql.request<{ farmWorkers: FarmWorker[] }>(`
      query FarmWorkersGetFarmWorkers($farmId: ID!) {
        farmWorkers(farmId: $farmId) {
          id farmId name mobile roleTag paymentCycle dailyWage isActive createdAt
        }
      }
    `, { farmId });
    return response.farmWorkers ?? [];
  }

  async getAttendance(farmId: string, date: string): Promise<WorkerAttendance[]> {
    const response = await this.graphql.request<{ workerAttendance: WorkerAttendance[] }>(`
      query FarmWorkersGetAttendance($farmId: ID!, $date: String!) {
        workerAttendance(farmId: $farmId, date: $date) {
          id farmId workerId date status wageEarned appliedDailyRate note
        }
      }
    `, { farmId, date });
    return response.workerAttendance ?? [];
  }

  async getAttendanceMonth(farmId: string, month: string): Promise<WorkerAttendanceRecord[]> {
    const response = await this.graphql.request<{ workerAttendanceMonth: WorkerAttendanceRecord[] }>(`
      query FarmWorkersGetAttendanceMonth($farmId: ID!, $month: String!) {
        workerAttendanceMonth(farmId: $farmId, month: $month) {
          id workerId date status wageEarned appliedDailyRate
        }
      }
    `, { farmId, month });
    return response.workerAttendanceMonth ?? [];
  }

  async getAttendanceRange(
    farmId: string,
    fromDate: string,
    toDate: string,
  ): Promise<WorkerAttendanceRecord[]> {
    const response = await this.graphql.request<{ workerAttendanceRange: WorkerAttendanceRecord[] }>(`
      query FarmWorkersGetAttendanceRange($farmId: ID!, $fromDate: String!, $toDate: String!) {
        workerAttendanceRange(farmId: $farmId, fromDate: $fromDate, toDate: $toDate) {
          id workerId date status wageEarned appliedDailyRate
        }
      }
    `, { farmId, fromDate, toDate });
    return response.workerAttendanceRange ?? [];
  }

  async getLedger(farmId: string, cycleFilter: WorkerCycleFilter): Promise<WorkerLedgerEntry[]> {
    const response = await this.graphql.request<{ workerLedger: WorkerLedgerEntry[] }>(`
      query FarmWorkersGetLedger($farmId: ID!, $cycleFilter: WorkerCycleFilter!) {
        workerLedger(farmId: $farmId, cycleFilter: $cycleFilter) {
          workerId name mobile roleTag paymentCycle earned paid due
        }
      }
    `, { farmId, cycleFilter });
    return response.workerLedger ?? [];
  }

  async hasRecordedActivity(farmId: string): Promise<boolean> {
    const response = await this.graphql.request<{ workerActivityExists: boolean }>(`
      query FarmWorkersHasRecordedActivity($farmId: ID!) {
        workerActivityExists(farmId: $farmId)
      }
    `, { farmId });
    return response.workerActivityExists;
  }

  async upsertWorker(farmId: string, input: FarmWorkerInput): Promise<FarmWorker> {
    const response = await this.graphql.request<{ upsertFarmWorker: FarmWorker }>(`
      mutation FarmWorkersUpsertWorker($farmId: ID!, $input: FarmWorkerInput!) {
        upsertFarmWorker(farmId: $farmId, input: $input) {
          id farmId name mobile roleTag paymentCycle dailyWage isActive createdAt
        }
      }
    `, { farmId, input });
    return response.upsertFarmWorker;
  }

  async setWorkerActive(farmId: string, workerId: string, isActive: boolean): Promise<FarmWorker> {
    const response = await this.graphql.request<{ toggleFarmWorkerActive: FarmWorker }>(`
      mutation FarmWorkersSetWorkerActive($farmId: ID!, $workerId: ID!, $isActive: Boolean!) {
        toggleFarmWorkerActive(farmId: $farmId, workerId: $workerId, isActive: $isActive) {
          id farmId name mobile roleTag paymentCycle dailyWage isActive createdAt
        }
      }
    `, { farmId, workerId, isActive });
    return response.toggleFarmWorkerActive;
  }

  async markAttendance(
    farmId: string,
    workerId: string,
    date: string,
    status: WorkerAttendanceStatus,
    dailyWage?: number,
  ): Promise<WorkerAttendance> {
    const response = await this.graphql.request<{ markWorkerAttendance: WorkerAttendance }>(`
      mutation FarmWorkersMarkAttendance(
        $farmId: ID!
        $workerId: ID!
        $date: String!
        $status: WorkerAttendanceStatus!
        $dailyWage: Float
      ) {
        markWorkerAttendance(
          farmId: $farmId
          workerId: $workerId
          date: $date
          status: $status
          dailyWage: $dailyWage
        ) {
          id farmId workerId date status wageEarned appliedDailyRate note
        }
      }
    `, { farmId, workerId, date, status, dailyWage });
    return response.markWorkerAttendance;
  }

  async markAllPresent(farmId: string, date: string): Promise<WorkerAttendance[]> {
    const response = await this.graphql.request<{ markAllWorkersPresent: WorkerAttendance[] }>(`
      mutation FarmWorkersMarkAllPresent($farmId: ID!, $date: String!) {
        markAllWorkersPresent(farmId: $farmId, date: $date) {
          id farmId workerId date status wageEarned appliedDailyRate note
        }
      }
    `, { farmId, date });
    return response.markAllWorkersPresent ?? [];
  }

  async recordPayment(farmId: string, input: WorkerPaymentInput): Promise<void> {
    await this.graphql.request<{ recordWorkerPayment: { id: string } }>(`
      mutation FarmWorkersRecordPayment(
        $farmId: ID!
        $workerId: ID!
        $date: String!
        $amount: Float!
        $paymentType: WorkerPaymentType!
        $paymentMode: WorkerPaymentMode!
        $note: String
      ) {
        recordWorkerPayment(
          farmId: $farmId
          workerId: $workerId
          date: $date
          amount: $amount
          paymentType: $paymentType
          paymentMode: $paymentMode
          note: $note
        ) {
          id
        }
      }
    `, { farmId, ...input });
  }
}