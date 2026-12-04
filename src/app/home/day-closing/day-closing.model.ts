/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/** Mirrors the Fineract GET /dayclosing response. */

export type DayClosingSection = 'DISBURSEMENT' | 'REPAYMENT' | 'WITHDRAWAL' | 'DEPOSIT';
export type DayClosingChannel = 'CASH' | 'BANK';

export interface DayClosingAmounts {
  cash: number;
  bank: number;
  total: number;
}

export interface DayClosingTransaction {
  section: DayClosingSection;
  channel: DayClosingChannel;
  transactionId: number;
  /** Loan id for disbursements/repayments, savings account id for withdrawals/deposits. */
  accountId: number;
  accountNo: string;
  clientName: string;
  paymentTypeName: string;
  gross: number;
  payoff: number;
  fee: number;
  net: number;
}

export interface DayClosing {
  date: string;
  bankSavingsAccountId: number;
  cashSavingsAccountId: number;
  disbursed: DayClosingAmounts;
  repaid: DayClosingAmounts;
  withdrawn: DayClosingAmounts;
  deposited: DayClosingAmounts;
  /** withdrawn − disbursed */
  outDifference: DayClosingAmounts;
  /** deposited − repaid */
  inDifference: DayClosingAmounts;
  transactions: DayClosingTransaction[];
}

/** GET /dayclosing/signoff: who signed off a date, the differences at that moment and the explanation. */
export interface DayClosingSignOff {
  id: number;
  date: string;
  outDifference: DayClosingAmounts;
  inDifference: DayClosingAmounts;
  note?: string;
  signedOffById: number;
  signedOffBy: string;
  /** UTC, ISO-8601 */
  signedOffOn: string;
}
