import type { ParkingSpot } from '../../shared/parkingSpot';
import { getSpreadsheetId, SpreadsheetConfigurationError } from '../config';

export class ParkingSpotReadError extends Error {}

export class ParkingSpotRepository {
  getAll(): ParkingSpot[] {
    let rows: unknown[][];
    try {
      const sheet = SpreadsheetApp.openById(getSpreadsheetId()).getSheetByName('ParkingSpots');
      if (!sheet) throw new ParkingSpotReadError('У таблиці відсутній аркуш ParkingSpots.');
      rows = sheet.getDataRange().getValues();
    } catch (error: unknown) {
      if (error instanceof SpreadsheetConfigurationError) throw new ParkingSpotReadError(error.message);
      if (error instanceof ParkingSpotReadError) throw error;
      throw new ParkingSpotReadError('Не вдалося прочитати довідник паркомісць. Перевірте доступ до Google Sheets.');
    }
    const headers = (rows[0] ?? []).map(value => typeof value === 'string' ? value.trim() : '');
    for (const header of ['Id', 'Name']) {
      if (headers.filter(value => value === header).length !== 1) {
        throw new ParkingSpotReadError('Некоректні заголовки ParkingSpots: стовпець ' + header +
          ' має бути присутній рівно один раз у першому рядку.');
      }
    }
    const ids = new Set<number>();
    const spots: ParkingSpot[] = [];
    rows.slice(1).forEach((row, offset) => {
      const Id = row[headers.indexOf('Id')];
      const Name = row[headers.indexOf('Name')];
      if ([Id, Name].every(value => value === '' || value === null || value === undefined)) return;
      if (typeof Id !== 'number' || !Number.isSafeInteger(Id) || ids.has(Id) ||
          typeof Name !== 'string' || !Name.trim()) {
        throw new ParkingSpotReadError('Некоректні дані ParkingSpots у рядку ' + (offset + 2) +
          '. Перевірте унікальний цілий Id та непорожній Name.');
      }
      ids.add(Id);
      spots.push({ Id, Name: Name.trim() });
    });
    return spots;
  }
}
