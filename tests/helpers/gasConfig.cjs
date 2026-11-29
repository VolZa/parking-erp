// Local GAS stub only: never reads a real property, spreadsheet or credential.
exports.PropertiesService = {
  getScriptProperties: () => ({ getProperty: name => name === 'SPREADSHEET_ID' ? 'test-spreadsheet' : null })
};
