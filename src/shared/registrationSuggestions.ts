import type { ParkingPrefill } from './parking';

export const REGISTRATION_SUGGESTION_FIELDS = [
  'Plate',
  'SpotId',
  'Tips',
  'StatedDuration',
  'Brand',
  'Model',
  'FullName',
  'Room',
  'Phones',
  'Notes',
] as const;
export type RegistrationSuggestionField =
  (typeof REGISTRATION_SUGGESTION_FIELDS)[number];
export interface RegistrationSuggestion {
  value: string | number;
  label: string;
  parkingId: string;
}
export type RegistrationSuggestions = Record<
  RegistrationSuggestionField,
  RegistrationSuggestion[]
>;
export interface RegistrationHistoryRecord extends ParkingPrefill {
  Id: string;
  CheckIn: string;
  Tips: number | null;
}
