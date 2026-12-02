import type { DeleteParkingResult } from '../../shared/parking';
import type { ParkingRegistrationValues, SpotRegistrationState, SpotRegistrationResult, SpotRegistrationStatus } from '../../shared/parking';
import { sumTips } from './sumTips';
import { REGISTRATION_SUGGESTION_FIELDS } from '../../shared/registrationSuggestions';
import type { RegistrationSuggestions, RegistrationSuggestionField } from '../../shared/registrationSuggestions';
import { PARKING_TEXT_FIELDS } from '../../shared/parking';
import { ParkingSpotRepository } from '../repositories/ParkingSpotRepository';
import { normalizePlate } from '../../shared/normalizePlate';
import type { ParkingStatusFilter, CheckoutParkingResult, CreateParkingResult, UpdateParkingResult, ParkingUpdateValues, ParkingPrefill, ParkingEditData, ParkingTextFields, ParkingRegistration, ParkingJournalRecord, ParkingSearchResult, RecentParking } from '../../shared/parking';
import { EmployeeRepository } from '../repositories/EmployeeRepository';
import { ParkingRepository } from '../repositories/ParkingRepository';

export class ParkingValidationError extends Error {}

export class ParkingService {
  constructor(private readonly employees = new EmployeeRepository(),
    private readonly parkings = new ParkingRepository(),
    private readonly spots = new ParkingSpotRepository()) {}

  getRecentParkings(): RecentParking[] {
    const recent = this.parkings.getAll()
      .sort((a, b) => Date.parse(b.CheckIn) - Date.parse(a.CheckIn)).slice(0, 30);
    return this.toDtos(recent);
  }

  searchParkings(plateQuery: string, filter?: ParkingStatusFilter, checkInDate?: string, limit?: number, offset?: number, snapshot?: string): ParkingSearchResult {
    if (typeof plateQuery !== 'string') throw new ParkingValidationError('Пошуковий запит має бути рядком.');
    if (filter !== undefined && filter !== 'parked' && filter !== 'departed' && filter !== 'all') {
      throw new ParkingValidationError('Некоректний фільтр стану паркування.');
    }
    if (checkInDate !== undefined && (typeof checkInDate !== 'string' || (checkInDate !== '' &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(checkInDate) ||
          !Number.isFinite(Date.parse(checkInDate + 'T00:00:00Z')) ||
          new Date(checkInDate + 'T00:00:00Z').toISOString().slice(0, 10) !== checkInDate)))) {
      throw new ParkingValidationError('Некоректна дата прибуття. Використовуйте формат YYYY-MM-DD.');
    }
    const paginated = limit !== undefined || offset !== undefined || snapshot !== undefined;
    if ((limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)) ||
        (offset !== undefined && (!Number.isSafeInteger(offset) || offset < 0)) ||
        (snapshot !== undefined && (typeof snapshot !== 'string' || !/^[a-f0-9]{64}$/.test(snapshot)))) {
      throw new ParkingValidationError('Некоректні параметри сторінки журналу.');
    }
    const query = normalizePlate(plateQuery);
    if (!paginated && !query && filter === undefined && !checkInDate) {
      const records = this.getRecentParkings();
      return { records, totalCount: records.length, limit: 30, hasMore: false };
    }
    const records = this.parkings.getAll();
    // Compare local calendar dates; UTC day boundaries would be wrong around midnight and DST.
    const timeZone = checkInDate ? Session.getScriptTimeZone() : '';
    const dateRecords = records.filter(record => !checkInDate ||
      Utilities.formatDate(new Date(record.CheckIn), timeZone, 'yyyy-MM-dd') === checkInDate);
    const matches = dateRecords.filter(record => !query || normalizePlate(record.Plate).includes(query))
      .filter(record => filter === 'parked' ? record.CheckOut === '' : filter === 'departed' ? record.CheckOut !== '' : true)
      .sort((a, b) => Date.parse(b.CheckIn) - Date.parse(a.CheckIn) || (a.Id < b.Id ? -1 : a.Id > b.Id ? 1 : 0));
    const pageLimit = limit ?? (query ? 100 : 30);
    const pageOffset = offset ?? 0;
    const tipsTotal = checkInDate ? sumTips(dateRecords.map(record => record.Tips)) : undefined;
    let currentSnapshot: string | undefined;
    if (paginated) {
      if (new Set(matches.map(record => record.Id)).size !== matches.length) throw new ParkingValidationError('Журнал містить дубльовані Id. Перевірте дані.');
      // One read supplies the page, count, daily sum and revision. No persistent snapshot or sheet writes.
      currentSnapshot = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
        JSON.stringify([query, filter ?? 'all', checkInDate ?? '', matches, tipsTotal ?? '']))
        .map(byte => (byte & 255).toString(16).padStart(2, '0')).join('');
      if ((snapshot !== undefined && snapshot !== currentSnapshot) || (pageOffset > 0 && !snapshot)) {
        throw new ParkingValidationError('[JOURNAL_CHANGED] Журнал змінився. Завантажте першу порцію заново.');
      }
    }
    return { records: this.toDtos(matches.slice(pageOffset, pageOffset + pageLimit)), totalCount: matches.length,
      limit: pageLimit, hasMore: matches.length > pageOffset + pageLimit,
      ...(paginated ? { offset: pageOffset, snapshot: currentSnapshot } : {}),
      ...(tipsTotal !== undefined ? { tipsTotal } : {}) };
  }

  private toDtos(records: ParkingJournalRecord[]): RecentParking[] {
    if (!records.length) return [];
    const names = new Map(this.employees.getAll().map(employee => [String(employee.Id), employee.Name]));
    const spots = new Map(records.some(record => record.SpotId != null) ?
      this.spots.getAll().map(spot => [spot.Id, spot.Name]) : []);
    // Build the transport DTO explicitly: undefined object properties disappear in JSON.
    return records.map(record => ({
      Id: record.Id,
      Plate: record.Plate,
      CheckIn: record.CheckIn,
      CheckOut: record.CheckOut ?? '',
      Room: record.Room ?? '',
      // Confirmed GAS Web App transport may omit null properties: keep the key with an empty string.
      SpotId: record.SpotId ?? '',
      SpotName: record.SpotId == null ? '' : spots.get(record.SpotId) ?? 'Паркомісце #' + record.SpotId,
      Tips: record.Tips ?? '',
      StatedDuration: record.StatedDuration ?? '',
      LastName: record.LastName ?? '', FirstName: record.FirstName ?? '', MiddleName: record.MiddleName ?? '',
      Phones: record.Phones ?? '',
      Brand: record.Brand ?? '', Model: record.Model ?? '',
      CreatedBy: record.CreatedBy,
      CreatedByName: names.get(String(record.CreatedBy).trim()) ?? 'Невідомий працівник'
    }));
  }

  getRegistrationSuggestions(plateQuery: string, exactPlate = false): RegistrationSuggestions {
    if (typeof plateQuery !== 'string') throw new ParkingValidationError('Пошуковий запит має бути рядком.');
    if (typeof exactPlate !== 'boolean') throw new ParkingValidationError('Некоректний режим історичних підказок.');
    const result = Object.fromEntries(REGISTRATION_SUGGESTION_FIELDS.map(field => [field, []])) as unknown as RegistrationSuggestions;
    const query = normalizePlate(plateQuery);
    if (!query) return result;
    const history = this.parkings.getRegistrationHistory(query, exactPlate)
      .sort((a, b) => Date.parse(b.CheckIn) - Date.parse(a.CheckIn));
    const names = new Map(history.some(record => record.SpotId !== null) ?
      this.spots.getAll().map(spot => [spot.Id, spot.Name]) : []);
    const seen = new Map<RegistrationSuggestionField, Set<string | number>>(
      REGISTRATION_SUGGESTION_FIELDS.map(field => [field, new Set<string | number>()]));
    for (const record of history) {
      for (const field of REGISTRATION_SUGGESTION_FIELDS) {
        const value = field === 'FullName' ? [record.LastName, record.FirstName, record.MiddleName].filter(Boolean).join(' ') : field === 'Plate' ? normalizePlate(record.Plate) : record[field];
        if (value === null || value === '' || result[field].length >= 10 || seen.get(field)!.has(value)) continue;
        seen.get(field)!.add(value);
        result[field].push({ value, label: field === 'SpotId' ?
          (names.get(value as number) ?? 'Паркомісце #' + value) : String(value), parkingId: record.Id });
      }
    }
    return result;
  }

  getParkingForEdit(id: string): ParkingEditData {
    if (typeof id !== 'string' || !id.trim()) {
      throw new ParkingValidationError('Некоректний ідентифікатор паркування.');
    }
    return this.parkings.getForEdit(id.trim());
  }

  getParkingById(id: string): ParkingPrefill {
    if (typeof id !== 'string' || !id.trim()) {
      throw new ParkingValidationError('Некоректний ідентифікатор паркування.');
    }
    return this.parkings.getById(id.trim());
  }

  private parsePlatePayload(payload: unknown): { input: Record<string, unknown>; Plate: string } {
    if (typeof payload !== 'object' || payload === null || !('Plate' in payload) ||
        typeof payload.Plate !== 'string' || !payload.Plate.trim()) {
      throw new ParkingValidationError('Введіть номер автомобіля.');
    }
    const Plate = normalizePlate(payload.Plate);
    if (!Plate) throw new ParkingValidationError('Введіть номер автомобіля.');
    return { input: payload as Record<string, unknown>, Plate };
  }

  private parseTips(rawTips: unknown): number | null {
    if (rawTips === null || rawTips === undefined || rawTips === '') return null;
    if (typeof rawTips !== 'number' || !Number.isFinite(rawTips) || rawTips < 0) {
      throw new ParkingValidationError('Чайові мають бути невід’ємним числовим значенням.');
    }
    return rawTips;
  }

  private parseFullName(rawFullName: unknown): Pick<ParkingUpdateValues, 'LastName' | 'FirstName' | 'MiddleName'> {
    if (rawFullName !== undefined && typeof rawFullName !== 'string') {
      throw new ParkingValidationError('ПІБ має бути текстовим рядком.');
    }
    const fullName = (rawFullName ?? '').trim();
    const nameParts = fullName ? fullName.split(/\s+/u) : [];
    if (nameParts.length > 3) {
      throw new ParkingValidationError('Введіть не більше трьох слів: прізвище, ім’я, по батькові.');
    }
    const [LastName = '', FirstName = '', MiddleName = ''] = nameParts;
    return { LastName, FirstName, MiddleName };
  }

  private parseTextFields(input: Record<string, unknown>): ParkingTextFields {
    const fields = {} as ParkingTextFields;
    for (const field of PARKING_TEXT_FIELDS) {
      const value = input[field];
      if (value !== undefined && typeof value !== 'string') {
        throw new ParkingValidationError('Додаткові поля реєстрації мають бути текстовими рядками.');
      }
      fields[field] = (value ?? '').trim();
    }
    return fields;
  }

  private parseSpotId(rawSpotId: unknown): number | null {
    if (rawSpotId === null || rawSpotId === undefined || rawSpotId === '') return null;
    if (typeof rawSpotId !== 'number' || !Number.isSafeInteger(rawSpotId)) {
      throw new ParkingValidationError('Оберіть коректне паркомісце зі списку.');
    }
    if (!this.spots.getAll().some(spot => spot.Id === rawSpotId)) {
      throw new ParkingValidationError('Вибране паркомісце не знайдено. Оновіть список.');
    }
    return rawSpotId;
  }

  // Authorization boundary: add the future Admin permission check here.
  // Until authentication exists, every application user can call this operation.
  deleteParking(id: string): DeleteParkingResult {
    if (typeof id !== 'string' || !id.trim()) throw new ParkingValidationError('Некоректний ідентифікатор паркування.');
    return this.parkings.delete(id.trim());
  }

  checkoutParking(id: string): CheckoutParkingResult {
    if (typeof id !== 'string' || !id.trim()) throw new ParkingValidationError('Некоректний ідентифікатор паркування.');
    return this.parkings.checkout(id.trim());
  }

  updateParking(payload: unknown): UpdateParkingResult {
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload) ||
        !('Id' in payload) || typeof payload.Id !== 'string' || !payload.Id.trim()) {
      throw new ParkingValidationError('Некоректний ідентифікатор паркування.');
    }
    const allowed = ['Id', 'Plate', 'SpotId', 'Tips', 'FullName', ...PARKING_TEXT_FIELDS];
    if (Object.keys(payload).some(field => !allowed.includes(field))) {
      throw new ParkingValidationError('Запит оновлення містить недозволені поля.');
    }
    if (allowed.some(field => !Object.prototype.hasOwnProperty.call(payload, field))) {
      throw new ParkingValidationError('Передайте всі редаговані поля. Для очищення використовуйте порожній рядок або null для паркомісця й чайових.');
    }
    const { input, Plate } = this.parsePlatePayload(payload);
    if (['FullName', ...PARKING_TEXT_FIELDS].some(field => typeof input[field] !== 'string') ||
        input.SpotId === undefined || input.Tips === undefined) {
      throw new ParkingValidationError('Некоректні типи редагованих полів. Текстові поля мають бути рядками.');
    }
    const Id = payload.Id.trim();
    const Tips = this.parseTips(input.Tips);
    const names = this.parseFullName(input.FullName);
    const textFields = this.parseTextFields(input);
    const SpotId = this.parseSpotId(input.SpotId);
    this.parkings.update(Id, { Plate, SpotId, Tips, ...names, ...textFields });
    return { Id, Plate, Updated: true };
  }

  private registrationValues(payload: unknown): ParkingRegistrationValues {
    const { input, Plate } = this.parsePlatePayload(payload);
    if (!('EmployeeId' in input) || typeof input.EmployeeId !== 'number' || !Number.isSafeInteger(input.EmployeeId)) {
      throw new ParkingValidationError('Оберіть працівника.');
    }
    const Tips = this.parseTips('Tips' in input ? input.Tips : null);
    const names = this.parseFullName('FullName' in input ? input.FullName : undefined);
    const textFields = this.parseTextFields(input);
    const employee = this.employees.getAll().find(item => item.Id === input.EmployeeId);
    if (!employee) throw new ParkingValidationError('Вибраного працівника не знайдено. Оновіть список.');
    if (!employee.IsActive) throw new ParkingValidationError('Вибраний працівник неактивний. Оберіть іншого.');
    const SpotId = this.parseSpotId('SpotId' in input ? input.SpotId : null);
    return { Plate, CreatedBy: employee.Id, IsShared: false, Tips, SpotId, ...names, ...textFields };
  }

  getSpotRegistrationState(spotId: number | null, plate?: string): SpotRegistrationState {
    const SpotId = this.parseSpotId(spotId);
    const Plate = plate === undefined ? '' : this.parsePlatePayload({ Plate: plate }).Plate;
    const spots = this.spots.getAll();
    const Active = this.parkings.getRegistrationConflicts(Plate, SpotId).map(item => ({
      Id: item.Id, Plate: item.Plate,
      SpotName: spots.find(spot => spot.Id === item.SpotId)?.Name ?? 'Без паркомісця'
    }));
    return { SpotId: SpotId ?? '', Name: spots.find(spot => spot.Id === SpotId)?.Name ?? '', Active, RegistrationId: Utilities.getUuid() };
  }

  private confirmationIds(raw: unknown): string[] {
    // Accept the previous single-record API while new clients confirm the full set.
    const ids = typeof raw === 'string' ? (raw === '' ? [] : [raw]) : raw;
    if (!Array.isArray(ids) || ids.length > 2 || ids.some(id => typeof id !== 'string' || !id.trim() || id !== id.trim()) || new Set(ids).size !== ids.length) {
      throw new ParkingValidationError('[SPOT_CONFLICT] Некоректний список підтвердження. Оновіть дані.');
    }
    return ids;
  }

  registerParkingOnSpot(payload: unknown, previousId: string | string[], registrationId: string): SpotRegistrationResult {
    const ids = this.confirmationIds(previousId);
    if (typeof registrationId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(registrationId) || ids.includes(registrationId)) {
      throw new ParkingValidationError('[SPOT_CONFLICT] Некоректне підтвердження. Оновіть дані.');
    }
    return this.parkings.registerOnSpot(() => this.registrationValues(payload), ids, registrationId);
  }

  getSpotRegistrationStatus(registrationId: string, previousId: string | string[]): SpotRegistrationStatus {
    if (typeof registrationId !== 'string' || !registrationId.trim()) throw new ParkingValidationError('Некоректний ключ перевірки.');
    return this.parkings.getSpotRegistrationStatus(registrationId, this.confirmationIds(previousId));
  }

  createParking(payload: unknown): CreateParkingResult {
    const values = this.registrationValues(payload);
    const parking: ParkingRegistration = { Id: Utilities.getUuid(), CheckIn: new Date(), ...values };
    this.parkings.create(parking);
    return { Id: parking.Id, Plate: parking.Plate, CheckIn: parking.CheckIn.toISOString() };
  }
}
