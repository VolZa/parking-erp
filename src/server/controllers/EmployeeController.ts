import type { EmployeeOption } from '../../shared/employee';
import { EmployeeReadError } from '../repositories/EmployeeRepository';
import { EmployeeService } from '../services/EmployeeService';

export class EmployeeController {
  constructor(private readonly service = new EmployeeService()) {}

  getActiveEmployees(): EmployeeOption[] {
    try {
      return this.service.getActiveEmployees();
    } catch (error: unknown) {
      throw new Error(error instanceof EmployeeReadError
        ? error.message
        : 'Не вдалося завантажити працівників. Спробуйте пізніше.');
    }
  }
}
