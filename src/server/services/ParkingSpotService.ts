import { ParkingRepository } from '../repositories/ParkingRepository';
import type { ParkingSpot, ParkingSpotOccupancy } from '../../shared/parkingSpot';
import { ParkingSpotRepository } from '../repositories/ParkingSpotRepository';

export class ParkingSpotService {
  constructor(private readonly repository = new ParkingSpotRepository(),
    private readonly parkings = new ParkingRepository()) {}

  getParkingSpotOccupancy(): ParkingSpotOccupancy[] {
    const spots = this.repository.getAll();
    const assignments = this.parkings.getActiveSpotAssignments();
    const plates = new Map<number, string[]>();
    for (const assignment of assignments) {
      const list = plates.get(assignment.SpotId) ?? [];
      list.push(assignment.Plate);
      plates.set(assignment.SpotId, list);
    }
    // Preserve the physical directory order, including numeric Id = 0.
    return spots.map(spot => {
      const Plates = plates.get(spot.Id) ?? [];
      return { ...spot, Plates, Conflict: Plates.length > 1 };
    });
  }

  getParkingSpots(): ParkingSpot[] {
    return this.repository.getAll().sort((a, b) => a.Id - b.Id);
  }
}
