import type { DeleteParkingResult } from '../shared/parking';
import type { SpotRegistrationState, SpotRegistrationResult, SpotRegistrationStatus } from '../shared/parking';
import type { RegistrationSuggestions } from '../shared/registrationSuggestions';
import { ParkingSpotController } from './controllers/ParkingSpotController';
import type { ParkingSpot, ParkingSpotOccupancy } from '../shared/parkingSpot';
import { ParkingController } from './controllers/ParkingController';
import type { ParkingStatusFilter, CheckoutParkingResult, CreateParkingResult, UpdateParkingResult, ParkingPrefill, ParkingEditData, ParkingSearchResult, RecentParking } from '../shared/parking';
import { EmployeeController } from './controllers/EmployeeController';
import type { EmployeeOption } from '../shared/employee';

export function testConnection(): string {
  return 'Parking GAS is working';
}

export function doGet(): GoogleAppsScript.HTML.HtmlOutput {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Parking ERP')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

export function getActiveEmployees(): EmployeeOption[] {
  return new EmployeeController().getActiveEmployees();
}

export function createParking(payload: unknown): CreateParkingResult {
  return new ParkingController().createParking(payload);
}

export function getRecentParkings(): RecentParking[] {
  const records = new ParkingController().getRecentParkings();
  logJournalReturn_(records, 'getRecentParkings', 'entry-return');
  return records;
}

export function searchParkings(plateQuery: string, filter?: ParkingStatusFilter, checkInDate?: string, limit?: number, offset?: number, snapshot?: string): ParkingSearchResult {
  const result = new ParkingController().searchParkings(plateQuery, filter, checkInDate, limit, offset, snapshot);
  logJournalReturn_(result.records, 'searchParkings', 'entry-return');
  return result;
}

export function getParkingSpots(): ParkingSpot[] {
  return new ParkingSpotController().getParkingSpots();
}

export function getParkingById(id: string): ParkingPrefill {
  return new ParkingController().getParkingById(id);
}

export function getRegistrationSuggestions(plateQuery: string, exactPlate = false): RegistrationSuggestions {
  return new ParkingController().getRegistrationSuggestions(plateQuery, exactPlate);
}

export function updateParking(payload: unknown): UpdateParkingResult {
  return new ParkingController().updateParking(payload);
}

export function getParkingForEdit(id: string): ParkingEditData {
  return new ParkingController().getParkingForEdit(id);
}

/** Temporary diagnostics only: never log record values or change the response. */
export function logJournalReturn_(records: RecentParking[], operation: string,
  stage: 'entry-return' | 'global-return'): void {
  const first = records[0];
  console.info('[journal:' + stage + ']', JSON.stringify({
    build: 'TASK-010A.2-spotid-v1', operation, count: records.length,
    hasFirstRecord: first !== undefined,
    hasOwnSpotId: first !== undefined && Object.prototype.hasOwnProperty.call(first, 'SpotId'),
    spotIdType: typeof first?.SpotId,
    spotIdIsNull: first !== undefined && first.SpotId === null
  }));
}

export function checkoutParking(id: string): CheckoutParkingResult {
  return new ParkingController().checkoutParking(id);
}

export function getParkingSpotOccupancy(): ParkingSpotOccupancy[] {
  return new ParkingSpotController().getParkingSpotOccupancy();
}

export function getSpotRegistrationState(spotId: number | null, plate?: string): SpotRegistrationState {
  return new ParkingController().getSpotRegistrationState(spotId, plate);
}
export function registerParkingOnSpot(payload: unknown, previousId: string | string[], registrationId: string): SpotRegistrationResult {
  return new ParkingController().registerParkingOnSpot(payload, previousId, registrationId);
}
export function getSpotRegistrationStatus(registrationId: string, previousId: string | string[]): SpotRegistrationStatus {
  return new ParkingController().getSpotRegistrationStatus(registrationId, previousId);
}

export function deleteParking(id: string): DeleteParkingResult {
  return new ParkingController().deleteParking(id);
}
