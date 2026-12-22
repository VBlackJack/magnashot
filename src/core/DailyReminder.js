/*
 * Copyright 2026 Julien Bombled
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/** Pure rules of the reminder that today's Daily is still to play. Date keys are UTC days. */

const MS_PER_DAY = 86_400_000;
const ISO_DATE_LENGTH = 10;

export const DAILY_REMINDER = Object.freeze({ NONE: 'none', PENDING: 'pending', STREAK: 'streak' });

/** @returns {string} The date key of the day after `dateKey` ("YYYY-MM-DD"). */
export function nextDateKey(dateKey) {
  return new Date(Date.parse(dateKey) + MS_PER_DAY).toISOString().slice(0, ISO_DATE_LENGTH);
}

/**
 * @param {{hasClearedCampaign: boolean, playedToday: boolean, streak: number, aliveTomorrow: boolean}} day
 *   `streak` is the streak still running today; `aliveTomorrow` says whether it survives a day off.
 * @returns {string} One of DAILY_REMINDER. Nothing is shown before the first campaign clear.
 */
export function resolveDailyReminder({ hasClearedCampaign, playedToday, streak, aliveTomorrow }) {
  if (!hasClearedCampaign || playedToday) {
    return DAILY_REMINDER.NONE;
  }
  return streak > 0 && !aliveTomorrow ? DAILY_REMINDER.STREAK : DAILY_REMINDER.PENDING;
}
