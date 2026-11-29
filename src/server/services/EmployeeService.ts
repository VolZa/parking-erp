import type { EmployeeOption } from '../../shared/employee';
import { EmployeeRepository } from '../repositories/EmployeeRepository';

export class EmployeeService {
  constructor(private readonly repository = new EmployeeRepository()) {}

  getActiveEmployees(): EmployeeOption[] {
    return this.repository.getAll()
      .filter(employee => employee.IsActive)
      .map(({ Id, Name }) => ({ Id, Name }));
  }
}
