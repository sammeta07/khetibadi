export const workersTypeDefs = `
  enum WorkerRoleTag {
    Harvesting
    Spraying
    Plucking
    General
  }

  enum WorkerPaymentCycle {
    WEEKLY
    MONTHLY
  }

  enum WorkerAttendanceStatus {
    PRESENT
    HALF_DAY
    ABSENT
  }

  enum WorkerPaymentType {
    ADVANCE
    SETTLEMENT
  }

  enum WorkerPaymentMode {
    CASH
    UPI
  }

  enum WorkerCycleFilter {
    ALL
    WEEKLY
    MONTHLY
  }

  type FarmWorker {
    id: ID!
    farmId: ID!
    name: String!
    mobile: String
    roleTag: WorkerRoleTag
    paymentCycle: WorkerPaymentCycle!
    dailyWage: Float!
    isActive: Boolean!
    createdAt: String!
  }

  type WorkerAttendance {
    id: ID!
    farmId: ID!
    workerId: ID!
    date: String!
    status: WorkerAttendanceStatus!
    wageEarned: Float!
    appliedDailyRate: Float
    note: String
  }

  type WorkerAttendanceRecord {
    id: ID!
    workerId: ID!
    date: String!
    status: WorkerAttendanceStatus!
    wageEarned: Float!
    appliedDailyRate: Float
  }

  type WorkerPayment {
    id: ID!
    farmId: ID!
    workerId: ID!
    date: String!
    amount: Float!
    paymentType: WorkerPaymentType!
    paymentMode: WorkerPaymentMode!
    note: String
  }

  type WorkerLedgerEntry {
    workerId: ID!
    name: String!
    mobile: String
    roleTag: WorkerRoleTag
    paymentCycle: WorkerPaymentCycle!
    earned: Float!
    paid: Float!
    due: Float!
  }

  input FarmWorkerInput {
    id: ID
    name: String!
    mobile: String
    roleTag: WorkerRoleTag
    paymentCycle: WorkerPaymentCycle = WEEKLY
    dailyWage: Float!
  }

  extend type Query {
    farmWorkers(farmId: ID!): [FarmWorker!]!
    workerAttendance(farmId: ID!, date: String!): [WorkerAttendance!]!
    workerAttendanceMonth(farmId: ID!, month: String!): [WorkerAttendanceRecord!]!
    workerAttendanceRange(farmId: ID!, fromDate: String!, toDate: String!): [WorkerAttendanceRecord!]!
    workerLedger(farmId: ID!, cycleFilter: WorkerCycleFilter = ALL): [WorkerLedgerEntry!]!
    workerActivityExists(farmId: ID!): Boolean!
  }

  extend type Mutation {
    upsertFarmWorker(farmId: ID!, input: FarmWorkerInput!): FarmWorker!
    toggleFarmWorkerActive(farmId: ID!, workerId: ID!, isActive: Boolean!): FarmWorker!
    markWorkerAttendance(
      farmId: ID!
      workerId: ID!
      date: String!
      status: WorkerAttendanceStatus!
      dailyWage: Float
      note: String
    ): WorkerAttendance!
    markAllWorkersPresent(farmId: ID!, date: String!): [WorkerAttendance!]!
    recordWorkerPayment(
      farmId: ID!
      workerId: ID!
      date: String!
      amount: Float!
      paymentType: WorkerPaymentType!
      paymentMode: WorkerPaymentMode!
      note: String
    ): WorkerPayment!
  }
`;
