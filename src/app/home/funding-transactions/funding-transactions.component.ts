/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecimalPipe, formatDate } from '@angular/common';
import { FormBuilder, Validators } from '@angular/forms';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatProgressBar } from '@angular/material/progress-bar';
import { MatTableModule } from '@angular/material/table';
import { TranslateService } from '@ngx-translate/core';
import { forkJoin } from 'rxjs';
import { finalize, switchMap } from 'rxjs/operators';
import { STANDALONE_SHARED_IMPORTS } from 'app/standalone-shared.module';
import { AlertService } from 'app/core/alert/alert.service';
import { Dates } from 'app/core/utils/dates';
import { SettingsService } from 'app/settings/settings.service';
import { SavingsService } from 'app/savings/savings.service';
import { DayClosingService } from '../day-closing/day-closing.service';
import { DayClosingChannel, DayClosingTransaction } from '../day-closing/day-closing.model';

interface FundingAccount {
  channel: DayClosingChannel;
  id: number;
  accountNo: string;
  name: string;
  balance: number;
  currencyCode: string;
}

interface PaymentTypeOption {
  id: number;
  name: string;
  isCashPayment: boolean;
}

/** Books deposits / withdrawals on the bank and cash funding accounts configured for day closing. */
@Component({
  selector: 'mifosx-funding-transactions',
  templateUrl: './funding-transactions.component.html',
  styleUrls: ['./funding-transactions.component.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ...STANDALONE_SHARED_IMPORTS,
    MatButtonToggleModule,
    MatProgressBar,
    MatTableModule,
    DecimalPipe
  ]
})
export class FundingTransactionsComponent implements OnInit {
  private dayClosingService = inject(DayClosingService);
  private savingsService = inject(SavingsService);
  private settingsService = inject(SettingsService);
  private dateUtils = inject(Dates);
  private alertService = inject(AlertService);
  private translateService = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);
  private destroyRef = inject(DestroyRef);
  private formBuilder = inject(FormBuilder);

  readonly maxDate = this.settingsService.businessDate ?? new Date();
  readonly bookingColumns = [
    'section',
    'channel',
    'paymentTypeName',
    'net'
  ];

  readonly form = this.formBuilder.group({
    channel: this.formBuilder.nonNullable.control<DayClosingChannel>('CASH'),
    command: this.formBuilder.nonNullable.control<'deposit' | 'withdrawal'>('deposit'),
    transactionDate: this.formBuilder.control<Date>(this.maxDate, Validators.required),
    transactionAmount: this.formBuilder.control<number | null>(null, [
      Validators.required,
      Validators.min(0.01)
    ]),
    paymentTypeId: this.formBuilder.control<number | null>(null, Validators.required),
    note: ['']
  });

  isLoading = false;
  isSubmitting = false;
  accounts: FundingAccount[] = [];
  paymentTypes: PaymentTypeOption[] = [];
  bookings: DayClosingTransaction[] = [];

  ngOnInit(): void {
    this.form.controls.channel.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.selectDefaultPaymentType());
    this.form.controls.transactionDate.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.load());
    this.load();
  }

  get selectedAccount(): FundingAccount | undefined {
    return this.accounts.find((a) => a.channel === this.form.controls.channel.value);
  }

  /** Account ids come from the day-closing configuration; balances and payment types from the savings API. */
  load(): void {
    const date = this.form.controls.transactionDate.value ?? this.maxDate;
    this.isLoading = true;
    this.cdr.markForCheck();
    this.dayClosingService
      .getDayClosing(formatDate(date, 'yyyy-MM-dd', 'en-US'))
      .pipe(
        switchMap((closing) => {
          this.bookings = closing.transactions.filter((t) => t.section === 'DEPOSIT' || t.section === 'WITHDRAWAL');
          return forkJoin({
            bank: this.dayClosingService.getSavingsAccount(closing.bankSavingsAccountId),
            cash: this.dayClosingService.getSavingsAccount(closing.cashSavingsAccountId),
            template: this.savingsService.getSavingsTransactionTemplateResource(String(closing.bankSavingsAccountId))
          });
        }),
        finalize(() => {
          this.isLoading = false;
          this.cdr.markForCheck();
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(({ bank, cash, template }) => {
        this.accounts = [
          this.toAccount('CASH', cash),
          this.toAccount('BANK', bank)
        ];
        this.paymentTypes = template.paymentTypeOptions ?? [];
        if (!this.form.controls.paymentTypeId.value) {
          this.selectDefaultPaymentType();
        }
      });
  }

  submit(): void {
    const account = this.selectedAccount;
    if (this.form.invalid || !account || this.isSubmitting) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    const dateFormat = this.settingsService.dateFormat;
    const data = {
      transactionDate: this.dateUtils.formatDate(value.transactionDate, dateFormat),
      transactionAmount: Number(value.transactionAmount),
      paymentTypeId: value.paymentTypeId,
      note: value.note,
      dateFormat,
      locale: this.settingsService.language.code
    };
    this.isSubmitting = true;
    this.savingsService
      .executeSavingsAccountTransactionsCommand(String(account.id), value.command, data)
      .pipe(
        finalize(() => {
          this.isSubmitting = false;
          this.cdr.markForCheck();
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => {
        this.alertService.alert({
          type: 'success',
          message: this.translateService.instant('labels.fundingTransactions.booked')
        });
        this.form.patchValue({ transactionAmount: null, note: '' });
        this.form.controls.transactionAmount.markAsUntouched();
        this.load();
      });
  }

  /** Cash account → first cash payment type, bank account → first non-cash one. */
  private selectDefaultPaymentType(): void {
    const wantCash = this.form.controls.channel.value === 'CASH';
    const match = this.paymentTypes.find((p) => !!p.isCashPayment === wantCash) ?? this.paymentTypes[0];
    this.form.controls.paymentTypeId.setValue(match?.id ?? null);
    this.cdr.markForCheck();
  }

  private toAccount(channel: DayClosingChannel, data: any): FundingAccount {
    return {
      channel,
      id: data.id,
      accountNo: data.accountNo,
      name: data.clientName ?? data.groupName ?? data.savingsProductName,
      balance: data.summary?.accountBalance ?? 0,
      currencyCode: data.currency?.code ?? ''
    };
  }
}
