import type { ParkingSpot, ParkingSpotOccupancy } from '../../shared/parkingSpot';
import { ParkingSpotReadError } from '../repositories/ParkingSpotRepository';
import { ParkingSpotService } from '../services/ParkingSpotService';

export class ParkingSpotController {
  constructor(private readonly service = new ParkingSpotService()) {}

  getParkingSpotOccupancy(): ParkingSpotOccupancy[] {
    try {
      return this.service.getParkingSpotOccupancy();
    } catch {
      throw new Error('Не вдалося завантажити зайнятість паркомісць. Спробуйте відкрити список ще раз.');
    }
  }

  getParkingSpots(): ParkingSpot[] {
    try {
      return this.service.getParkingSpots();
    } catch (error: unknown) {
      throw new Error(error instanceof ParkingSpotReadError ? error.message :
        'Не вдалося завантажити паркомісця. Спробуйте пізніше.');
    }
  }
}
