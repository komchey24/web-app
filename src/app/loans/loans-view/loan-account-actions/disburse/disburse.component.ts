/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/** Angular Imports */
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { UntypedFormGroup, UntypedFormBuilder, Validators, UntypedFormControl } from '@angular/forms';
import { MatCheckbox } from '@angular/material/checkbox';
import { merge, of } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';

/** Custom Services */
import { Dates } from 'app/core/utils/dates';
import { ClientsService } from 'app/clients/clients.service';
import { Currency } from 'app/shared/models/general.model';
import { InputAmountComponent } from '../../../../shared/input-amount/input-amount.component';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { CdkTextareaAutosize } from '@angular/cdk/text-field';
import { FormatNumberPipe } from '../../../../pipes/format-number.pipe';
import { STANDALONE_SHARED_IMPORTS } from 'app/standalone-shared.module';
import { LoanAccountActionsBaseComponent } from '../loan-account-actions-base.component';

/**
 * Disburse Loan Option
 */
@Component({
  selector: 'mifosx-disburse',
  templateUrl: './disburse.component.html',
  styleUrls: ['./disburse.component.scss'],
  imports: [
    ...STANDALONE_SHARED_IMPORTS,
    InputAmountComponent,
    MatSlideToggle,
    MatCheckbox,
    CdkTextareaAutosize,
    FormatNumberPipe
  ],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DisburseComponent extends LoanAccountActionsBaseComponent implements OnInit {
  private formBuilder = inject(UntypedFormBuilder);
  private dateUtils = inject(Dates);
  private destroyRef = inject(DestroyRef);
  private clientsService = inject(ClientsService);
  private cdr = inject(ChangeDetectorRef);

  /** Client's other active loans that this disbursement can pay off */
  activeLoans: any[] = [];
  /** Prepay quote of the loan being paid off, on the disbursement date */
  prepayAmount: number | null = null;
  /** Disbursement fees collected in cash at disbursement */
  disbursementFees = 0;

  /** Payment Type Options */
  paymentTypes: any;
  /** Show payment details */
  showPaymentDetails = false;
  /** Prevents multiple form submissions */
  isSubmitting = false;
  /** Minimum Date allowed. */
  minDate = new Date(2000, 0, 1);
  /** Maximum Date allowed. */
  maxDate = new Date();
  /** Disbursement Loan Form */
  disbursementLoanForm!: UntypedFormGroup;
  currency!: Currency;
  readonly maxExternalIdLength = 100;

  constructor() {
    super();
  }

  /**
   * Creates the disbursement loan form
   * and initialize with the required values
   */
  ngOnInit() {
    this.maxDate = this.settingsService.maxFutureDate;
    this.createDisbursementLoanForm();
    this.setDisbursementLoanDetails();
    if (this.dataObject.currency) {
      this.currency = this.dataObject.currency;
    }
    if (this.isLoanProduct) {
      this.loadActiveLoans();
      this.watchPayoffQuote();
    }
  }

  /** Finds the client's other active loans (payoff candidates). */
  loadActiveLoans() {
    this.loanService
      .getLoanAccountResource(this.loanId, 'charges')
      .pipe(
        switchMap((loan: any) => {
          // fees collected in cash at disbursement come out of what the client is handed
          this.disbursementFees = (loan.charges || [])
            .filter(
              (c: any) =>
                c.chargeTimeType?.code === 'chargeTimeType.disbursement' &&
                c.chargePaymentMode?.code === 'chargepaymentmode.regular'
            )
            .reduce((sum: number, c: any) => sum + (c.amountOutstanding || 0), 0);
          return this.clientsService.getClientAccountData(loan.clientId);
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((accounts: any) => {
        this.activeLoans = (accounts.loanAccounts || []).filter(
          (loan: any) => loan.status?.active && String(loan.id) !== String(this.loanId)
        );
        this.cdr.markForCheck();
      });
  }

  /** Re-quotes the selected loan's payoff whenever the loan or the disbursement date changes. */
  watchPayoffQuote() {
    const form = this.disbursementLoanForm;
    merge(form.get('loanIdToClose')!.valueChanges, form.get('actualDisbursementDate')!.valueChanges)
      .pipe(
        switchMap(() => {
          const loanIdToClose = form.value.loanIdToClose;
          const date = form.value.actualDisbursementDate;
          this.prepayAmount = null;
          if (!loanIdToClose || !date) {
            return of(null);
          }
          const transactionDate =
            date instanceof Date ? this.dateUtils.formatDate(date, this.settingsService.dateFormat) : date;
          return this.loanService
            .getLoanPrepayLoanActionTemplate(loanIdToClose, transactionDate)
            .pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((template: any) => {
        this.prepayAmount = template?.amount ?? null;
        this.cdr.markForCheck();
      });
  }

  /** Amount that closes the selected loan: its prepay amount plus the payoff charge being added. */
  get payoffAmount(): number {
    return (this.prepayAmount || 0) + (Number(this.disbursementLoanForm.value.payoffChargeAmount) || 0);
  }

  /** Cash actually handed to the client. */
  get netCash(): number {
    return (Number(this.disbursementLoanForm.value.transactionAmount) || 0) - this.payoffAmount - this.disbursementFees;
  }

  togglePayoff(checked: boolean) {
    this.disbursementLoanForm.patchValue({ loanIdToClose: checked ? this.activeLoans[0].id : null });
  }

  /**
   * Creates the disbursement loan form.
   */
  createDisbursementLoanForm() {
    this.disbursementLoanForm = this.formBuilder.group({
      actualDisbursementDate: [
        this.settingsService.businessDate,
        Validators.required
      ],
      transactionAmount: [
        '',
        Validators.required
      ],
      externalId: '',
      paymentTypeId: '',
      note: '',
      loanIdToClose: null,
      payoffChargeAmount: ''
    });
    if (this.isWorkingCapital) {
      this.disbursementLoanForm.addControl(
        'discountAmount',
        new UntypedFormControl({
          value: this.dataObject.discountAmount,
          disabled: this.dataObject.overrideDiscountDisabled
        })
      );
      this.disbursementLoanForm.addControl(
        'discountExternalId',
        new UntypedFormControl('', Validators.maxLength(this.maxExternalIdLength))
      );
      this.disbursementLoanForm.setValidators((group) => {
        const a = group.get('externalId')?.value;
        const b = group.get('discountExternalId')?.value;
        return a && b && a === b ? { discountExternalIdEqualsExternalId: true } : null;
      });
      this.disbursementLoanForm
        .get('discountAmount')!
        .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((value) => {
          if (value == null || value === '' || Number(value) <= 0) {
            this.disbursementLoanForm.get('discountExternalId')!.setValue('');
          }
        });
    }
  }

  setDisbursementLoanDetails() {
    this.paymentTypes = this.dataObject.paymentTypeOptions;
    this.disbursementLoanForm.patchValue({
      transactionAmount: this.dataObject.amount || this.dataObject.expectedAmount
      // actualDisbursementDate: new Date(this.dataObject.date)
    });
  }

  /**
   * Add payment detail fields to the UI.
   */
  addPaymentDetails() {
    this.showPaymentDetails = !this.showPaymentDetails;
    if (this.showPaymentDetails) {
      this.disbursementLoanForm.addControl('accountNumber', new UntypedFormControl(''));
      this.disbursementLoanForm.addControl('checkNumber', new UntypedFormControl(''));
      this.disbursementLoanForm.addControl('routingCode', new UntypedFormControl(''));
      this.disbursementLoanForm.addControl('receiptNumber', new UntypedFormControl(''));
      this.disbursementLoanForm.addControl('bankNumber', new UntypedFormControl(''));
    } else {
      this.disbursementLoanForm.removeControl('accountNumber');
      this.disbursementLoanForm.removeControl('checkNumber');
      this.disbursementLoanForm.removeControl('routingCode');
      this.disbursementLoanForm.removeControl('receiptNumber');
      this.disbursementLoanForm.removeControl('bankNumber');
    }
  }

  /** Submits the disbursement form */
  submit() {
    const disbursementLoanFormData = this.disbursementLoanForm.value;
    const locale = this.settingsService.language.code;
    const dateFormat = this.settingsService.dateFormat;
    const prevActualDisbursementDate: Date = this.disbursementLoanForm.value.actualDisbursementDate;
    if (disbursementLoanFormData.actualDisbursementDate instanceof Date) {
      disbursementLoanFormData.actualDisbursementDate = this.dateUtils.formatDate(
        prevActualDisbursementDate,
        dateFormat
      );
    }
    const payload = {
      ...disbursementLoanFormData,
      dateFormat,
      locale
    };
    payload['transactionAmount'] = payload['transactionAmount'] * 1;
    if (!payload['loanIdToClose']) {
      delete payload['loanIdToClose'];
      delete payload['payoffChargeAmount'];
    } else if (payload['payoffChargeAmount']) {
      payload['payoffChargeAmount'] = payload['payoffChargeAmount'] * 1;
    } else {
      delete payload['payoffChargeAmount'];
    }
    if (this.isWorkingCapital) {
      const paymentDetails: Record<string, any> = {};
      if (payload['paymentTypeId']) {
        paymentDetails['paymentTypeId'] = payload['paymentTypeId'];
      }
      if (this.showPaymentDetails) {
        if (payload['accountNumber']) paymentDetails['accountNumber'] = payload['accountNumber'];
        if (payload['checkNumber']) paymentDetails['checkNumber'] = payload['checkNumber'];
        if (payload['routingCode']) paymentDetails['routingCode'] = payload['routingCode'];
        if (payload['receiptNumber']) paymentDetails['receiptNumber'] = payload['receiptNumber'];
        if (payload['bankNumber']) paymentDetails['bankNumber'] = payload['bankNumber'];
      }
      if (Object.keys(paymentDetails).length > 0) {
        payload['paymentDetails'] = paymentDetails;
      }
      delete payload['paymentTypeId'];
      delete payload['accountNumber'];
      delete payload['checkNumber'];
      delete payload['routingCode'];
      delete payload['receiptNumber'];
      delete payload['bankNumber'];
    }

    const loanCommand: string = 'disburse';
    const request$ = this.isLoanProduct
      ? this.loanService.loanActionButtons(this.loanId, loanCommand, payload)
      : this.isWorkingCapital
        ? this.loanService.applyWorkingCapitalLoanAccountCommand(this.loanId, loanCommand, payload)
        : undefined;

    if (!request$) {
      this.disbursementLoanForm.setErrors({ unsupportedProductType: true });
      return;
    }

    this.isSubmitting = true;
    request$.subscribe({
      next: () => this.gotoLoanDefaultView(),
      error: () => {
        this.disbursementLoanForm.setErrors({ submitFailed: true });
        this.isSubmitting = false;
      }
    });
  }
}
