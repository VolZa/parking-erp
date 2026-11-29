/** Minimal parking spot directory entry and transport DTO. */
export interface ParkingSpot {
  Id: number;
  Name: string;
}

/** Current occupancy only; journal identifiers and personal fields are not exposed. */
export interface ParkingSpotOccupancy extends ParkingSpot {
  Plates: string[];
  Conflict: boolean;
}
