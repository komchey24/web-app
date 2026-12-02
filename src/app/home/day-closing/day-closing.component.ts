/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecimalPipe, formatDate, formatNumber } from '@angular/common';
import { FormControl } from '@angular/forms';
import { MatProgressBar } from '@angular/material/progress-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTabsModule } from '@angular/material/tabs';
import { TranslateService } from '@ngx-translate/core';
import { Subject, of } from 'rxjs';
import { catchError, switchMap, tap } from 'rxjs/operators';
import { STANDALONE_SHARED_IMPORTS } from 'app/standalone-shared.module';
import { SettingsService } from 'app/settings/settings.service';
import { DayClosingService } from './day-closing.service';
import { DayClosing, DayClosingAmounts, DayClosingSection, DayClosingTransaction } from './day-closing.model';

/** One reconciliation line: what a cash / bank / total difference means in words. */
interface CheckLine {
  channel: 'cash' | 'bank' | 'total';
  ok: boolean;
  text: string;
}

@Component({
  selector: 'mifosx-day-closing',
  templateUrl: './day-closing.component.html',
  styleUrls: ['./day-closing.component.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ...STANDALONE_SHARED_IMPORTS,
    MatProgressBar,
    MatTableModule,
    MatTabsModule,
    DecimalPipe
  ]
})
export class DayClosingComponent implements OnInit {
  private dayClosingService = inject(DayClosingService);
  private settingsService = inject(SettingsService);
  private translateService = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);
  private destroyRef = inject(DestroyRef);

  readonly maxDate = this.settingsService.businessDate ?? new Date();
  readonly dateControl = new FormControl<Date>(this.maxDate);

  readonly sections: { key: DayClosingSection; label: string }[] = [
    { key: 'DISBURSEMENT', label: 'labels.dayClosing.disbursements' },
    { key: 'REPAYMENT', label: 'labels.dayClosing.repayments' },
    { key: 'WITHDRAWAL', label: 'labels.dayClosing.withdrawals' },
    { key: 'DEPOSIT', label: 'labels.dayClosing.deposits' }
  ];

  isLoading = false;
  data: DayClosing | null = null;
  outChecks: CheckLine[] = [];
  inChecks: CheckLine[] = [];
  showCashHint = false;
  rowsBySection: Record<DayClosingSection, DayClosingTransaction[]> = this.groupBySection([]);

  private load$ = new Subject<Date>();

  ngOnInit(): void {
    this.load$
      .pipe(
        tap(() => {
          this.isLoading = true;
          this.cdr.markForCheck();
        }),
        // switchMap drops the answer for a date the user already moved away from
        switchMap((date) =>
          this.dayClosingService.getDayClosing(formatDate(date, 'yyyy-MM-dd', 'en-US')).pipe(catchError(() => of(null)))
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((data) => {
        this.isLoading = false;
        this.setData(data);
        this.cdr.markForCheck();
      });
    this.reload();
  }

  reload(): void {
    if (this.dateControl.value) {
      this.load$.next(this.dateControl.value);
    }
  }

  columnsFor(section: DayClosingSection): string[] {
    return section === 'DISBURSEMENT' ? [
          'accountNo',
          'clientName',
          'paymentTypeName',
          'channel',
          'gross',
          'payoff',
          'fee',
          'net'
        ] : [
          'accountNo',
          'clientName',
          'paymentTypeName',
          'channel',
          'net'
        ];
  }

  private setData(data: DayClosing | null): void {
    this.data = data;
    this.rowsBySection = this.groupBySection(data?.transactions ?? []);
    this.outChecks = data ? this.checkLines(data.outDifference, 'out') : [];
    this.inChecks = data ? this.checkLines(data.inDifference, 'in') : [];
    this.showCashHint =
      !!data &&
      ((data.disbursed.cash === 0 && data.withdrawn.cash > 0) || (data.repaid.cash === 0 && data.deposited.cash > 0));
  }

  /** Positive difference = accounts moved more than the loans explain; negative = loans not matched by the accounts. */
  private checkLines(diff: DayClosingAmounts, kind: 'out' | 'in'): CheckLine[] {
    return ([
        'cash',
        'bank',
        'total'
      ] as const).map((channel) => {
      const value = diff[channel];
      const key = value === 0 ? 'matched' : `${kind}${value > 0 ? 'Extra' : 'Missing'}`;
      const amount = formatNumber(Math.abs(value), 'en-US', '1.2-2');
      return { channel, ok: value === 0, text: this.translateService.instant(`labels.dayClosing.${key}`, { amount }) };
    });
  }

  private groupBySection(transactions: DayClosingTransaction[]): Record<DayClosingSection, DayClosingTransaction[]> {
    const groups: Record<DayClosingSection, DayClosingTransaction[]> = {
      DISBURSEMENT: [],
      REPAYMENT: [],
      WITHDRAWAL: [],
      DEPOSIT: []
    };
    transactions.forEach((t) => groups[t.section].push(t));
    return groups;
  }
}
