import type {
  FarmWorker,
  WorkerAttendanceRecord,
  WorkerLedgerEntry,
  WorkerRoleTag,
} from './farm-workers.service';

export type WorkersSection = 'attendance' | 'ledger' | 'workers' | 'register';

export interface AttendanceRegisterDay {
  date: string;
  number: string;
  name: string;
  dayOfWeek: number;
}

export interface WorkerMonthlySummary {
  worker: FarmWorker;
  daysWorked: number;
  payout: number;
  status: 'Paid' | 'Pending';
}

export interface WorkerRoleDropdownPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}
