import type { Employee } from '../models/Employee';

import { getSpreadsheetId, SpreadsheetConfigurationError } from '../config';
const REQUIRED_HEADERS = ['Id', 'Name', 'Role', 'IsActive'] as const;

/** Only these deliberately authored messages may cross the RPC boundary. */
export class EmployeeReadError extends Error {}

export class EmployeeRepository {
  getAll(): Employee[] {
    let sheet: GoogleAppsScript.Spreadsheet.Sheet | null;
    try {
      sheet = SpreadsheetApp.openById(getSpreadsheetId()).getSheetByName('Employees');
    } catch (error: unknown) {
      if (error instanceof SpreadsheetConfigurationError) throw new EmployeeReadError(error.message);
      throw new EmployeeReadError('Не вдалося відкрити таблицю працівників. Перевірте доступ до Google Sheets.');
    }
    if (!sheet) {
      throw new EmployeeReadError('У таблиці відсутній аркуш Employees.');
    }

    let rows: unknown[][];
    try {
      rows = sheet.getDataRange().getValues();
    } catch {
      throw new EmployeeReadError('Не вдалося прочитати аркуш Employees. Спробуйте пізніше.');
    }
    const headers = (rows[0] ?? []).map(value => typeof value === 'string' ? value.trim() : '');
    for (const header of REQUIRED_HEADERS) {
      const count = headers.filter(value => value === header).length;
      if (count !== 1) {
        throw new EmployeeReadError(`Некоректні заголовки Employees: стовпець ${header} має бути присутній рівно один раз у першому рядку.`);
      }
    }
    const indexes = REQUIRED_HEADERS.map(header => headers.indexOf(header));
    const employees: Employee[] = [];
    const ids = new Set<number>();
    rows.slice(1).forEach((row, offset) => {
      const [Id, rawName, Role, IsActive] = indexes.map(index => row[index]);
      if ([Id, rawName, Role, IsActive].every(value => value === '' || value === null || value === undefined)) return;
      if (typeof Id !== 'number' || !Number.isSafeInteger(Id) || ids.has(Id) ||
          typeof rawName !== 'string' || !rawName.trim() ||
          (Role !== 'admin' && Role !== 'attendant') || typeof IsActive !== 'boolean') {
        throw new EmployeeReadError(`Некоректні дані Employees у рядку ${offset + 2}. Перевірте унікальний цілий Id, Name, Role та логічне IsActive.`);
      }
      ids.add(Id);
      employees.push({ Id, Name: rawName.trim(), Role, IsActive });
    });
    return employees;
  }
}
