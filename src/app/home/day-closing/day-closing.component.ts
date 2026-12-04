/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe, DecimalPipe, formatDate, formatNumber } from '@angular/common';
import { FormControl, Validators } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatProgressBar } from '@angular/material/progress-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTabsModule } from '@angular/material/tabs';
import { TranslateService } from '@ngx-translate/core';
import { Subject, forkJoin, of } from 'rxjs';
import { catchError, map, switchMap, tap } from 'rxjs/operators';
import { DeleteDialogComponent } from 'app/shared/delete-dialog/delete-dialog.component';
import { STANDALONE_SHARED_IMPORTS } from 'app/standalone-shared.module';
import { SettingsService } from 'app/settings/settings.service';
import { DayClosingService } from './day-closing.service';
import {
  DayClosing,
  DayClosingAmounts,
  DayClosingSection,
  DayClosingSignOff,
  DayClosingTransaction
} from './day-closing.model';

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
    DecimalPipe,
    DatePipe
  ]
})
export class DayClosingComponent implements OnInit {
  private dayClosingService = inject(DayClosingService);
  private settingsService = inject(SettingsService);
  private translateService = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);
  private destroyRef = inject(DestroyRef);
  private dialog = inject(MatDialog);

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
  signOff: DayClosingSignOff | null = null;
  /** Differences moved since the sign-off was saved (e.g. a transaction was reversed later). */
  signOffOutdated = false;
  balanced = true;
  isSaving = false;
  readonly noteControl = new FormControl<string>('', [Validators.maxLength(1000)]);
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
        switchMap((date) => {
          const day = formatDate(date, 'yyyy-MM-dd', 'en-US');
          return forkJoin([
            this.dayClosingService.getDayClosing(day),
            this.dayClosingService.getSignOff(day)
          ]).pipe(
            catchError(() =>
              of([
                null,
                null
              ] as const)
            )
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(
        ([
          data,
          signOff
        ]) => {
          this.isLoading = false;
          this.setData(data);
          this.setSignOff(signOff);
          this.cdr.markForCheck();
        }
      );
    this.reload();
  }

  reload(): void {
    if (this.dateControl.value) {
      this.load$.next(this.dateControl.value);
    }
  }

  submitSignOff(): void {
    if (!this.data || this.noteControl.invalid) {
      return;
    }
    this.isSaving = true;
    this.dayClosingService
      .signOff(this.data.date, this.noteControl.value?.trim() || null)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (signOff) => {
          this.isSaving = false;
          this.setSignOff(signOff);
          this.cdr.markForCheck();
        },
        error: () => {
          this.isSaving = false;
          this.cdr.markForCheck();
        }
      });
  }

  undoSignOff(): void {
    const date = this.data?.date;
    if (!date) {
      return;
    }
    this.dialog
      .open(DeleteDialogComponent, {
        data: { deleteContext: this.translateService.instant('labels.dayClosing.signOffOf', { date }) }
      })
      .afterClosed()
      .pipe(
        switchMap((response: any) =>
          response?.delete ? this.dayClosingService.deleteSignOff(date).pipe(map(() => true)) : of(false)
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((deleted) => {
        if (deleted) {
          this.setSignOff(null);
          this.cdr.markForCheck();
        }
      });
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
    this.balanced = [
      ...this.outChecks,
      ...this.inChecks
    ].every((c) => c.ok);
    // the backend enforces the same rule: a note explains any mismatch
    this.noteControl.setValidators(
      this.balanced ? [Validators.maxLength(1000)] : [
            Validators.required,
            Validators.maxLength(1000)
          ]
    );
    this.noteControl.updateValueAndValidity();
    this.showCashHint =
      !!data &&
      ((data.disbursed.cash === 0 && data.withdrawn.cash > 0) || (data.repaid.cash === 0 && data.deposited.cash > 0));
  }

  private setSignOff(signOff: DayClosingSignOff | null): void {
    this.signOff = signOff;
    const d = this.data;
    this.signOffOutdated =
      !!signOff &&
      !!d &&
      !(
        this.sameAmounts(signOff.outDifference, d.outDifference) &&
        this.sameAmounts(signOff.inDifference, d.inDifference)
      );
    this.noteControl.reset('');
  }

  private sameAmounts(a: DayClosingAmounts, b: DayClosingAmounts): boolean {
    return a.cash === b.cash && a.bank === b.bank;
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
