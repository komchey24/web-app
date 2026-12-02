/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { DayClosing } from './day-closing.model';

@Injectable({
  providedIn: 'root'
})
export class DayClosingService {
  private http = inject(HttpClient);

  /** @param date yyyy-MM-dd */
  getDayClosing(date: string): Observable<DayClosing> {
    return this.http.get<DayClosing>('/dayclosing', { params: { date } });
  }

  /** Savings account header and balance only (no transaction history). */
  getSavingsAccount(accountId: number): Observable<any> {
    return this.http.get(`/savingsaccounts/${accountId}`);
  }
}
