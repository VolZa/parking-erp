/** Configuration stays in GAS Script Properties, never in the client bundle or source constants. */
export class SpreadsheetConfigurationError extends Error {}

export function getSpreadsheetId(): string {
  const value = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (value === null || value.trim() === '') {
    throw new SpreadsheetConfigurationError('Не налаштовано SPREADSHEET_ID. Додайте непорожнє значення у властивості скрипту GAS (Script Properties).');
  }
  return value.trim();
}
