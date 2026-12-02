export const PARKING_TEXT_FIELDS = ['Brand', 'Model', 'Room', 'Phones', 'Notes', 'StatedDuration'] as const;
export type ParkingTextFields = Record<typeof PARKING_TEXT_FIELDS[number], string>;

/** Whitelist for copying a previous registration; excludes its identity and accounting fields. */
export interface ParkingPrefill extends ParkingTextFields {
  Plate: string;
  SpotId: number | null;
  LastName: string;
  FirstName: string;
  MiddleName: string;
}

export interface CreateParkingPayload extends Partial<ParkingTextFields> {
  Plate: string;
  EmployeeId: number;
  SpotId?: number | null;
  FullName?: string;
  Tips?: number | null;
}

export interface ParkingRegistration extends ParkingTextFields {
  Id: string;
  Plate: string;
  CheckIn: Date;
  CreatedBy: number;
  IsShared: false;
  Tips: number | null;
  SpotId: number | null;
  LastName: string;
  FirstName: string;
  MiddleName: string;
}

/** Only serializable values cross the google.script.run boundary. */
export interface CreateParkingResult {
  Id: string;
  Plate: string;
  CheckIn: string;
}

export interface ParkingJournalRecord {
  Brand: string;
  Model: string;
  SpotId: number | null;
  Tips: number | null;
  StatedDuration: string;
  LastName: string;
  FirstName: string;
  MiddleName: string;
  Phones: string;
  Id: string;
  Plate: string;
  CheckIn: string;
  /** Required transport key: empty string for no departure, otherwise an ISO date string. */
  CheckOut: string;
  CreatedBy: number | string;
  Room: string;
}

/** Journal transport uses empty strings for absent spot/tips; internal/read-for-edit models remain nullable. */
export interface RecentParking extends Omit<ParkingJournalRecord, 'SpotId' | 'Tips'> {
  SpotId: number | '';
  Tips: number | '';
  SpotName: string;
  CreatedByName: string;
}

/** Search records use the journal DTO; metadata describes the protective limit. */
export interface ParkingSearchResult {
  records: RecentParking[];
  totalCount: number;
  limit: number;
  hasMore: boolean;
  /** Decimal string for all arrivals on the selected date, independent of plate/status/limit. */
  tipsTotal?: string;
  /** Present for explicit pagination. Reuse snapshot when requesting the next offset. */
  offset?: number;
  snapshot?: string;
}

/** Full replacement of editable values only. Use empty strings/null to clear optional values. */
export interface UpdateParkingPayload extends ParkingTextFields {
  Id: string;
  Plate: string;
  SpotId: number | null;
  Tips: number | null;
  FullName: string;
}

export type ParkingUpdateValues = Pick<ParkingRegistration,
  'Plate' | 'SpotId' | 'Tips' | 'LastName' | 'FirstName' | 'MiddleName' | keyof ParkingTextFields>;

export interface UpdateParkingResult {
  Id: string;
  Plate: string;
  Updated: true;
}

/** Read-only edit snapshot. Separate from creation prefill, which intentionally excludes Tips/Id. */
export interface ParkingEditData extends ParkingPrefill {
  Id: string;
  Tips: number | null;
}

export interface CheckoutParkingResult {
  Id: string;
  CheckOut: string;
}

/** Journal status follows CheckOut only; omitted filters retain legacy API behavior. */
export type ParkingStatusFilter = 'parked' | 'departed' | 'all';

export type ParkingRegistrationValues = Omit<ParkingRegistration, 'Id' | 'CheckIn'>;
export interface SpotRegistrationState {
  SpotId: number | "";
  Name: string;
  Active: { Id: string; Plate: string; SpotName?: string }[];
  RegistrationId: string;
}
export interface SpotRegistrationResult extends CreateParkingResult {
  Closed: { Id: string; CheckOut: string }[];
  ReplacedId: string;
  ReplacedCheckOut: string;
}
export interface SpotRegistrationStatus {
  NewFound: boolean;
  NewId: string;
  NewPlate: string;
  NewCheckIn: string;
  Previous: { Id: string; Found: boolean; CheckOut: string }[];
  PreviousFound: boolean;
  PreviousCheckOut: string;
}

export interface DeleteParkingResult { Id: string; Deleted: true; }
