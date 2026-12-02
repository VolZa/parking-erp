import type { DeleteParkingResult } from '../../shared/parking';
import { ParkingDeleteError } from '../repositories/ParkingRepository';
import type { SpotRegistrationState, SpotRegistrationResult, SpotRegistrationStatus } from '../../shared/parking';
import type { RegistrationSuggestions } from '../../shared/registrationSuggestions';
import { ParkingSpotReadError } from '../repositories/ParkingSpotRepository';
import type { ParkingStatusFilter, CheckoutParkingResult, CreateParkingResult, UpdateParkingResult, ParkingPrefill, ParkingEditData, ParkingSearchResult, RecentParking } from '../../shared/parking';
import { EmployeeReadError } from '../repositories/EmployeeRepository';
import { ParkingCheckoutError, ParkingWriteError, ParkingReadError, ParkingUpdateError } from '../repositories/ParkingRepository';
import { ParkingService, ParkingValidationError } from '../services/ParkingService';

export class ParkingController {
  constructor(private readonly service = new ParkingService()) {}

  getRecentParkings(): RecentParking[] {
    try {
      const records = this.service.getRecentParkings();
      return this.journalResponse(records, 'getRecentParkings');
    } catch (error: unknown) {
      console.error('[journal:controller]', error instanceof Error ?
        { name: error.name, message: error.message } : { type: typeof error });
      if (error instanceof ParkingReadError || error instanceof EmployeeReadError || error instanceof ParkingSpotReadError) throw new Error(error.message);
      throw new Error('Не вдалося завантажити журнал паркувань. Спробуйте пізніше.');
    }
  }

  searchParkings(plateQuery: string, filter?: ParkingStatusFilter, checkInDate?: string, limit?: number, offset?: number, snapshot?: string): ParkingSearchResult {
    try {
      const result = this.service.searchParkings(plateQuery, filter, checkInDate, limit, offset, snapshot);
      return { ...result, records: this.journalResponse(result.records, 'searchParkings') };
    } catch (error: unknown) {
      console.error('[journal:search]', error instanceof Error ?
        { name: error.name, message: error.message } : { type: typeof error });
      if (error instanceof ParkingReadError || error instanceof EmployeeReadError || error instanceof ParkingSpotReadError ||
          error instanceof ParkingValidationError) throw new Error(error.message);
      throw new Error('Не вдалося виконати пошук паркувань. Спробуйте пізніше.');
    }
  }

  private journalResponse(records: RecentParking[], operation: string): RecentParking[] {
    // Keep null keys explicit. JSON transport preserves null; it only omits undefined object fields.
    const response = JSON.parse(JSON.stringify(records)) as RecentParking[];
    const first = response[0];
    console.info('[journal:response]', JSON.stringify({ contract: 'journal-010a1', operation, count: response.length,
      fields: first ? Object.keys(first) : [],
      types: first ? Object.fromEntries(['SpotId', 'Tips', 'Phones', 'StatedDuration', 'LastName', 'FirstName', 'MiddleName', 'CheckIn', 'CheckOut']
        .map(field => {
          const value = (first as unknown as Record<string, unknown>)[field];
          return [field, !Object.prototype.hasOwnProperty.call(first, field) ? 'missing' : value === null ? 'null' : typeof value];
        })) : {} }));
    return response;
  }

  getRegistrationSuggestions(plateQuery: string, exactPlate = false): RegistrationSuggestions {
    try {
      return this.service.getRegistrationSuggestions(plateQuery, exactPlate);
    } catch (error: unknown) {
      if (error instanceof ParkingValidationError || error instanceof ParkingReadError || error instanceof ParkingSpotReadError) {
        throw new Error(error.message);
      }
      throw new Error('Не вдалося завантажити історичні підказки.');
    }
  }

  getParkingForEdit(id: string): ParkingEditData {
    try {
      return this.service.getParkingForEdit(id);
    } catch (error: unknown) {
      if (error instanceof ParkingValidationError || error instanceof ParkingReadError) throw new Error(error.message);
      throw new Error('Не вдалося відкрити паркування для редагування.');
    }
  }

  getParkingById(id: string): ParkingPrefill {
    try {
      return this.service.getParkingById(id);
    } catch (error: unknown) {
      if (error instanceof ParkingValidationError || error instanceof ParkingReadError) throw new Error(error.message);
      throw new Error('Не вдалося завантажити попереднє паркування. Спробуйте пізніше.');
    }
  }

  deleteParking(id: string): DeleteParkingResult {
    try { return this.service.deleteParking(id); }
    catch (error: unknown) {
      if (error instanceof ParkingValidationError || error instanceof ParkingDeleteError) throw new Error(error.message);
      throw new Error('[DELETE_UNCERTAIN] Запис міг бути видалений. Оновіть журнал перед повторною спробою.');
    }
  }

  checkoutParking(id: string): CheckoutParkingResult {
    try {
      return this.service.checkoutParking(id);
    } catch (error: unknown) {
      if (error instanceof ParkingValidationError || error instanceof ParkingCheckoutError) throw new Error(error.message);
      throw new Error('Не вдалося підтвердити вибуття. Операція могла виконатися. Оновіть журнал перед повторною спробою.');
    }
  }

  updateParking(payload: unknown): UpdateParkingResult {
    try {
      return this.service.updateParking(payload);
    } catch (error: unknown) {
      if (error instanceof ParkingValidationError || error instanceof ParkingUpdateError || error instanceof ParkingSpotReadError) {
        throw new Error(error.message);
      }
      throw new Error('Не вдалося оновити паркування. Перевірте запис перед повторною спробою.');
    }
  }

  getSpotRegistrationState(spotId: number | null, plate?: string): SpotRegistrationState {
    try { return this.service.getSpotRegistrationState(spotId, plate); }
    catch (error: unknown) { throw this.spotRegistrationError(error); }
  }

  registerParkingOnSpot(payload: unknown, previousId: string | string[], registrationId: string): SpotRegistrationResult {
    try { return this.service.registerParkingOnSpot(payload, previousId, registrationId); }
    catch (error: unknown) { throw this.spotRegistrationError(error); }
  }

  getSpotRegistrationStatus(registrationId: string, previousId: string | string[]): SpotRegistrationStatus {
    try { return this.service.getSpotRegistrationStatus(registrationId, previousId); }
    catch { throw new Error('Не вдалося перевірити результат. Оновіть журнал і перевірте записи.'); }
  }

  private spotRegistrationError(error: unknown): Error {
    if (error instanceof ParkingValidationError || error instanceof EmployeeReadError || error instanceof ParkingSpotReadError) {
      return new Error('[SPOT_VALIDATION] ' + error.message);
    }
    if (error instanceof ParkingWriteError || error instanceof ParkingReadError) return new Error(error.message);
    return new Error('[SPOT_UNCERTAIN] Не вдалося підтвердити реєстрацію. Перевірте фактичний стан записів перед повторною спробою.');
  }

  createParking(payload: unknown): CreateParkingResult {
    try {
      return this.service.createParking(payload);
    } catch (error: unknown) {
      if (error instanceof ParkingValidationError || error instanceof ParkingWriteError ||
          (error instanceof EmployeeReadError || error instanceof ParkingSpotReadError)) throw new Error(error.message);
      throw new Error('Не вдалося зареєструвати автомобіль. Перевірте журнал перед повторною спробою.');
    }
  }
}
