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
import { DayClosing, DayClosingSignOff } from './day-closing.model';

@Injectable({
  providedIn: 'root'
})
export class DayClosingService {
  private http = inject(HttpClient);

  /** @param date yyyy-MM-dd */
  getDayClosing(date: string): Observable<DayClosing> {
    return this.http.get<DayClosing>('/dayclosing', { params: { date } });
  }

  /** null (204) when the date is not signed off. @param date yyyy-MM-dd */
  getSignOff(date: string): Observable<DayClosingSignOff | null> {
    return this.http.get<DayClosingSignOff | null>('/dayclosing/signoff', { params: { date } });
  }

  signOff(date: string, note: string | null): Observable<DayClosingSignOff> {
    return this.http.post<DayClosingSignOff>('/dayclosing/signoff', { note }, { params: { date } });
  }

  deleteSignOff(date: string): Observable<void> {
    return this.http.delete<void>('/dayclosing/signoff', { params: { date } });
  }

  /** Savings account header and balance only (no transaction history). */
  getSavingsAccount(accountId: number): Observable<any> {
    return this.http.get(`/savingsaccounts/${accountId}`);
  }
}
