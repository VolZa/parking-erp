import type { DeleteParkingResult } from '../../shared/parking';
import type { ParkingRegistrationValues, SpotRegistrationResult, SpotRegistrationStatus } from '../../shared/parking';
import type { RegistrationHistoryRecord } from '../../shared/registrationSuggestions';
import { PARKING_TEXT_FIELDS } from '../../shared/parking';
import { normalizePlate } from '../../shared/normalizePlate';
import type { CheckoutParkingResult, ParkingRegistration, ParkingJournalRecord, ParkingPrefill, ParkingEditData, ParkingUpdateValues } from '../../shared/parking';
import { getSpreadsheetId, SpreadsheetConfigurationError } from '../config';

const REQUIRED_HEADERS = ['Id', 'Plate', 'CheckIn', 'CreatedBy', 'IsShared', 'SpotId', 'LastName', 'FirstName', 'MiddleName', 'Tips', ...PARKING_TEXT_FIELDS] as const;
export class ParkingWriteError extends Error {}
export class ParkingReadError extends Error {}
export class ParkingUpdateError extends Error {}
export class ParkingCheckoutError extends Error {}
export class ParkingDeleteError extends Error {}

function journalDateString(raw: unknown, column: string, rowNumber: number, optional = false): string {
  if (optional && (raw === '' || raw === null || raw === undefined)) return '';
  const date = raw instanceof Date ? raw :
    typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(raw)
      ? new Date(raw) : null;
  if (!date || !Number.isFinite(date.getTime())) {
    throw new ParkingReadError('Некоректна дата ' + column + ' у рядку ' + rowNumber + ' аркуша Parkings.');
  }
  return date.toISOString();
}

export class ParkingRepository {
  private readTable(required: readonly string[]) {
    let sheet: GoogleAppsScript.Spreadsheet.Sheet | null;
    try {
      sheet = SpreadsheetApp.openById(getSpreadsheetId()).getSheetByName('Parkings');
    } catch (error: unknown) {
      if (error instanceof SpreadsheetConfigurationError) throw new ParkingReadError(error.message);
      throw error;
    }
    if (!sheet) throw new ParkingReadError('У таблиці відсутній аркуш Parkings.');
    const range = sheet.getDataRange();
    const rows = range.getValues();
    const headers = (rows[0] ?? []).map(value => typeof value === 'string' ? value.trim() : '');
    const nonempty = headers.filter(Boolean);
    if (new Set(nonempty).size !== nonempty.length) throw new ParkingReadError('Заголовки Parkings не повинні дублюватися.');
    for (const field of required) {
      if (!headers.includes(field)) throw new ParkingReadError('У Parkings відсутній обов’язковий стовпець: ' + field + '.');
    }
    return { rows, headers, range, sheet };
  }

  getRegistrationHistory(plateQuery: string, exactPlate = false): RegistrationHistoryRecord[] {
    const query = normalizePlate(plateQuery);
    if (!query) return [];
    try {
      const { rows, headers, range } = this.readTable(['Id', 'Plate', 'CheckIn', 'SpotId', 'Tips',
        'LastName', 'FirstName', 'MiddleName', ...PARKING_TEXT_FIELDS]);
      // One bulk read of display strings preserves time/duration formatting (including 0:30).
      const displayed = range.getDisplayValues();
      const records: RegistrationHistoryRecord[] = [];
      const ids = new Set<string>();
      rows.slice(1).forEach((row, offset) => {
        const rawPlate = row[headers.indexOf('Plate')];
        if (typeof rawPlate !== 'string' && typeof rawPlate !== 'number') return;
        const plate = normalizePlate(String(rawPlate));
        if (exactPlate ? plate !== query : !plate.includes(query)) return;
        const Id = String(row[headers.indexOf('Id')] ?? '').trim();
        if (!Id || ids.has(Id)) throw new ParkingReadError('Некоректний або дубльований Id у знайдених паркуваннях.');
        ids.add(Id);
        const text = (field: string): string => {
          if (field === 'StatedDuration') return (displayed[offset + 1]?.[headers.indexOf(field)] ?? '').trim();
          const raw: unknown = row[headers.indexOf(field)];
          if (raw === '' || raw === null || raw === undefined) return '';
          if (typeof raw === 'string' || (typeof raw === 'number' && Number.isFinite(raw))) return String(raw).trim();
          throw new ParkingReadError('Некоректні історичні значення Parkings.');
        };
        const number = (field: string): number | null => {
          const raw: unknown = row[headers.indexOf(field)];
          if (raw === '' || raw === null || raw === undefined) return null;
          if (typeof raw !== 'number' || !Number.isFinite(raw) ||
              (field === 'SpotId' ? !Number.isSafeInteger(raw) : raw < 0)) {
            throw new ParkingReadError('Некоректне історичне значення ' + field + '.');
          }
          return raw;
        };
        const fields = Object.fromEntries(PARKING_TEXT_FIELDS.map(field => [field, text(field)]));
        records.push({ Id, Plate: String(rawPlate),
          CheckIn: journalDateString(row[headers.indexOf('CheckIn')], 'CheckIn', offset + 2),
          SpotId: number('SpotId'), Tips: number('Tips'), LastName: text('LastName'),
          FirstName: text('FirstName'), MiddleName: text('MiddleName'), ...fields } as RegistrationHistoryRecord);
      });
      return records;
    } catch (error: unknown) {
      if (error instanceof ParkingReadError) throw error;
      throw new ParkingReadError('Не вдалося прочитати історичні значення паркувань.');
    }
  }

  getById(id: string): ParkingPrefill {
    return this.readParkingDetails(id).prefill;
  }

  getForEdit(id: string): ParkingEditData {
    const { prefill, Id, Tips } = this.readParkingDetails(id, true);
    return { ...prefill, Id, Tips };
  }

  private readParkingDetails(id: string, forEdit = false): { prefill: ParkingPrefill; Id: string; Tips: number | null } {
    try {
      const { sheet, rows, headers } = this.readTable(['Id', 'Plate', 'SpotId', 'LastName',
        'FirstName', 'MiddleName', ...PARKING_TEXT_FIELDS, ...(forEdit ? ['Tips'] : [])]);
      const matches = rows.map((row, index) => ({ row, index })).slice(1)
        .filter(entry => String(entry.row[headers.indexOf('Id')]) === id);
      if (!matches.length) throw new ParkingReadError('Запис паркування не знайдено.');
      if (matches.length > 1) throw new ParkingReadError('Ідентифікатор паркування дублюється. Перевірте журнал.');
      const { row, index } = matches[0];
      const text = (field: string): string => {
        // Sheets may represent a formatted time as Date or a numeric day fraction.
        // Copy its visible duration without interpreting it as a timestamp/time zone.
        if (field === 'StatedDuration') {
          return sheet.getRange(index + 1, headers.indexOf(field) + 1, 1, 1).getDisplayValue();
        }
        const raw: unknown = row[headers.indexOf(field)];
        if (raw === '' || raw === null || raw === undefined) return '';
        if (typeof raw === 'string') return raw;
        if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
        throw new ParkingReadError('Некоректні дані для автозаповнення. Перевірте запис у Parkings.');
      };
      const rawSpot: unknown = row[headers.indexOf('SpotId')];
      const SpotId = rawSpot === '' || rawSpot === null || rawSpot === undefined ? null : rawSpot;
      if (SpotId !== null && (typeof SpotId !== 'number' || !Number.isSafeInteger(SpotId))) {
        throw new ParkingReadError('Некоректне паркомісце в попередньому записі.');
      }
      const rawTips: unknown = forEdit ? row[headers.indexOf('Tips')] : null;
      const Tips = rawTips === '' || rawTips === null || rawTips === undefined ? null : rawTips;
      if (Tips !== null && (typeof Tips !== 'number' || !Number.isFinite(Tips) || Tips < 0)) {
        throw new ParkingReadError('Некоректні чайові в записі паркування.');
      }
      const fields = Object.fromEntries(PARKING_TEXT_FIELDS.map(field => [field, text(field)]));
      const prefill = { Plate: text('Plate'), SpotId, LastName: text('LastName'), FirstName: text('FirstName'),
        MiddleName: text('MiddleName'), ...fields } as ParkingPrefill;
      return { prefill, Id: String(row[headers.indexOf('Id')]), Tips };
    } catch (error: unknown) {
      if (error instanceof ParkingReadError) throw error;
      throw new ParkingReadError('Не вдалося прочитати попереднє паркування. Спробуйте пізніше.');
    }
  }

  getActiveSpotAssignments(): { SpotId: number; Plate: string }[] {
    try {
      const { rows, headers } = this.readTable(['SpotId', 'Plate', 'CheckOut']);
      const result: { SpotId: number; Plate: string }[] = [];
      for (const row of rows.slice(1)) {
        const checkOut: unknown = row[headers.indexOf('CheckOut')];
        if (checkOut !== '' && checkOut !== null && checkOut !== undefined) continue;
        const spotId: unknown = row[headers.indexOf('SpotId')];
        if (spotId === '' || spotId === null || spotId === undefined) continue;
        const plate: unknown = row[headers.indexOf('Plate')];
        if (typeof spotId !== 'number' || !Number.isSafeInteger(spotId) ||
            (typeof plate !== 'string' && typeof plate !== 'number') || !String(plate).trim()) {
          throw new ParkingReadError('Некоректні дані зайнятості паркомісць у Parkings.');
        }
        result.push({ SpotId: spotId, Plate: String(plate).trim() });
      }
      return result;
    } catch (error: unknown) {
      if (error instanceof ParkingReadError) throw error;
      throw new ParkingReadError('Не вдалося прочитати зайнятість паркомісць.');
    }
  }

  searchByPlate(plateQuery: string): ParkingJournalRecord[] {
    const query = normalizePlate(plateQuery);
    // Normalize only for comparison; preserve the original historical Plate in the DTO.
    return this.getAll().filter(record => normalizePlate(record.Plate).includes(query));
  }

  getAll(): ParkingJournalRecord[] {
    try {
      const { rows, headers, range } = this.readTable(['Id', 'Plate', 'CheckIn', 'CheckOut', 'CreatedBy', 'Room',
        'SpotId', 'Tips', 'StatedDuration', 'LastName', 'FirstName', 'MiddleName', 'Phones']);
      const displayed = range.getDisplayValues();
      const records: ParkingJournalRecord[] = [];
      rows.slice(1).forEach((row, index) => {
        if (row.every(value => value === '' || value === null || value === undefined)) return;
        const value = (header: string): unknown => row[headers.indexOf(header)];
        const Id = value('Id');
        const Plate = value('Plate');
        const CreatedBy = value('CreatedBy');
        const rawRoom = value('Room');
        const Room = rawRoom === '' || rawRoom === null || rawRoom === undefined ? '' : rawRoom;
        if (typeof Room !== 'string' && !(typeof Room === 'number' && Number.isFinite(Room))) {
          throw new ParkingReadError('Некоректні дані Parkings у рядку ' + (index + 2) + '.');
        }
        if ((typeof Id !== 'string' && typeof Id !== 'number') || !String(Id).trim() ||
            (typeof Plate !== 'string' && typeof Plate !== 'number') || !String(Plate).trim() ||
            (typeof CreatedBy !== 'string' && typeof CreatedBy !== 'number')) {
          throw new ParkingReadError('Некоректні дані Parkings у рядку ' + (index + 2) + '.');
        }
        const dateString = (raw: unknown, column: string, optional = false): string =>
          journalDateString(raw, column, index + 2, optional);
        const text = (field: string): string => {
          if (field === 'StatedDuration') return (displayed[index + 1]?.[headers.indexOf(field)] ?? '').trim();
          const raw = value(field);
          if (raw === '' || raw === null || raw === undefined) return '';
          if (typeof raw === 'string' || (typeof raw === 'number' && Number.isFinite(raw))) return String(raw).trim();
          throw new ParkingReadError('Некоректні дані Parkings у рядку ' + (index + 2) + '.');
        };
        const number = (field: string): number | null => {
          const raw = value(field);
          if (raw === '' || raw === null || raw === undefined) return null;
          if (typeof raw !== 'number' || !Number.isFinite(raw) ||
              (field === 'SpotId' ? !Number.isSafeInteger(raw) : raw < 0)) {
            throw new ParkingReadError('Некоректні дані Parkings у рядку ' + (index + 2) + '.');
          }
          return raw;
        };
        records.push({ Id: String(Id), Plate: String(Plate), CreatedBy, Room: String(Room),
          SpotId: number('SpotId'), Tips: number('Tips'), StatedDuration: text('StatedDuration'),
          Brand: text('Brand'), Model: text('Model'),
          LastName: text('LastName'), FirstName: text('FirstName'), MiddleName: text('MiddleName'), Phones: text('Phones'),
          CheckIn: dateString(value('CheckIn'), 'CheckIn'),
          CheckOut: dateString(value('CheckOut'), 'CheckOut', true) });
      });
      return records;
    } catch (error: unknown) {
      if (error instanceof ParkingReadError) throw error;
      console.error('[journal:repository]', error instanceof Error ?
        { name: error.name, message: error.message } : { type: typeof error });
      throw new ParkingReadError('Не вдалося прочитати журнал паркувань. Спробуйте пізніше.');
    }
  }

  delete(id: string): DeleteParkingResult {
    const lock = LockService.getScriptLock();
    let acquired = false;
    let deleting = false;
    try {
      acquired = lock.tryLock(5000);
      if (!acquired) throw new ParkingDeleteError('[DELETE_BUSY] Видалення зайняте іншим запитом. Спробуйте пізніше.');
      const { rows, headers, sheet } = this.readTable(['Id']);
      const matches = rows.map((row, index) => ({ row, index })).slice(1)
        .filter(entry => String(entry.row[headers.indexOf('Id')] ?? '') === id);
      if (!matches.length) throw new ParkingDeleteError('[DELETE_MISSING] Запис уже видалено або не знайдено. Оновіть журнал.');
      if (matches.length !== 1) throw new ParkingDeleteError('[DELETE_DUPLICATE] Id дублюється. Видалення скасовано.');
      const row = matches[0].index + 1;
      if (String(sheet.getRange(row, headers.indexOf('Id') + 1, 1, 1).getValue()) !== id) {
        throw new ParkingDeleteError('[DELETE_CHANGED] Запис змінився. Оновіть журнал.');
      }
      deleting = true;
      sheet.deleteRow(row);
      SpreadsheetApp.flush();
      return { Id: id, Deleted: true };
    } catch (error: unknown) {
      if (error instanceof ParkingDeleteError) throw error;
      if (!deleting && error instanceof ParkingReadError) throw new ParkingDeleteError('[DELETE_READ] ' + error.message);
      throw new ParkingDeleteError(deleting ?
        '[DELETE_UNCERTAIN] Запис міг бути видалений. Оновіть журнал перед повторною спробою.' :
        '[DELETE_READ] Не вдалося підготувати видалення. Спробуйте пізніше.');
    } finally {
      if (acquired) lock.releaseLock();
    }
  }

  checkout(id: string): CheckoutParkingResult {
    const lock = LockService.getScriptLock();
    let acquired = false;
    let writing = false;
    try {
      acquired = lock.tryLock(5000);
      if (!acquired) throw new ParkingCheckoutError('Оформлення вибуття зайняте іншим запитом. Спробуйте ще раз.');
      const { rows, headers, sheet } = this.readTable(['Id', 'CheckOut']);
      const matches = rows.map((row, index) => ({ row, index })).slice(1)
        .filter(entry => String(entry.row[headers.indexOf('Id')]) === id);
      if (!matches.length) throw new ParkingCheckoutError('Запис паркування не знайдено.');
      if (matches.length !== 1) throw new ParkingCheckoutError('Ідентифікатор паркування дублюється. Вибуття скасовано.');
      const empty = (value: unknown): boolean => value === '' || value === null || value === undefined;
      const entry = matches[0];
      if (!empty(entry.row[headers.indexOf('CheckOut')])) throw new ParkingCheckoutError('Вибуття оформлено раніше.');
      // Recheck the target identity and departure cell while still holding the same script lock.
      const row = entry.index + 1;
      if (String(sheet.getRange(row, headers.indexOf('Id') + 1, 1, 1).getValue()) !== id) {
        throw new ParkingCheckoutError('Запис паркування змінився. Оновіть журнал перед повторною спробою.');
      }
      const cell = sheet.getRange(row, headers.indexOf('CheckOut') + 1, 1, 1);
      if (!empty(cell.getValue())) throw new ParkingCheckoutError('Вибуття оформлено раніше.');
      const now = new Date();
      const CheckOut = now.toISOString();
      writing = true;
      cell.setValue(now);
      SpreadsheetApp.flush();
      return { Id: id, CheckOut };
    } catch (error: unknown) {
      if (error instanceof ParkingCheckoutError) throw error;
      if (error instanceof ParkingReadError) throw new ParkingCheckoutError(error.message);
      throw new ParkingCheckoutError(writing ?
        'Не вдалося підтвердити вибуття. Операція могла виконатися. Оновіть журнал перед повторною спробою.' :
        'Не вдалося підготувати оформлення вибуття. Спробуйте пізніше.');
    } finally {
      if (acquired) lock.releaseLock();
    }
  }

  update(id: string, values: ParkingUpdateValues): void {
    const lock = LockService.getScriptLock();
    let acquired = false;
    let writing = false;
    try {
      acquired = lock.tryLock(5000);
      if (!acquired) throw new ParkingUpdateError('Оновлення зайняте іншим запитом. Спробуйте ще раз.');
      const editable = ['Plate', 'SpotId', 'Tips', 'LastName', 'FirstName', 'MiddleName', ...PARKING_TEXT_FIELDS] as const;
      const { rows, headers, sheet } = this.readTable(['Id', ...editable]);
      const matches = rows.map((row, index) => ({ row, index })).slice(1)
        .filter(entry => String(entry.row[headers.indexOf('Id')]) === id);
      if (!matches.length) throw new ParkingUpdateError('Запис паркування не знайдено.');
      if (matches.length > 1) throw new ParkingUpdateError('Ідентифікатор паркування дублюється. Оновлення скасовано.');
      // Prepare every allowed cell/value before the first write. Never include service columns.
      const writes = editable.map(field => {
        const raw = values[field];
        const value = raw === null ? '' : typeof raw === 'string' && raw.startsWith('=') ? "'" + raw : raw;
        return { range: sheet.getRange(matches[0].index + 1, headers.indexOf(field) + 1, 1, 1), value };
      });
      // Sheets has no multi-cell transaction: on failure some earlier cells may already be updated.
      // Do not roll back from a stale snapshot or touch any protected cells during recovery.
      for (const write of writes) {
        writing = true;
        write.range.setValue(write.value);
      }
      SpreadsheetApp.flush();
    } catch (error: unknown) {
      if (error instanceof ParkingUpdateError) throw error;
      if (error instanceof ParkingReadError) throw new ParkingUpdateError(error.message);
      throw new ParkingUpdateError(writing ?
        'Не вдалося завершити оновлення. Частину полів могло бути змінено. Перевірте запис перед повторною спробою.' :
        'Не вдалося підготувати оновлення паркування. Спробуйте пізніше.');
    } finally {
      if (acquired) lock.releaseLock();
    }
  }

  private conflictEntries(rows: unknown[][], headers: string[], plate: string, spotId: number | null) {
    const blank = (value: unknown): boolean => value === '' || value === null || value === undefined;
    const active = rows.slice(1).map((row, index) => ({ row, rowNumber: index + 2 }))
      .filter(entry => !entry.row.every(blank) && blank(entry.row[headers.indexOf('CheckOut')]));
    for (const entry of active) {
      const rawSpot = entry.row[headers.indexOf('SpotId')];
      if (!blank(rawSpot) && (typeof rawSpot !== 'number' || !Number.isSafeInteger(rawSpot))) {
        throw new ParkingReadError('[SPOT_CONFLICT] Некоректний SpotId активного паркування. Перевірте журнал.');
      }
    }
    const samePlate = active.filter(entry => plate !== '' && normalizePlate(String(entry.row[headers.indexOf('Plate')] ?? '')) === plate);
    const sameSpot = active.filter(entry => spotId !== null && entry.row[headers.indexOf('SpotId')] === spotId);
    if (samePlate.length > 1 || sameSpot.length > 1) throw new ParkingReadError('[SPOT_CONFLICT] Кілька активних паркувань одного автомобіля або місця. Автоматична заміна заборонена. Перевірте журнал.');
    const entries = [...new Set([...samePlate, ...sameSpot])];
    for (const entry of entries) {
      const id = entry.row[headers.indexOf('Id')];
      if (typeof id !== 'string' || !id.trim() || !String(entry.row[headers.indexOf('Plate')] ?? '').trim() || rows.slice(1).filter(row => row[headers.indexOf('Id')] === id).length !== 1) {
        throw new ParkingReadError('[SPOT_CONFLICT] Некоректні або дубльовані ключі активних паркувань.');
      }
    }
    return entries;
  }

  getRegistrationConflicts(plate: string, spotId: number | null): { Id: string; Plate: string; SpotId: number | null }[] {
    const { rows, headers } = this.readTable(['Id', 'Plate', 'SpotId', 'CheckOut']);
    return this.conflictEntries(rows, headers, plate, spotId).map(({ row }) => ({
      Id: String(row[headers.indexOf('Id')]), Plate: String(row[headers.indexOf('Plate')]),
      SpotId: typeof row[headers.indexOf('SpotId')] === 'number' ? row[headers.indexOf('SpotId')] as number : null
    }));
  }

  getSpotRegistrationStatus(registrationId: string, previousIds: string[]): SpotRegistrationStatus {
    const { rows, headers } = this.readTable(['Id', 'Plate', 'CheckIn', 'CheckOut']);
    const find = (id: string) => {
      const matches = rows.slice(1).filter(row => String(row[headers.indexOf('Id')]) === id);
      if (matches.length > 1) throw new ParkingReadError('Дубльований ключ під час перевірки результату.');
      return matches[0];
    };
    const current = find(registrationId);
    const date = (row: unknown[] | undefined, field: string): string => row ? journalDateString(row[headers.indexOf(field)], field, 0, true) : '';
    const Previous = previousIds.map(Id => { const row = find(Id); return { Id, Found: !!row, CheckOut: date(row, 'CheckOut') }; });
    return { NewFound: !!current, NewId: current ? registrationId : '', NewPlate: current ? String(current[headers.indexOf('Plate')] ?? '') : '',
      NewCheckIn: date(current, 'CheckIn'), Previous, PreviousFound: Previous[0]?.Found ?? false, PreviousCheckOut: Previous[0]?.CheckOut ?? '' };
  }

  registerOnSpot(validate: () => ParkingRegistrationValues, previousIds: string[], registrationId: string): SpotRegistrationResult {
    const lock = LockService.getScriptLock();
    let acquired = false;
    let mutated = false;
    let timestamp: Date | null = null;
    const touched: { Id: string; SpotId: unknown; Plate: unknown }[] = [];
    try {
      acquired = lock.tryLock(5000);
      if (!acquired) throw new ParkingWriteError('[SPOT_CONFLICT] Реєстрація зайнята іншим оператором. Оновіть дані.');
      const values = validate();
      const { rows, headers, sheet } = this.readTable([...REQUIRED_HEADERS, 'CheckOut']);
      const idColumn = headers.indexOf('Id');
      const existing = rows.slice(1).filter(row => String(row[idColumn]) === registrationId);
      const previous = previousIds.map(Id => {
        const matches = rows.slice(1).filter(row => row[idColumn] === Id);
        if (matches.length !== 1) throw new ParkingWriteError('[SPOT_CONFLICT] Підтверджений запис відсутній або дубльований. Оновіть дані.');
        return { Id, row: matches[0] };
      });
      const result = (checkIn: string, Closed: { Id: string; CheckOut: string }[]): SpotRegistrationResult => ({
        Id: registrationId, Plate: values.Plate, CheckIn: checkIn, Closed,
        ReplacedId: Closed[0]?.Id ?? '', ReplacedCheckOut: Closed[0]?.CheckOut ?? ''
      });
      if (existing.length) {
        if (existing.length !== 1) throw new ParkingWriteError('[SPOT_CONFLICT] Дубльований UUID реєстрації.');
        const checkIn = journalDateString(existing[0][headers.indexOf('CheckIn')], 'CheckIn', 0);
        const expected = this.registrationRow({ ...values, Id: registrationId, CheckIn: new Date(checkIn) }, headers);
        const same = REQUIRED_HEADERS.filter(field => field !== 'CheckIn').every(field => {
          const want = String(expected[headers.indexOf(field)]);
          const actual = String(existing[0][headers.indexOf(field)] ?? '');
          return want === actual || (want.startsWith("'=") && want.slice(1) === actual);
        });

        const Closed = previous.map(item => ({ Id: item.Id, CheckOut: journalDateString(item.row[headers.indexOf('CheckOut')], 'CheckOut', 0, true) }));
        // A retry must match both the payload and the operation's original closure time/set.
        const related = previous.every(item => normalizePlate(String(item.row[headers.indexOf('Plate')] ?? '')) === values.Plate ||
          (values.SpotId !== null && item.row[headers.indexOf('SpotId')] === values.SpotId));
        if (!same || !related || Closed.some(item => item.CheckOut !== checkIn)) throw new ParkingWriteError('[SPOT_CONFLICT] UUID вже використано або операція виконана частково. Перевірте результат.');
        // A different confirmation set cannot turn an existing write into a fresh operation.
        const priorAtTime = rows.slice(1).filter(row => row[idColumn] !== registrationId &&
          (normalizePlate(String(row[headers.indexOf('Plate')] ?? '')) === values.Plate || (values.SpotId !== null && row[headers.indexOf('SpotId')] === values.SpotId)) &&
          journalDateString(row[headers.indexOf('CheckOut')], 'CheckOut', 0, true) === checkIn).map(row => String(row[idColumn]));
        if (priorAtTime.length !== previousIds.length || priorAtTime.some(id => !previousIds.includes(id))) throw new ParkingWriteError('[SPOT_CONFLICT] Список підтвердження UUID не збігається.');
        return result(checkIn, Closed);
      }
      const active = this.conflictEntries(rows, headers, values.Plate, values.SpotId);
      if (active.length !== previousIds.length || active.some(entry => !previousIds.includes(String(entry.row[idColumn])))) {
        throw new ParkingWriteError('[SPOT_CONFLICT] Склад активних паркувань змінився. Оновіть дані та підтвердьте актуальний список.');
      }
      timestamp = new Date();
      const newRow = this.registrationRow({ ...values, Id: registrationId, CheckIn: timestamp }, headers);
      mutated = true;
      sheet.insertRowAfter(1);
      const newRange = sheet.getRange(2, 1, 1, headers.length);
      for (const entry of active) {
        const oldRowNumber = entry.rowNumber + 1;
        const Id = String(entry.row[idColumn]);
        if (String(sheet.getRange(oldRowNumber, idColumn + 1, 1, 1).getValue()) !== Id ||
            sheet.getRange(oldRowNumber, headers.indexOf('SpotId') + 1, 1, 1).getValue() !== entry.row[headers.indexOf('SpotId')]) throw new Error('Target moved outside lock');
        const cell = sheet.getRange(oldRowNumber, headers.indexOf('CheckOut') + 1, 1, 1);
        const value = cell.getValue();
        if (value !== '' && value !== null && value !== undefined) throw new Error('Departure changed outside lock');
        // Record the attempt before writing: setValue may commit and then throw.
        touched.push({ Id, SpotId: entry.row[headers.indexOf('SpotId')], Plate: entry.row[headers.indexOf('Plate')] });
        cell.setValue(timestamp);
      }
      if (!newRange.getValues()[0]?.every(value => value === '' || value === null || value === undefined)) throw new Error('Staged row is no longer empty');
      newRange.setValues([newRow]);
      SpreadsheetApp.flush();
      return result(timestamp.toISOString(), previousIds.map(Id => ({ Id, CheckOut: timestamp!.toISOString() })));
    } catch (error: unknown) {
      if (!mutated && error instanceof SpreadsheetConfigurationError) throw new ParkingWriteError(error.message);
      if (!mutated) throw error;
      let restored = false;
      try {
        const { rows, headers, sheet } = this.readTable(['Id', 'Plate', 'SpotId', 'CheckOut']);
        const newAbsent = !rows.slice(1).some(row => row[headers.indexOf('Id')] === registrationId);
        const stagedBlank = !!rows[1] && rows[1].every(value => value === '' || value === null || value === undefined);
        const targets = touched.map(item => {
          const matches = rows.slice(1).map((row, index) => ({ row, rowNumber: index + 2 })).filter(entry => entry.row[headers.indexOf('Id')] === item.Id);
          const entry = matches[0];
          const value = entry?.row[headers.indexOf('CheckOut')];
          const ownTime = value instanceof Date && value.getTime() === timestamp?.getTime();
          const blank = value === '' || value === null || value === undefined;
          return { entry, ownTime, safe: matches.length === 1 && entry.row[headers.indexOf('SpotId')] === item.SpotId && entry.row[headers.indexOf('Plate')] === item.Plate && (ownTime || blank) };
        });
        // Prove all targets safe before restoring any; never erase external changes or a committed/partial new row.
        if (newAbsent && stagedBlank && touched.length > 0 && targets.every(target => target.safe)) {
          for (const target of targets) if (target.ownTime) sheet.getRange(target.entry.rowNumber, headers.indexOf('CheckOut') + 1, 1, 1).clearContent();
          SpreadsheetApp.flush();
          restored = true;
        }
      } catch { /* Report partial/uncertain recovery; do not repeat writes automatically. */ }
      throw new ParkingWriteError(restored ?
        '[SPOT_ROLLED_BACK] Нове паркування не створено; попередні CheckOut відновлено. Перевірте результат перед новою спробою.' :
        '[SPOT_UNCERTAIN] Операція могла виконатися частково. Натисніть «Перевірити результат» та перевірте всі попередні CheckOut. Не повторюйте запис автоматично.');
    } finally {
      if (acquired) lock.releaseLock();
    }
  }

  private registrationRow(parking: ParkingRegistration, headers: string[]): (string | number | boolean | Date)[] {
    const row: (string | number | boolean | Date)[] = headers.map(() => '');
    row[headers.indexOf('Id')] = parking.Id;
    // A plate is user text, never a spreadsheet formula.
    row[headers.indexOf('Plate')] = parking.Plate.startsWith('=') ? "'" + parking.Plate : parking.Plate;
    row[headers.indexOf('CheckIn')] = parking.CheckIn;
    row[headers.indexOf('CreatedBy')] = parking.CreatedBy;
    row[headers.indexOf('IsShared')] = false;
    row[headers.indexOf('SpotId')] = parking.SpotId ?? '';
    row[headers.indexOf('Tips')] = parking.Tips ?? '';
    for (const field of ['LastName', 'FirstName', 'MiddleName', ...PARKING_TEXT_FIELDS] as const) {
      const value = parking[field];
      // Names are user text, never spreadsheet formulas.
      row[headers.indexOf(field)] = value.startsWith('=') ? "'" + value : value;
    }
    return row;
  }

  create(parking: ParkingRegistration): void {
    const lock = LockService.getScriptLock();
    let acquired = false;
    try {
      acquired = lock.tryLock(5000);
      if (!acquired) throw new ParkingWriteError('Реєстрація зайнята іншим запитом. Спробуйте ще раз.');
      const sheet = SpreadsheetApp.openById(getSpreadsheetId()).getSheetByName('Parkings');
      if (!sheet) throw new ParkingWriteError('У таблиці відсутній аркуш Parkings.');
      const width = sheet.getLastColumn();
      if (width < 1) throw new ParkingWriteError('У першому рядку Parkings відсутні заголовки.');
      const headers = sheet.getRange(1, 1, 1, width).getValues()[0]
        .map(value => typeof value === 'string' ? value.trim() : '');
      const seen = new Set<string>();
      for (const header of headers) {
        if (!header) continue;
        if (seen.has(header)) throw new ParkingWriteError('Заголовки Parkings не повинні дублюватися.');
        seen.add(header);
      }
      for (const header of REQUIRED_HEADERS) {
        if (!seen.has(header)) throw new ParkingWriteError('У Parkings відсутній обов’язковий стовпець: ' + header + '.');
      }
      const lastRow = sheet.getLastRow();
      if (lastRow > 1 && sheet.getRange(2, headers.indexOf('Id') + 1, lastRow - 1, 1)
          .getValues().some(row => String(row[0]) === parking.Id)) {
        throw new ParkingWriteError('Конфлікт ідентифікатора запису. Повторіть реєстрацію.');
      }
      // Legacy callers may not bypass the one-active-parking-per-vehicle rule.
      if (!seen.has('CheckOut')) throw new ParkingWriteError('У Parkings відсутній стовпець CheckOut.');
      const existingRows = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, width).getValues() : [];
      if (existingRows.some(row => normalizePlate(String(row[headers.indexOf('Plate')] ?? '')) === parking.Plate &&
          (row[headers.indexOf('CheckOut')] === '' || row[headers.indexOf('CheckOut')] === null || row[headers.indexOf('CheckOut')] === undefined))) {
        throw new ParkingWriteError('[SPOT_CONFLICT] Автомобіль уже має активне паркування. Потрібне явне підтвердження завершення попереднього запису.');
      }
      const row = this.registrationRow(parking, headers);
      // Validate and check UUID collisions before changing the sheet, while holding the lock.
      // Insert after the header even when it is the only physical row in the sheet.
      sheet.insertRowAfter(1);
      // On write/flush failure leave the inserted row intact: the write might have succeeded.
      // Never delete a row during recovery or risk removing an existing registration.
      sheet.getRange(2, 1, 1, width).setValues([row]);
      SpreadsheetApp.flush();
    } catch (error: unknown) {
      if (error instanceof SpreadsheetConfigurationError) throw new ParkingWriteError(error.message);
      if (error instanceof ParkingWriteError) throw error;
      throw new ParkingWriteError('Не вдалося записати реєстрацію в Google Sheets. Перевірте журнал перед повторною спробою.');
    } finally {
      if (acquired) lock.releaseLock();
    }
  }
}
