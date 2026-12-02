import { attachCardDeletion } from './parkingDeletion';
import type { SpotRegistrationState } from '../../shared/parking';
import { roomCategory, formatUkraineTime, plannedDepartureDisplay, elapsedStay, vehicleDescription } from './parkingCard';
import { REGISTRATION_SUGGESTION_FIELDS } from '../../shared/registrationSuggestions';
import type { RegistrationSuggestions, RegistrationSuggestion, RegistrationSuggestionField } from '../../shared/registrationSuggestions';
import { PARKING_TEXT_FIELDS } from '../../shared/parking';
import type { ParkingSpot, ParkingSpotOccupancy } from '../../shared/parkingSpot';
import { attachPlateKeyboard } from './plateKeyboard';
import { normalizePlate } from '../../shared/normalizePlate';
// This module runs only in the browser. GAS supplies google.script.run.
import type { EmployeeOption } from '../../shared/employee';
import type { ParkingStatusFilter, CreateParkingPayload, CreateParkingResult, UpdateParkingPayload, ParkingPrefill, ParkingEditData, ParkingTextFields, ParkingSearchResult, RecentParking } from '../../shared/parking';

interface GasRunner {
  withSuccessHandler(handler: (response: unknown) => void): GasRunner;
  withFailureHandler(handler: (error: unknown) => void): GasRunner;
  testConnection(): void;
  getActiveEmployees(): void;
  getParkingSpots(): void;
  getParkingSpotOccupancy(): void;
  getRecentParkings(): void;
  checkoutParking(id: string): void;
  deleteParking(id: string): void;
  getParkingById(id: string): void;
  getParkingForEdit(id: string): void;
  getRegistrationSuggestions(plateQuery: string, exactPlate?: boolean): void;
  searchParkings(plateQuery: string, filter?: ParkingStatusFilter, checkInDate?: string, limit?: number, offset?: number, snapshot?: string): void;
  getSpotRegistrationState(spotId: number | null, plate: string): void;
  registerParkingOnSpot(payload: CreateParkingPayload, previousId: string[], registrationId: string): void;
  getSpotRegistrationStatus(registrationId: string, previousId: string[]): void;
  createParking(payload: CreateParkingPayload): void;
  updateParking(payload: UpdateParkingPayload): void;
}

declare const google: { script: { run: GasRunner } };

const buttonElement = document.getElementById('check-connection');
const statusElement = document.getElementById('connection-status');
if (!(buttonElement instanceof HTMLButtonElement) || !(statusElement instanceof HTMLElement)) {
  throw new Error('Connection interface elements are missing');
}

const button: HTMLButtonElement = buttonElement;
const status: HTMLElement = statusElement;

function showResult(message: string, state: 'success' | 'error'): void {
  status.textContent = message;
  status.dataset.state = state;
  button.disabled = false;
  button.setAttribute('aria-busy', 'false');
}

function showError(error: unknown): void {
  let message = 'Не вдалося отримати відповідь сервера. Спробуйте ще раз.';
  if (typeof error === 'object' && error !== null && 'message' in error &&
      typeof error.message === 'string' && error.message.trim()) {
    message = error.message;
  }
  showResult(`Помилка: ${message}`, 'error');
}

button.addEventListener('click', () => {
  if (button.disabled) return;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  status.textContent = 'Очікуємо відповідь сервера…';
  status.dataset.state = 'pending';

  try {
    google.script.run
      .withSuccessHandler((response) => {
        if (typeof response !== 'string') {
          showError(new Error('Сервер повернув неочікувану відповідь.'));
          return;
        }
        showResult(response, 'success');
      })
      .withFailureHandler(showError)
      .testConnection();
  } catch (error: unknown) {
    showError(error);
  }
});

const employeeSelect = document.getElementById('employee-select');
const employeeStatus = document.getElementById('employee-status');
if (!(employeeSelect instanceof HTMLSelectElement) || !(employeeStatus instanceof HTMLElement)) {
  throw new Error('Employee interface elements are missing');
}
const select: HTMLSelectElement = employeeSelect;
const directoryStatus: HTMLElement = employeeStatus;

function updateDirectoryAppearance(field: HTMLSelectElement): void {
  field.dataset.empty = String(field.value === '');
}
select.dataset.state = 'pending';
updateDirectoryAppearance(select);

// Never display raw RPC errors: infrastructure messages may contain server details.
function showEmployeeError(): void {
  select.replaceChildren(new Option('Помилка', ''));
  select.disabled = true;
  select.setAttribute('aria-busy', 'false');
  directoryStatus.textContent = 'Не вдалося завантажити працівників. Перевірте налаштування таблиці та доступ до неї або спробуйте пізніше.';
  directoryStatus.dataset.state = 'error';
  select.dataset.state = 'error';
  updateDirectoryAppearance(select);
  registerButton.disabled = true;
}

function isEmployeeOption(value: unknown): value is EmployeeOption {
  if (typeof value !== 'object' || value === null) return false;
  return 'Id' in value && typeof value.Id === 'number' && Number.isSafeInteger(value.Id) &&
    'Name' in value && typeof value.Name === 'string' && value.Name.trim().length > 0;
}

function showEmployees(response: unknown): void {
  if (!Array.isArray(response) || !response.every(isEmployeeOption) ||
      new Set(response.map(employee => employee.Id)).size !== response.length) {
    showEmployeeError();
    return;
  }
  select.replaceChildren(new Option(response.length ? 'Працівник' : 'Немає працівників', ''));
  response.forEach(employee => select.add(new Option(employee.Name, String(employee.Id))));
  select.disabled = response.length === 0;
  select.setAttribute('aria-busy', 'false');
  directoryStatus.textContent = response.length ? 'Список працівників завантажено.' : 'Активних працівників не знайдено.';
  directoryStatus.dataset.state = 'success';
  select.dataset.state = 'success';
  updateDirectoryAppearance(select);
  registerButton.disabled = response.length === 0 || mode !== 'registration' || operation.kind !== 'create' || submitting || selectionPending;
}


const formElement = document.getElementById('parking-form');
const plateElement = document.getElementById('parking-plate');
const registerElement = document.getElementById('register-parking');
const parkingStatusElement = document.getElementById('parking-status');
if (!(formElement instanceof HTMLFormElement) || !(plateElement instanceof HTMLInputElement) ||
    !(registerElement instanceof HTMLButtonElement) || !(parkingStatusElement instanceof HTMLElement)) {
  throw new Error('Parking interface elements are missing');
}
const parkingForm: HTMLFormElement = formElement;
const plateInput: HTMLInputElement = plateElement;
const plateKeyboard = attachPlateKeyboard(plateInput, document.getElementById('plate-keyboard'));
const registerButton: HTMLButtonElement = registerElement;
const parkingStatus: HTMLElement = parkingStatusElement;
type FormOperation = { kind: 'create' } | { kind: 'edit'; id: string };
type EditDraft = { Plate: string; SpotId: string; Tips: string; FullName: string; fields: ParkingTextFields };
let operation: FormOperation = { kind: 'create' };
let editDraft: EditDraft | null = null;
let editSearchPlate = '';
let editRequest = 0;
let editLoading = false;
let submitting = false;
let createAttempt = 0;
let spotOutcomePending = false;
let pendingSpotRegistration: { payload: CreateParkingPayload; previousId: string[]; registrationId: string } | null = null;
const replacementPanelElement = document.getElementById('spot-replacement-confirmation');
const replacementMessageElement = document.getElementById('spot-replacement-message');
const replacementCancelElement = document.getElementById('cancel-spot-replacement');
const replacementConfirmElement = document.getElementById('confirm-spot-replacement');
const replacementCheckElement = document.getElementById('check-spot-registration');
if (!(replacementPanelElement instanceof HTMLElement) || !(replacementMessageElement instanceof HTMLElement) ||
    !(replacementCancelElement instanceof HTMLButtonElement) || !(replacementConfirmElement instanceof HTMLButtonElement) ||
    !(replacementCheckElement instanceof HTMLButtonElement)) throw new Error('Spot registration controls are missing');
const replacementPanel: HTMLElement = replacementPanelElement;
const replacementMessage: HTMLElement = replacementMessageElement;
const replacementCancel: HTMLButtonElement = replacementCancelElement;
const replacementConfirm: HTMLButtonElement = replacementConfirmElement;
const replacementCheck: HTMLButtonElement = replacementCheckElement;
let selectionRequest = 0;
let selectionPending = false;
let suggestionsSuppressed = false;
let selectedPlate: string | null = null;
let spotsLoading = true;
let availableSpots: ParkingSpot[] = [];
type ParkingMode = 'search' | 'registration';
let mode: ParkingMode = 'search';
let plateLocation: ParkingMode | undefined;
const searchModeElement = document.getElementById('mode-search');
const registrationModeElement = document.getElementById('mode-registration');
const employeeControlsElement = document.getElementById('employee-controls');
if (!(searchModeElement instanceof HTMLButtonElement) ||
    !(registrationModeElement instanceof HTMLButtonElement) ||
    !(employeeControlsElement instanceof HTMLElement)) throw new Error('Parking mode elements are missing');
const searchModeButton: HTMLButtonElement = searchModeElement;
const registrationModeButton: HTMLButtonElement = registrationModeElement;
const employeeControls: HTMLElement = employeeControlsElement;

const spotControlsElement = document.getElementById('parking-spot-controls');
const spotSelectElement = document.getElementById('parking-spot-select');
const spotStatusElement = document.getElementById('parking-spot-status');
if (!(spotControlsElement instanceof HTMLElement) || !(spotSelectElement instanceof HTMLSelectElement) ||
    !(spotStatusElement instanceof HTMLElement)) throw new Error('Parking spot elements are missing');
const spotControls: HTMLElement = spotControlsElement;
const spotSelect: HTMLSelectElement = spotSelectElement;
const spotStatus: HTMLElement = spotStatusElement;
spotSelect.dataset.state = 'pending';
updateDirectoryAppearance(spotSelect);

function showSpotError(): void {
  spotsLoading = false;
  availableSpots = [];
  spotSelect.replaceChildren(new Option('Помилка', ''));
  spotSelect.disabled = true;
  spotSelect.setAttribute('aria-busy', 'false');
  spotStatus.textContent = 'Не вдалося завантажити довідник паркомісць. Спробуйте оновити сторінку.';
  spotStatus.dataset.state = 'error';
  spotSelect.dataset.state = 'error';
  updateDirectoryAppearance(spotSelect);
}

function isParkingSpot(value: unknown): value is ParkingSpot {
  return typeof value === 'object' && value !== null &&
    'Id' in value && typeof value.Id === 'number' && Number.isSafeInteger(value.Id) &&
    'Name' in value && typeof value.Name === 'string' && value.Name.trim().length > 0;
}

function showSpots(response: unknown): void {
  if (!Array.isArray(response) || !response.every(isParkingSpot) ||
      new Set(response.map(spot => spot.Id)).size !== response.length) {
    showSpotError(); return;
  }
  spotsLoading = false;
  availableSpots = response;
  spotSelect.replaceChildren(new Option('Паркомісце', ''));
  response.forEach(spot => spotSelect.add(new Option(spot.Name, String(spot.Id))));
  spotSelect.disabled = response.length === 0;
  spotSelect.setAttribute('aria-busy', 'false');
  spotStatus.textContent = response.length ? 'Довідник паркомісць завантажено.' : 'Довідник паркомісць порожній.';
  spotStatus.dataset.state = 'success';
  spotSelect.dataset.state = 'success';
  updateDirectoryAppearance(spotSelect);
}

const fullNameControlsElement = document.getElementById('full-name-controls');
const fullNameElement = document.getElementById('parking-full-name');
if (!(fullNameControlsElement instanceof HTMLElement) || !(fullNameElement instanceof HTMLInputElement)) {
  throw new Error('Full name interface elements are missing');
}
const fullNameControls: HTMLElement = fullNameControlsElement;
const fullNameInput: HTMLInputElement = fullNameElement;

const extraControlsElement = document.getElementById('parking-extra-controls');
if (!(extraControlsElement instanceof HTMLElement)) throw new Error('Extra parking controls are missing');
const extraControls: HTMLElement = extraControlsElement;
const extraInputs = {} as Record<typeof PARKING_TEXT_FIELDS[number], HTMLInputElement>;
for (const field of PARKING_TEXT_FIELDS) {
  const input = document.getElementById('parking-' + field.toLowerCase());
  if (!(input instanceof HTMLInputElement)) throw new Error('Extra parking input is missing: ' + field);
  extraInputs[field] = input;
}

const tipsControlsElement = document.getElementById('tips-controls');
const tipsElement = document.getElementById('parking-tips');
if (!(tipsControlsElement instanceof HTMLElement) || !(tipsElement instanceof HTMLInputElement)) {
  throw new Error('Tips interface elements are missing');
}
const tipsControls: HTMLElement = tipsControlsElement;
const tipsInput: HTMLInputElement = tipsElement;

function updateRoomAppearance(): void {
  const category = roomCategory(extraInputs.Room.value);
  parkingForm.classList.toggle('room-low', category === 'room-low');
  parkingForm.classList.toggle('room-high', category === 'room-high');
}

const journalSectionElement = document.getElementById('parking-journal');
const suggestionsStatusElement = document.getElementById('registration-suggestions-status');
if (!(journalSectionElement instanceof HTMLElement) || !(suggestionsStatusElement instanceof HTMLElement)) {
  throw new Error('Suggestion interface elements are missing');
}
const journalSection: HTMLElement = journalSectionElement;
const suggestionsStatus: HTMLElement = suggestionsStatusElement;
const suggestionLists = {} as Record<RegistrationSuggestionField, HTMLElement>;
let suggestionsRequest = 0;
for (const field of REGISTRATION_SUGGESTION_FIELDS) {
  const list = document.getElementById('suggestions-' + field);
  if (!(list instanceof HTMLElement)) throw new Error('Suggestion list is missing: ' + field);
  suggestionLists[field] = list;
}

const plateControlsElement = document.getElementById('plate-controls');
const registrationPlateSlotElement = document.getElementById('registration-plate-slot');
const journalPlateSlotElement = document.getElementById('journal-plate-slot');
const occupiedButtonElement = document.getElementById('spots-occupied');
const freeButtonElement = document.getElementById('spots-free');
const occupancyPanelElement = document.getElementById('spot-occupancy-panel');
const occupancyStatusElement = document.getElementById('spot-occupancy-status');
const occupancyListElement = document.getElementById('spot-occupancy-list');
if (!(plateControlsElement instanceof HTMLElement) || !(registrationPlateSlotElement instanceof HTMLElement) ||
    !(journalPlateSlotElement instanceof HTMLElement) || !(occupiedButtonElement instanceof HTMLButtonElement) ||
    !(freeButtonElement instanceof HTMLButtonElement) || !(occupancyPanelElement instanceof HTMLElement) ||
    !(occupancyStatusElement instanceof HTMLElement) || !(occupancyListElement instanceof HTMLElement)) {
  throw new Error('Spot occupancy interface elements are missing');
}
const plateControls: HTMLElement = plateControlsElement;
const registrationPlateSlot: HTMLElement = registrationPlateSlotElement;
const journalPlateSlot: HTMLElement = journalPlateSlotElement;
const occupancyButtons = { occupied: occupiedButtonElement, free: freeButtonElement };
const occupancyPanel: HTMLElement = occupancyPanelElement;
const occupancyStatus: HTMLElement = occupancyStatusElement;
const occupancyList: HTMLElement = occupancyListElement;
let occupancyView: 'occupied' | 'free' | null = null;
let occupancyRequest = 0;

function closeOccupancy(): void {
  ++occupancyRequest;
  occupancyView = null;
  occupancyPanel.hidden = true;
  occupancyPanel.setAttribute('aria-busy', 'false');
  occupancyStatus.textContent = '';
  occupancyList.replaceChildren();
  for (const button of Object.values(occupancyButtons)) {
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-expanded', 'false');
  }
}

function validOccupancy(value: unknown): value is ParkingSpotOccupancy[] {
  if (!Array.isArray(value)) return false;
  return value.every(item => isParkingSpot(item) && 'Plates' in item && Array.isArray(item.Plates) &&
    item.Plates.every(plate => typeof plate === 'string' && plate.trim()) &&
    'Conflict' in item && item.Conflict === (item.Plates.length > 1)) &&
    new Set(value.map(item => item.Id)).size === value.length;
}

for (const view of ['occupied', 'free'] as const) {
  occupancyButtons[view].addEventListener('click', () => {
    if (mode !== 'search') return;
    if (occupancyView === view) { closeOccupancy(); return; }
    const request = ++occupancyRequest;
    occupancyView = view;
    for (const key of ['occupied', 'free'] as const) {
      occupancyButtons[key].setAttribute('aria-pressed', String(key === view));
      occupancyButtons[key].setAttribute('aria-expanded', String(key === view));
    }
    occupancyPanel.hidden = false;
    occupancyPanel.setAttribute('aria-busy', 'true');
    occupancyList.replaceChildren();
    occupancyStatus.textContent = 'Завантажуємо паркомісця…';
    occupancyStatus.dataset.state = 'pending';
    const current = (): boolean => request === occupancyRequest && occupancyView === view && mode === 'search';
    const failure = (): void => {
      if (!current()) return;
      occupancyList.replaceChildren();
      occupancyStatus.textContent = 'Не вдалося завантажити паркомісця. Закрийте й повторно відкрийте список.';
      occupancyStatus.dataset.state = 'error';
      occupancyPanel.setAttribute('aria-busy', 'false');
    };
    try {
      google.script.run.withSuccessHandler(response => {
        if (!current()) return;
        try {
          if (!validOccupancy(response)) { failure(); return; }
          const spots = response.filter(spot => view === 'occupied' ? spot.Plates.length > 0 : spot.Plates.length === 0);
          const items = spots.map(spot => {
            const item = document.createElement('li');
            item.textContent = spot.Name + (view === 'occupied' ? ' — ' + spot.Plates.join(', ') : '');
            if (spot.Conflict) {
              item.className = 'spot-conflict';
              const warning = document.createElement('span');
              warning.textContent = ' ⚠ Конфлікт: кілька активних паркувань';
              item.append(warning);
            }
            return item;
          });
          occupancyList.replaceChildren(...items);
          occupancyStatus.textContent = spots.length ? '' : view === 'occupied' ? 'Зайнятих паркомісць немає.' : 'Вільних паркомісць немає.';
          occupancyStatus.dataset.state = 'success';
          occupancyPanel.setAttribute('aria-busy', 'false');
        } catch { failure(); }
      }).withFailureHandler(failure).getParkingSpotOccupancy();
    } catch { failure(); }
  });
}
closeOccupancy();

const operationHeadingElement = document.getElementById('parking-operation-heading');
const editHelpElement = document.getElementById('parking-edit-help');
const cancelEditElement = document.getElementById('cancel-parking-edit');
if (!(operationHeadingElement instanceof HTMLElement) || !(editHelpElement instanceof HTMLElement) ||
    !(cancelEditElement instanceof HTMLButtonElement)) throw new Error('Edit interface elements are missing');
const operationHeading: HTMLElement = operationHeadingElement;
const editHelp: HTMLElement = editHelpElement;
const cancelEditButton: HTMLButtonElement = cancelEditElement;
const saveEditElement = document.getElementById('save-parking-edit');
if (!(saveEditElement instanceof HTMLButtonElement)) throw new Error('Save edit button is missing');
const saveEditButton: HTMLButtonElement = saveEditElement;
let saveRequest = 0;

function updateModeControls(): void {
  plateKeyboard.refresh();
  const registration = mode === 'registration';
  const editing = operation.kind === 'edit';
  if (plateLocation !== mode) {
    (registration ? registrationPlateSlot : journalPlateSlot).append(plateControls);
    plateLocation = mode;
  }
  if (registration) closeOccupancy();
  updateDirectoryAppearance(select);
  updateDirectoryAppearance(spotSelect);
  operationHeading.hidden = !registration || !editing;
  operationHeading.textContent = editing ? 'Редагування паркування' : 'Реєстрація паркування';
  editHelp.hidden = !registration || !editing;
  cancelEditButton.hidden = !registration || !editing;
  cancelEditButton.disabled = submitting;
  saveEditButton.hidden = !registration || !editing;
  saveEditButton.disabled = !registration || !editing || submitting;
  journalSection.hidden = registration;
  suggestionsStatus.hidden = !registration || suggestionsSuppressed || editing;
  for (const field of REGISTRATION_SUGGESTION_FIELDS) {
    const list = suggestionLists[field];
    list.hidden = !registration || suggestionsSuppressed || editing ||
      (field === 'Plate' ? selectedPlate !== null : selectedPlate === null || list.children.length === 0);
  }
  employeeControls.hidden = !registration || editing;
  spotControls.hidden = !registration;
  fullNameControls.hidden = !registration;
  fullNameInput.disabled = submitting;
  tipsControls.hidden = !registration;
  tipsInput.disabled = submitting;
  updateRoomAppearance();
  extraControls.hidden = !registration;
  Object.values(extraInputs).forEach(input => { input.disabled = submitting; });
  registerButton.hidden = !registration || editing;
  parkingStatus.hidden = !registration;
  replacementCheck.hidden = !registration || editing || !spotOutcomePending;
  select.required = registration && !editing;
  plateInput.required = registration;
  registerButton.disabled = !registration || editing || select.disabled || submitting || selectionPending || spotOutcomePending;
  searchModeButton.setAttribute('aria-pressed', String(!registration));
  registrationModeButton.setAttribute('aria-pressed', String(registration));
  // Keep an already submitted registration in its visible mode until it completes.
  searchModeButton.disabled = submitting;
  registrationModeButton.disabled = submitting;
}
updateModeControls();

function finishParkingRequest(): void {
  submitting = false;
  registerButton.disabled = false;
  registerButton.setAttribute('aria-busy', 'false');
  select.disabled = false;
  spotSelect.disabled = availableSpots.length === 0;
  plateInput.disabled = false;
  replacementPanel.hidden = true;
  updateModeControls();
}

function parkingError(message: string): void {
  parkingStatus.textContent = message;
  parkingStatus.dataset.state = 'error';
}

function parkingFailure(error: unknown): void {
  finishParkingRequest();
  // Surface only messages authored by the controller; hide GAS infrastructure errors.
  const allowed = [
    'Чайові мають бути невід’ємним числовим значенням.',
    'Введіть номер автомобіля.', 'Оберіть працівника.',
    'ПІБ має бути текстовим рядком.',
    'Додаткові поля реєстрації мають бути текстовими рядками.',
    'Введіть не більше трьох слів: прізвище, ім’я, по батькові.',
    'Оберіть коректне паркомісце зі списку.', 'Вибране паркомісце не знайдено. Оновіть список.',
    'Вибраного працівника не знайдено. Оновіть список.',
    'Вибраний працівник неактивний. Оберіть іншого.',
    'Реєстрація зайнята іншим запитом. Спробуйте ще раз.',
    'У таблиці відсутній аркуш Parkings.',
    'У першому рядку Parkings відсутні заголовки.',
    'Заголовки Parkings не повинні дублюватися.',
    'Конфлікт ідентифікатора запису. Повторіть реєстрацію.'
  ];
  const message = typeof error === 'object' && error !== null && 'message' in error &&
    typeof error.message === 'string' ? error.message.replace(/^Error: /, '') : '';
  const missingHeader = /^У Parkings відсутній обов’язковий стовпець: (Id|Plate|CheckIn|CreatedBy|IsShared|SpotId|LastName|FirstName|MiddleName|Brand|Model|Room|Phones|Notes|StatedDuration|Tips)\.$/;
  parkingError(allowed.includes(message) || missingHeader.test(message) ? message :
    'Не вдалося підтвердити реєстрацію. Перевірте журнал перед повторною спробою.');
}

function isParkingResult(value: unknown): value is CreateParkingResult {
  return typeof value === 'object' && value !== null &&
    'Id' in value && typeof value.Id === 'string' && value.Id.length > 0 &&
    'Plate' in value && typeof value.Plate === 'string' && value.Plate.trim().length > 0 &&
    'CheckIn' in value && typeof value.CheckIn === 'string' && Number.isFinite(Date.parse(value.CheckIn));
}

function parkingCreated(response: unknown): void {
  if (!isParkingResult(response)) { parkingFailure(null); return; }
  suggestionsSuppressed = false;
  finishParkingRequest();
  plateInput.value = '';
  selectedPlate = null;
  spotSelect.value = '';
  updateDirectoryAppearance(spotSelect);
  fullNameInput.value = '';
  tipsInput.value = '';
  Object.values(extraInputs).forEach(input => { input.value = ''; });
  updateRoomAppearance();
  parkingStatus.textContent = 'Автомобіль ' + response.Plate + ' зареєстровано. ID: ' + response.Id +
    '. Час: ' + new Date(response.CheckIn).toLocaleString('uk-UA');
  parkingStatus.dataset.state = 'success';
  plateInput.focus();
  clearSuggestions();
  closeOccupancy();
  loadJournal(true);

}

function protectedRegistrationFailure(error: unknown): void {
  const message = typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string' ? error.message.replace(/^Error: /, '') : '';
  spotOutcomePending = !/^\[SPOT_(CONFLICT|VALIDATION)\]/.test(message);
  finishParkingRequest();
  if (!spotOutcomePending) pendingSpotRegistration = null;
  parkingError(/^\[SPOT_(CONFLICT|VALIDATION|ROLLED_BACK|UNCERTAIN)\]/.test(message) ? message :
    'Не вдалося підтвердити реєстрацію. Операція могла виконатися. Натисніть «Перевірити результат» перед повторним записом.');
}

function sendProtectedRegistration(): void {
  const pending = pendingSpotRegistration;
  if (!pending || !submitting) return;
  replacementPanel.hidden = true;
  const attempt = createAttempt;
  const current = (): boolean => attempt === createAttempt && submitting;
  const failure = (error: unknown): void => { if (current()) protectedRegistrationFailure(error); };
  parkingStatus.textContent = 'Реєструємо автомобіль…';
  try {
    google.script.run.withSuccessHandler(response => {
      if (!current()) return;
      const closed = typeof response === 'object' && response !== null && 'Closed' in response ? response.Closed : null;
      if (!isParkingResult(response) || response.Id !== pending.registrationId || !Array.isArray(closed) ||
          closed.length !== pending.previousId.length || !pending.previousId.every(id => closed.filter((item: { Id?: unknown; CheckOut?: unknown }) =>
            item && item.Id === id && typeof item.CheckOut === 'string' && Number.isFinite(Date.parse(item.CheckOut))).length === 1)) { failure(null); return; }
      spotOutcomePending = false;
      pendingSpotRegistration = null;
      ++createAttempt;
      parkingCreated(response);
    }).withFailureHandler(failure).registerParkingOnSpot(pending.payload, pending.previousId, pending.registrationId);
  } catch (error: unknown) { failure(error); }
}

replacementCancel.addEventListener('click', () => {
  if (replacementPanel.hidden || !submitting) return;
  ++createAttempt;
  pendingSpotRegistration = null;
  finishParkingRequest();
  parkingStatus.textContent = 'Реєстрацію скасовано. Дані не змінено.';
  parkingStatus.dataset.state = 'idle';
});
replacementConfirm.addEventListener('click', () => {
  if (!replacementPanel.hidden && submitting) sendProtectedRegistration();
});
replacementCheck.addEventListener('click', () => {
  const pending = pendingSpotRegistration;
  if (!pending || !spotOutcomePending || replacementCheck.disabled) return;
  replacementCheck.disabled = true;
  const failure = (): void => {
    if (pendingSpotRegistration !== pending) return;
    replacementCheck.disabled = false;
    parkingError('Не вдалося перевірити результат. Перевірте журнал і попередній CheckOut перед повторним записом.');
  };
  try {
    google.script.run.withSuccessHandler(value => {
      replacementCheck.disabled = false;
      if (pendingSpotRegistration !== pending) return;
      const previous = typeof value === 'object' && value !== null && 'Previous' in value ? value.Previous : null;
      if (typeof value !== 'object' || value === null || !('NewFound' in value) || typeof value.NewFound !== 'boolean' ||
          !('NewId' in value) || typeof value.NewId !== 'string' || !('NewPlate' in value) || typeof value.NewPlate !== 'string' ||
          !('NewCheckIn' in value) || typeof value.NewCheckIn !== 'string' || !Array.isArray(previous) ||
          previous.length !== pending.previousId.length || !pending.previousId.every(id => previous.filter((item: { Id?: unknown; Found?: unknown; CheckOut?: unknown }) =>
            item && item.Id === id && typeof item.Found === 'boolean' && typeof item.CheckOut === 'string').length === 1)) { failure(); return; }
      if (value.NewFound && value.NewId === pending.registrationId && value.NewPlate && Number.isFinite(Date.parse(value.NewCheckIn)) &&
          previous.every((item: { Found: boolean; CheckOut: string }) => item.Found && Number.isFinite(Date.parse(item.CheckOut)))) {
        spotOutcomePending = false;
        pendingSpotRegistration = null;
        parkingCreated({ Id: value.NewId, Plate: value.NewPlate, CheckIn: value.NewCheckIn });
      } else if (!value.NewFound) {
        spotOutcomePending = false;
        pendingSpotRegistration = null;
        updateModeControls();
        parkingError(previous.some((item: { CheckOut: string }) => item.CheckOut !== '') ? 'Новий запис відсутній, але попередній автомобіль уже має CheckOut. Перевірте журнал; нову реєстрацію потрібно виконати окремо.' :
          'Новий запис відсутній. Перевірте попереднє паркування й за потреби повторіть реєстрацію вручну.');
      } else parkingError('Виявлено частковий або некоректний запис. Не повторюйте реєстрацію; перевірте новий запис і попередній CheckOut у журналі.');
    }).withFailureHandler(failure).getSpotRegistrationStatus(pending.registrationId, pending.previousId);
  } catch { failure(); }
});

parkingForm.addEventListener('submit', event => {
  event.preventDefault();
  if (mode !== 'registration' || operation.kind !== 'create' || submitting || spotOutcomePending || selectionPending || registerButton.disabled) return;
  const Plate = normalizePlate(plateInput.value);
  plateInput.value = Plate;
  if (!Plate) { parkingError('Введіть номер автомобіля.'); return; }
  if (!select.value || select.disabled || !Number.isSafeInteger(Number(select.value))) {
    parkingError('Оберіть працівника.'); return;
  }
  const SpotId = spotSelect.disabled || spotSelect.value === '' ? null : Number(spotSelect.value);
  if (SpotId !== null && !Number.isSafeInteger(SpotId)) {
    parkingError('Оберіть коректне паркомісце зі списку.'); return;
  }
  const Tips = tipsInput.value.trim() === '' ? null : Number(tipsInput.value);
  if (tipsInput.validity.badInput || (Tips !== null && (!Number.isFinite(Tips) || Tips < 0))) {
    parkingError('Чайові мають бути невід’ємним числовим значенням.'); return;
  }
  cancelEditLoad();
  cancelSelection();
  const fields = Object.fromEntries(PARKING_TEXT_FIELDS.map(field => [field, extraInputs[field].value])) as ParkingTextFields;
  const payload: CreateParkingPayload = { Plate, EmployeeId: Number(select.value), SpotId, FullName: fullNameInput.value, Tips, ...fields };
  submitting = true;
  registerButton.disabled = true;
  registerButton.setAttribute('aria-busy', 'true');
  select.disabled = true;
  plateInput.disabled = true;
  updateModeControls();
  parkingStatus.textContent = 'Реєструємо автомобіль…';
  parkingStatus.dataset.state = 'pending';
  const attempt = ++createAttempt;
  spotSelect.disabled = true;
  parkingStatus.textContent = 'Перевіряємо активні паркування…';
  const current = (): boolean => attempt === createAttempt && submitting;
  const failure = (error?: unknown): void => {
    if (!current()) return;
    finishParkingRequest();
    const message = typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string' ? error.message.replace(/^Error: /, '') : '';
    parkingError(message.startsWith('[SPOT_CONFLICT]') ? message : 'Не вдалося перевірити активні паркування. Дані не записувалися. Спробуйте ще раз.');
  };
  try {
    google.script.run.withSuccessHandler(response => {
      if (!current()) return;
      if (typeof response !== 'object' || response === null) { failure(); return; }
      const state = response as SpotRegistrationState;
      if (state.SpotId !== (SpotId ?? '') || typeof state.Name !== 'string' ||
          typeof state.RegistrationId !== 'string' || !state.RegistrationId || !Array.isArray(state.Active) ||
          !state.Active.every(item => item && typeof item === 'object' && typeof item.Id === 'string' && item.Id.trim() && typeof item.Plate === 'string' && item.Plate.trim())) { failure(); return; }
      if (state.Active.length > 2 || new Set(state.Active.map(item => item.Id)).size !== state.Active.length) { failure(); return; }
      pendingSpotRegistration = { payload, registrationId: state.RegistrationId, previousId: state.Active.map(item => item.Id) };
      if (state.Active.length === 0) sendProtectedRegistration();
      else {
        replacementMessage.textContent = 'Буде оформлено вибуття: ' + state.Active.map(item => (item.SpotName || state.Name || 'Без паркомісця') + ' — ' + item.Plate).join('; ') + '. Підтвердити завершення цих паркувань і нову реєстрацію?';
        replacementPanel.hidden = false;
        parkingStatus.textContent = 'Потрібне підтвердження завершення попередніх паркувань.';
        replacementCancel.focus();
      }
    }).withFailureHandler(failure).getSpotRegistrationState(SpotId, Plate);
  } catch { failure(); }
});

try {
  google.script.run.withSuccessHandler(showSpots).withFailureHandler(showSpotError).getParkingSpots();
} catch {
  showSpotError();
}

try {
  google.script.run
    .withSuccessHandler(showEmployees)
    .withFailureHandler(showEmployeeError)
    .getActiveEmployees();
} catch {
  showEmployeeError();
}

const refreshElement = document.getElementById('refresh-journal');
const journalStatusElement = document.getElementById('journal-status');
const journalCardsElement = document.getElementById('journal-cards');
if (!(refreshElement instanceof HTMLButtonElement) || !(journalStatusElement instanceof HTMLElement) ||
    !(journalCardsElement instanceof HTMLElement)) throw new Error('Journal interface elements are missing');
const refreshButton: HTMLButtonElement = refreshElement;
const checkInDateElement = document.getElementById('journal-checkin-date');
const clearDateElement = document.getElementById('clear-journal-date');
if (!(checkInDateElement instanceof HTMLInputElement) || !(clearDateElement instanceof HTMLButtonElement)) {
  throw new Error('Journal date filter elements are missing');
}
const checkInDateInput: HTMLInputElement = checkInDateElement;
const clearDateButton: HTMLButtonElement = clearDateElement;
const tipsTotalElement = document.getElementById('journal-tips-total');
if (!(tipsTotalElement instanceof HTMLElement)) throw new Error('Journal tips summary is missing');
const tipsTotal: HTMLElement = tipsTotalElement;
const journalStatus: HTMLElement = journalStatusElement;
const journalCards: HTMLElement = journalCardsElement;
const checkoutStatusElement = document.getElementById('checkout-status');
if (!(checkoutStatusElement instanceof HTMLElement)) throw new Error('Checkout status is missing');
const checkoutStatus: HTMLElement = checkoutStatusElement;
let checkoutPending: string | null = null;
let checkoutRequest = 0;
let checkoutButtons: HTMLButtonElement[] = [];
let journalFilter: ParkingStatusFilter = 'parked';
const filterButtons = {} as Record<ParkingStatusFilter, HTMLButtonElement>;
for (const value of ['parked', 'departed', 'all'] as const) {
  const button = document.getElementById('filter-' + value);
  if (!(button instanceof HTMLButtonElement)) throw new Error('Journal filter button is missing');
  filterButtons[value] = button;
  button.setAttribute('aria-pressed', String(value === journalFilter));
  button.addEventListener('click', () => {
    if (mode !== 'search' || journalFilter === value) return;
    journalFilter = value;
    for (const key of ['parked', 'departed', 'all'] as const) {
      filterButtons[key].setAttribute('aria-pressed', String(key === journalFilter));
    }
    loadJournal();
  });
}
let journalRequest = 0;
let journalView = 0;
let journalRecords: RecentParking[] = [];
let journalSnapshot = '';
let journalNextOffset = 0;
let journalHasMore = false;
let journalLoading = false;
let journalReloadNotice = '';
const moreElement = document.getElementById('journal-more');
if (!(moreElement instanceof HTMLButtonElement)) throw new Error('Journal pagination button missing');
const moreButton: HTMLButtonElement = moreElement;
moreButton.hidden = true;
moreButton.addEventListener('click', () => {
  if (mode === 'search' && journalHasMore && !journalLoading && !moreButton.disabled) loadJournal(false, true);
});
function invalidateJournalView(): void {
  ++journalRequest;
  ++journalView;
  journalHasMore = false;
  moreButton.hidden = true;
}
let elapsedDisplays: { node: HTMLElement; planned: HTMLElement; departure: HTMLElement; record: RecentParking }[] = [];
function updatePlannedDisplay(node: HTMLElement, record: RecentParking, now: number): void {
  const display = plannedDepartureDisplay(record.CheckIn, record.StatedDuration, record.CheckOut, now);
  node.textContent = display.text;
  node.classList.toggle('parking-card-overdue', display.overdue);
  if (display.dateTime) node.setAttribute('datetime', display.dateTime);
  else node.removeAttribute('datetime');
}
function updateElapsedDisplays(): void {
  if (mode !== 'search') return;
  const now = Date.now();
  for (const { node, planned, record } of elapsedDisplays) {
    if (record.CheckOut) continue;
    updatePlannedDisplay(planned, record, now);
    const elapsed = elapsedStay(record.CheckIn, record.CheckOut, now);
    node.textContent = elapsed.text;
    node.classList.toggle('stay-days', elapsed.days);
  }
}
setInterval(updateElapsedDisplays, 60000);
let searchTimer: ReturnType<typeof setTimeout> | undefined;

function journalResponseIssue(value: unknown, limit = 30): string | null {
  if (!Array.isArray(value)) return 'Очікується масив записів; отримано ' + (value === null ? 'null' : typeof value) + '.';
  if (value.length > limit) return 'Сервер перевищив ліміт записів: ' + limit + '.';
  for (let index = 0; index < value.length; index++) {
    const record: unknown = value[index];
    const prefix = 'Запис ' + (index + 1) + ': ';
    if (typeof record !== 'object' || record === null) return prefix + 'очікується об’єкт.';
    for (const field of ['Id', 'Plate', 'CreatedByName'] as const) {
      if (!(field in record)) return prefix + 'відсутнє поле ' + field + '.';
      const fieldValue: unknown = (record as Record<string, unknown>)[field];
      if (typeof fieldValue !== 'string' || !fieldValue.trim()) return prefix + 'поле ' + field + ' має бути непорожнім рядком.';
    }
    for (const field of ['Room', 'SpotName', 'StatedDuration', 'LastName', 'FirstName', 'MiddleName', 'Phones']) {
      if (typeof (record as Record<string, unknown>)[field] !== 'string') return prefix + 'поле ' + field + ' має бути рядком.';
    }
    // Older journal responses may omit vehicle fields; treat those as empty.
    for (const field of ['Brand', 'Model']) {
      const text = (record as Record<string, unknown>)[field];
      if (text != null && typeof text !== 'string') return prefix + 'поле ' + field + ' має бути рядком.';
    }
    for (const field of ['SpotId', 'Tips']) {
      if (!Object.prototype.hasOwnProperty.call(record, field)) return prefix + 'відсутнє поле ' + field + '.';
      const value = (record as Record<string, unknown>)[field];
      if (value !== '' && (typeof value !== 'number' || !Number.isFinite(value) ||
          (field === 'SpotId' ? !Number.isSafeInteger(value) : value < 0))) {
        return prefix + 'некоректне поле ' + field + '; отримано ' + typeof value +
          (typeof value === 'number' ? (Number.isSafeInteger(value) ? ' (ціле)' : ' (не ціле або нескінченне)') : '') + '.';
      }
    }
    for (const field of ['CheckIn', 'CheckOut'] as const) {
      if (!(field in record)) return prefix + 'відсутнє поле ' + field + '.';
      const fieldValue: unknown = (record as Record<string, unknown>)[field];
      if (field === 'CheckOut' && fieldValue === '') continue;
      if (typeof fieldValue !== 'string' || !Number.isFinite(Date.parse(fieldValue))) {
        return prefix + 'поле ' + field + ' має бути рядком дати' + (field === 'CheckOut' ? ' або порожнім рядком' : '') +
          '; отримано ' + (fieldValue === null ? 'null' : Object.prototype.toString.call(fieldValue)) + '.';
      }
    }
    if (!('CreatedBy' in record) || (typeof record.CreatedBy !== 'string' &&
        !(typeof record.CreatedBy === 'number' && Number.isFinite(record.CreatedBy)))) {
      return prefix + 'поле CreatedBy має бути рядком або числом.';
    }
  }
  return null;
}

function loadJournal(refreshRecent = false, appendPage = false): void {
  if (appendPage && (journalLoading || !journalHasMore || mode !== 'search')) return;
  if (!appendPage) {
    ++journalView;
    journalRecords = [];
    journalSnapshot = '';
    journalNextOffset = 0;
    journalHasMore = false;
    moreButton.hidden = true;
    checkoutButtons = [];
    elapsedDisplays = [];
  }
  const view = journalView;
  const offset = appendPage ? journalNextOffset : 0;
  const snapshot = appendPage ? journalSnapshot : undefined;
  cancelEditLoad();
  cancelSelection();
  if (searchTimer !== undefined) { clearTimeout(searchTimer); searchTimer = undefined; }
  const query = refreshRecent ? '' : normalizePlate(plateInput.value);
  const filter = journalFilter;
  const checkInDate = checkInDateInput.value;
  tipsTotal.hidden = true;
  tipsTotal.textContent = '';
  clearDateButton.hidden = checkInDate === '';
  checkInDateInput.title = checkInDate ? 'Дата прибуття: ' + checkInDate : 'Дата прибуття';
  const limit = 30;
  // Changing the query or registering supersedes all earlier responses.
  const request = ++journalRequest;
  ++suggestionsRequest;
  if (mode === 'registration' && !refreshRecent) {
    journalLoading = false;
    moreButton.hidden = true;
    journalCards.replaceChildren();
    refreshButton.disabled = false;
    refreshButton.setAttribute('aria-busy', 'false');
    journalCards.setAttribute('aria-busy', 'false');
    if (operation.kind === 'edit') clearSuggestions();
    else loadSuggestions(query);
    return;
  }
  journalLoading = true;
  moreButton.disabled = true;
  moreButton.setAttribute('aria-busy', 'true');
  refreshButton.disabled = true;
  refreshButton.setAttribute('aria-busy', 'true');
  journalCards.setAttribute('aria-busy', 'true');
  if (!appendPage) journalCards.replaceChildren();
  journalStatus.textContent = query ? 'Шукаємо паркування…' : 'Завантажуємо журнал…';
  journalStatus.dataset.state = 'pending';
  const finish = (): void => {
    journalLoading = false;
    moreButton.disabled = false;
    moreButton.setAttribute('aria-busy', 'false');
    refreshButton.disabled = false;
    refreshButton.setAttribute('aria-busy', 'false');
    journalCards.setAttribute('aria-busy', 'false');
  };
  const failure = (error: unknown, stage = 'JOURNAL_RPC'): void => {
    if (request !== journalRequest) return;
    tipsTotal.hidden = true;
    finish();
    const message = typeof error === 'object' && error !== null && 'message' in error &&
      typeof error.message === 'string' ? error.message.replace(/^Error: /, '') : '';
    if (appendPage && message.startsWith('[JOURNAL_CHANGED]')) {
      journalReloadNotice = 'Журнал змінився. Список завантажено заново. ';
      loadJournal();
      return;
    }
    // Only our own schema diagnostics are displayed; raw GAS infrastructure errors stay server-side.
    const safeServerMessage = /^(У таблиці відсутній аркуш Parkings\.|Заголовки Parkings не повинні дублюватися\.|У Parkings відсутній обов’язковий стовпець: (Id|Plate|CheckIn|CheckOut|CreatedBy|Room)\.|Некоректна дата (CheckIn|CheckOut) у рядку \d+ аркуша Parkings\.|Некоректні дані Parkings у рядку \d+\.)$/;
    const detail = stage === 'JOURNAL_RESPONSE' || safeServerMessage.test(message) ? message : '';
    console.error('[journal:client]', { stage, detail: detail || 'RPC/render failure; inspect GAS execution logs',
      errorType: error === null ? 'null' : typeof error });
    journalStatus.textContent = 'Не вдалося завантажити журнал паркувань. [' + stage + ']' +
      (detail ? ' ' + detail : ' Перегляньте журнал виконання ' + 'searchParkings' + ' у GAS.') +
      ' Натисніть «Оновити журнал», щоб спробувати ще раз.';
    journalStatus.dataset.state = 'error';
  };
  try {
    const runner = google.script.run.withSuccessHandler(response => {
      if (request !== journalRequest) return;
      let stage = 'JOURNAL_RESPONSE';
      try {
      let result: ParkingSearchResult | undefined;
      {
        if (typeof response !== 'object' || response === null ||
            !('records' in response) || !Array.isArray(response.records) ||
            !('totalCount' in response) || typeof response.totalCount !== 'number' ||
            !Number.isSafeInteger(response.totalCount) || response.totalCount < offset + response.records.length ||
            !('limit' in response) || response.limit !== limit ||
            !('hasMore' in response) || response.hasMore !== (response.totalCount > offset + response.records.length) ||
            response.records.length !== Math.min(Math.max(0, response.totalCount - offset), limit) ||
            !('offset' in response) || response.offset !== offset || !('snapshot' in response) || typeof response.snapshot !== 'string' || !response.snapshot ||
            (appendPage && response.snapshot !== snapshot)) {
          failure(new Error('Некоректний формат результатів пошуку.'), 'JOURNAL_RESPONSE'); return;
        }
        result = response as ParkingSearchResult;
      }
      const recordResponse: unknown = result ? result.records : response;
      console.info('[journal:success]', { isArray: Array.isArray(recordResponse),
        responseType: response === null ? 'null' : typeof response,
        count: Array.isArray(recordResponse) ? recordResponse.length : null });
      // Temporary diagnostic: key names only, before DTO validation.
      {
        const records = Array.isArray(recordResponse) ? recordResponse : [];
        console.log('[journal:keys]', Object.keys(records[0] ?? {}));
        const first: unknown = records[0];
        if (typeof first === 'object' && first !== null) {
          console.info('[journal:types]', { contract: 'journal-010a1', fields: Object.fromEntries(
            ['SpotId', 'Tips', 'Phones', 'StatedDuration', 'LastName', 'FirstName', 'MiddleName'].map(field => {
              const value = (first as Record<string, unknown>)[field];
              return [field, !Object.prototype.hasOwnProperty.call(first, field) ? 'missing' : value === null ? 'null' : typeof value];
            })) });
        }
      }
      const issue = journalResponseIssue(recordResponse, limit);
      if (issue !== null) { failure(new Error(issue), 'JOURNAL_RESPONSE'); return; }
      stage = 'JOURNAL_RENDER';
      const page = recordResponse as RecentParking[];
      const records = appendPage ? [...journalRecords, ...page] : page;
      if (new Set(records.map(record => record.Id)).size !== records.length) {
        failure(new Error('[JOURNAL_CHANGED] Повторення Id між порціями.'), appendPage ? 'JOURNAL_RPC' : 'JOURNAL_RESPONSE'); return;
      }
      checkoutButtons = [];
      const now = Date.now();
      const displays: typeof elapsedDisplays = [];
      const cards = records.map(record => {
        const element = (tag: string, className: string, text = ''): HTMLElement => {
          const node = document.createElement(tag);
          node.className = className;
          node.textContent = text;
          return node;
        };
        const card = element('article', 'parking-card');
        card.dataset.parkingId = record.Id;
        const category = roomCategory(record.Room);
        if (category) card.classList.toggle(category, true);
        const first = element('div', 'parking-card-row parking-card-first');
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'parking-card-edit';
        edit.setAttribute('aria-label', 'Редагувати паркування ' + record.Plate);
        edit.append(element('span', 'parking-card-plate', record.Plate), element('span', 'parking-card-spot', record.SpotId === '' ? '' : record.SpotName));
        if (record.Room.trim()) edit.append(element('span', 'parking-card-room', record.Room.trim()));
        edit.addEventListener('click', () => { if (view === journalView) openParkingForEdit(record.Id); });
        const tips = element('span', 'parking-card-tips', record.Tips === '' ? '' : String(record.Tips));
        const arrival = element('time', 'parking-card-time', formatUkraineTime(record.CheckIn));
        arrival.setAttribute('datetime', record.CheckIn);
        first.append(edit, tips, arrival);
        const vehicleRow = element('div', 'parking-card-row parking-card-vehicle-row');
        const vehicle = element('span', 'parking-card-vehicle', vehicleDescription(record.Brand, record.Model));
        const second = element('div', 'parking-card-row');
        const fullName = [record.LastName, record.FirstName, record.MiddleName].map(part => part.trim()).filter(Boolean).join(' ');
        const planned = element('time', 'parking-card-time');
        updatePlannedDisplay(planned, record, now);
        second.append(element('span', 'parking-card-name', fullName), planned);
        const third = element('div', 'parking-card-row');
        const departure = element('div', 'parking-card-departure');
        let checkOut: HTMLElement;
        if (record.CheckOut) {
          checkOut = element('time', 'parking-card-time', formatUkraineTime(record.CheckOut));
          checkOut.setAttribute('datetime', record.CheckOut);
        } else {
          const checkout = document.createElement('button');
          checkout.type = 'button';
          checkout.className = 'parking-card-checkout';
          checkout.textContent = 'Вибуття';
          checkout.disabled = checkoutPending !== null;
          checkoutButtons.push(checkout);
          checkout.addEventListener('click', () => {
            if (view === journalView) checkoutFromCard(record);
          });
          checkOut = checkout;
        }
        const duration = element('span', 'parking-card-duration');
        displays.push({ node: duration, planned, departure, record });
        const elapsed = elapsedStay(record.CheckIn, record.CheckOut, now);
        duration.textContent = elapsed.text;
        duration.classList.toggle('stay-days', elapsed.days);
        departure.append(checkOut);
        vehicleRow.append(vehicle, duration);
        third.append(element('span', 'parking-card-phones', record.Phones), departure);
        card.append(first, vehicleRow, second, third);
        return attachCardDeletion(card, () => {
          if (view === journalView && mode === 'search') deleteFromCard(record);
        });
      });
      elapsedDisplays = displays;
      journalRecords = records;
      journalSnapshot = result!.snapshot!;
      journalNextOffset = offset + page.length;
      journalHasMore = result!.hasMore;
      moreButton.hidden = !journalHasMore;
      journalCards.replaceChildren(...cards);
      finish();
      journalStatus.textContent = journalReloadNotice + (result && result.totalCount ?
        'Знайдено: ' + result.totalCount + '.' + (result.hasMore ?
          ' Показано: ' + records.length + '.' : '') :
        (query ? 'За цим номером записів не знайдено.' : 'Журнал за вибраним фільтром порожній.'));
      journalReloadNotice = '';
      journalStatus.dataset.state = 'success';
      if (checkInDate && filter === 'all') {
        const amount = result?.tipsTotal;
        const valid = typeof amount === 'string' && /^(0|[1-9]\d*)(\.\d+)?$/.test(amount);
        tipsTotal.textContent = valid ? 'Чайові: ' + amount.replace('.', ',') + ' грн' : 'Не вдалося отримати суму чайових.';
        tipsTotal.dataset.state = valid ? 'success' : 'error';
        tipsTotal.hidden = false;
      }
      } catch (error: unknown) {
        console.error('[journal:success-error]', error);
        failure(error, stage);
      }
    }).withFailureHandler(error => {
      console.error('[journal:rpc]', error);
      failure(error);
    });
    // Pass an explicit empty string: undefined RPC arguments may arrive as null in GAS.
    runner.searchParkings(query, filter, checkInDate, limit, offset, snapshot);
  } catch (error: unknown) {
    console.error('[journal:call]', error);
    failure(error);
  }
}

let deletePending = false;
let deleteDialog: HTMLDialogElement | null = null;
function deleteFromCard(record: RecentParking): void {
  if (deletePending || deleteDialog || checkoutPending !== null || submitting || mode !== 'search') return;
  const dialog = document.createElement('dialog');
  deleteDialog = dialog;
  dialog.className = 'parking-delete-dialog';
  dialog.setAttribute('aria-label', 'Підтвердження видалення паркування');
  const message = document.createElement('p');
  message.textContent = 'Остаточно видалити паркування автомобіля ' + record.Plate + '? Відновити запис буде неможливо.';
  const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Скасувати';
  const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Видалити';
  const close = (): void => { dialog.close(); dialog.remove(); deleteDialog = null; };
  cancel.addEventListener('click', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); if (!deletePending) close(); });
  remove.addEventListener('click', () => {
    if (deletePending) return;
    deletePending = true;
    cancel.disabled = true; remove.disabled = true;
    message.textContent = 'Видаляємо запис…';
    let settled = false;
    const finish = (): void => { deletePending = false; close(); };
    const failure = (error: unknown): void => {
      if (settled) return; settled = true;
      const text = error instanceof Error ? error.message : typeof error === 'object' && error !== null && 'message' in error ? String(error.message) : '';
      try {
        checkoutStatus.textContent = /\[DELETE_(BUSY|MISSING|DUPLICATE|CHANGED|READ)\]/.test(text) ? text.replace(/^Error: /, '') :
          'Не вдалося підтвердити видалення. Запис міг бути видалений. Оновіть журнал перед повторною спробою.';
        checkoutStatus.dataset.state = 'error';
      } finally { finish(); }
    };
    try {
      google.script.run.withSuccessHandler(response => {
        if (settled) return;
        if (typeof response !== 'object' || response === null || !('Id' in response) || response.Id !== record.Id ||
            !('Deleted' in response) || response.Deleted !== true) { failure(null); return; }
        settled = true;
        try {
          // Stop local timers and remove the confirmed record even if the subsequent read fails.
          elapsedDisplays = elapsedDisplays.filter(display => display.record.Id !== record.Id);
          journalRecords = journalRecords.filter(item => item.Id !== record.Id);
          document.querySelectorAll<HTMLElement>('[data-parking-id]').forEach(node => {
            if (node.dataset.parkingId === record.Id) (node.closest('.parking-swipe') ?? node).remove();
          });
          checkoutStatus.textContent = 'Паркування видалено.'; checkoutStatus.dataset.state = 'success';
          const view = occupancyView;
          closeOccupancy();
          if (mode === 'search') {
            if (view) occupancyButtons[view].click();
            loadJournal();
          }
        } catch {
          checkoutStatus.textContent = 'Паркування видалено, але дані не вдалося оновити. Натисніть «Оновити журнал».';
          checkoutStatus.dataset.state = 'error';
        } finally { finish(); }
      }).withFailureHandler(failure).deleteParking(record.Id);
    } catch (error: unknown) { failure(error); }
  });
  dialog.append(message, cancel, remove); document.body.append(dialog);
  dialog.showModal(); cancel.focus();
}

function checkoutFromCard(record: RecentParking): void {
  if (mode !== 'search' || deletePending || checkoutPending !== null || record.CheckOut) return;
  if (!confirm('Оформити вибуття автомобіля ' + record.Plate + '?')) return;
  console.info('[checkout:start]');
  checkoutPending = record.Id;
  const request = ++checkoutRequest;
  const current = (): boolean => request === checkoutRequest && checkoutPending === record.Id;
  const confirmedRefreshError = (): void => {
    checkoutStatus.textContent = 'Вибуття оформлено, але журнал не вдалося оновити. Натисніть «Оновити журнал».';
    checkoutStatus.dataset.state = 'error';
  };
  const finish = (confirmed = false): void => {
    // Release request state before any DOM work or journal reload can throw.
    checkoutPending = null;
    ++checkoutRequest;
    console.info('[checkout:finish]', { confirmed });
    try {
      // Refresh only the current search; never change mode, query or registration draft.
      if (mode === 'search') loadJournal();
    } catch {
      console.error('[checkout:journal-error]');
      refreshButton.disabled = false;
      refreshButton.setAttribute('aria-busy', 'false');
      journalCards.setAttribute('aria-busy', 'false');
      if (confirmed) confirmedRefreshError();
    }
  };
  const failure = (error: unknown): void => {
    if (!current()) return;
    try {
      const message = typeof error === 'object' && error !== null && 'message' in error &&
        typeof error.message === 'string' ? error.message.replace(/^Error: /, '') : '';
      const safe = ['Вибуття оформлено раніше.', 'Запис паркування не знайдено.',
        'Ідентифікатор паркування дублюється. Вибуття скасовано.',
        'Оформлення вибуття зайняте іншим запитом. Спробуйте ще раз.',
        'Запис паркування змінився. Оновіть журнал перед повторною спробою.',
        'Не вдалося підготувати оформлення вибуття. Спробуйте пізніше.',
        'Некоректний ідентифікатор паркування.'];
      checkoutStatus.textContent = safe.includes(message) ? message :
        'Не вдалося підтвердити вибуття. Операція могла виконатися. Оновіть журнал перед повторною спробою.';
      checkoutStatus.dataset.state = 'error';
    } finally { finish(); }
  };
  try {
    checkoutButtons.forEach(button => { button.disabled = true; });
    checkoutStatus.textContent = 'Оформлюємо вибуття…';
    checkoutStatus.dataset.state = 'pending';
    google.script.run.withSuccessHandler(response => {
      if (!current()) return;
      console.info('[checkout:response]');
      let confirmed = false;
      try {
        if (typeof response !== 'object' || response === null || !('Id' in response) || response.Id !== record.Id ||
            !('CheckOut' in response) || typeof response.CheckOut !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}T/.test(response.CheckOut) || !Number.isFinite(Date.parse(response.CheckOut))) {
          console.info('[checkout:dto]', { valid: false });
          failure(null); return;
        }
        confirmed = true;
        console.info('[checkout:dto]', { valid: true });
        // Stop the local timer immediately, even if the following journal read fails.
        for (const display of elapsedDisplays.filter(item => item.record.Id === record.Id)) {
          display.record.CheckOut = response.CheckOut;
          const time = document.createElement('time');
          time.className = 'parking-card-time';
          time.textContent = formatUkraineTime(response.CheckOut);
          time.setAttribute('datetime', response.CheckOut);
          display.departure.replaceChildren(time);
          const elapsed = elapsedStay(display.record.CheckIn, response.CheckOut);
          display.node.textContent = elapsed.text;
          display.node.classList.toggle('stay-days', elapsed.days);
          updatePlannedDisplay(display.planned, display.record, Date.now());
        }
        checkoutStatus.textContent = 'Вибуття оформлено.';
        checkoutStatus.dataset.state = 'success';
      } catch {
        if (confirmed) {
          console.error('[checkout:card-error]');
          confirmedRefreshError();
        } else {
          console.info('[checkout:dto]', { valid: false });
          failure(null);
        }
      } finally {
        if (current()) finish(confirmed);
      }
    }).withFailureHandler(failure).checkoutParking(record.Id);
  } catch (error: unknown) { failure(error); }
}

function clearSuggestions(message = ''): void {
  Object.values(suggestionLists).forEach(list => { list.replaceChildren(); list.hidden = true; list.setAttribute('aria-busy', 'false'); });
  suggestionsStatus.textContent = message;
  suggestionsStatus.dataset.state = 'idle';
}

function validSuggestions(value: unknown): value is RegistrationSuggestions {
  if (typeof value !== 'object' || value === null) return false;
  return REGISTRATION_SUGGESTION_FIELDS.every(field => {
    const items: unknown = (value as Record<string, unknown>)[field];
    return Array.isArray(items) && items.length <= 10 && items.every(item =>
      typeof item === 'object' && item !== null && typeof item.parkingId === 'string' && item.parkingId.trim() &&
      typeof item.label === 'string' && item.label.trim() && (field === 'SpotId' ?
        typeof item.value === 'number' && Number.isSafeInteger(item.value) : field === 'Tips' ?
        typeof item.value === 'number' && Number.isFinite(item.value) && item.value >= 0 :
        typeof item.value === 'string' && item.value.trim()));
  });
}

function loadSuggestions(query: string): void {
  if (suggestionsSuppressed || operation.kind === 'edit') return;
  const request = ++suggestionsRequest;
  const context = selectedPlate;
  clearSuggestions(query ? 'Завантажуємо історичні підказки…' : 'Введіть частину номера, щоб побачити історичні підказки.');
  if (!query) return;
  suggestionsStatus.dataset.state = 'pending';
  Object.values(suggestionLists).forEach(list => { list.setAttribute('aria-busy', 'true'); });
  const current = (): boolean => request === suggestionsRequest && mode === 'registration' && context === selectedPlate &&
    normalizePlate(plateInput.value) === query;
  const failure = (): void => {
    if (!current()) return;
    clearSuggestions('Не вдалося завантажити історичні підказки. Змініть номер або повторно відкрийте режим «Реєстрація».');
    suggestionsStatus.dataset.state = 'error';
  };
  try {
    google.script.run.withSuccessHandler(response => {
      if (!current()) return;
      if (!validSuggestions(response)) { failure(); return; }
      let total = 0;
      for (const field of REGISTRATION_SUGGESTION_FIELDS) {
        if (context === null ? field !== 'Plate' : field === 'Plate') continue;
        const list = suggestionLists[field];
        const items = response[field].map(suggestion => {
          const item = document.createElement('li');
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'registration-suggestion';
          button.textContent = suggestion.label;
          button.addEventListener('click', () => {
            if (current()) selectSuggestion(field, suggestion);
          });
          item.append(button);
          // Retain the stable record key and typed field identity for this option.
          item.dataset.parkingId = suggestion.parkingId;
          item.dataset.value = String(suggestion.value);
          item.dataset.field = field;
          return item;
        });
        total += items.length;
        list.hidden = items.length === 0;
        list.replaceChildren(...items);
        list.setAttribute('aria-busy', 'false');
      }
      suggestionsStatus.textContent = total ? 'Історичні значення з відповідних паркувань:' : 'Історичних підказок не знайдено.';
      suggestionsStatus.dataset.state = 'success';
    }).withFailureHandler(failure).getRegistrationSuggestions(query, context !== null);
  } catch { failure(); }
}

function cancelSelection(): void {
  ++selectionRequest;
  if (!selectionPending) return;
  selectionPending = false;
  parkingStatus.textContent = '';
  parkingStatus.dataset.state = 'idle';
  updateModeControls();
}

function isParkingPrefill(value: unknown): value is ParkingPrefill {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return ['Plate', 'LastName', 'FirstName', 'MiddleName', ...PARKING_TEXT_FIELDS]
    .every(field => typeof record[field] === 'string') && typeof record.Plate === 'string' &&
    record.Plate.trim().length > 0 && (record.SpotId === null ||
      (typeof record.SpotId === 'number' && Number.isSafeInteger(record.SpotId)));
}

function selectSuggestion(field: RegistrationSuggestionField, suggestion: RegistrationSuggestion): void {
  if (mode !== 'registration' || operation.kind !== 'create' || submitting || suggestionsSuppressed) return;
  if (field !== 'Plate') {
    if (selectedPlate === null || normalizePlate(plateInput.value) !== selectedPlate) return;
    if (field === 'SpotId') {
      if (spotsLoading || !availableSpots.some(spot => spot.Id === suggestion.value)) {
        parkingError('Попереднє паркомісце недоступне — виберіть місце зі списку.'); return;
      }
      spotSelect.value = String(suggestion.value);
      updateDirectoryAppearance(spotSelect);
    } else if (field === 'FullName') fullNameInput.value = String(suggestion.value);
    else if (field === 'Tips') tipsInput.value = String(suggestion.value);
    else extraInputs[field].value = String(suggestion.value);
    updateRoomAppearance();
    parkingStatus.textContent = 'Значення перенесено. Інші поля залишено без змін.';
    parkingStatus.dataset.state = 'success';
    return;
  }
  if (spotsLoading) { parkingError('Дочекайтеся завантаження довідника паркомісць і повторіть вибір.'); return; }
  const request = ++selectionRequest;
  selectionPending = true;
  updateModeControls();
  parkingStatus.textContent = 'Завантажуємо вибране паркування…';
  parkingStatus.dataset.state = 'pending';
  const current = (): boolean => request === selectionRequest && mode === 'registration' && !submitting;
  const failure = (error: unknown): void => {
    if (!current()) return;
    selectionPending = false;
    updateModeControls();
    const missing = typeof error === 'object' && error !== null && 'message' in error &&
      typeof error.message === 'string' && error.message.replace(/^Error: /, '') === 'Запис паркування не знайдено.';
    parkingError(missing ? 'Запис паркування не знайдено. Виберіть іншу підказку або змініть номер.' :
      'Не вдалося завантажити вибране паркування. Спробуйте вибрати підказку ще раз.');
  };
  try {
    google.script.run.withSuccessHandler(response => {
      if (!current()) return;
      if (!isParkingPrefill(response) || normalizePlate(response.Plate) !== normalizePlate(String(suggestion.value))) { failure(null); return; }
      selectionPending = false;
      // Invalidate both old detail handlers and any pending suggestion/journal response.
      ++selectionRequest;
      ++suggestionsRequest;
      invalidateJournalView();
      if (searchTimer !== undefined) { clearTimeout(searchTimer); searchTimer = undefined; }
      suggestionsSuppressed = false;
      selectedPlate = normalizePlate(response.Plate);
      plateInput.value = response.Plate;
      fullNameInput.value = [response.LastName, response.FirstName, response.MiddleName]
        .map(part => part.trim()).filter(Boolean).join(' ');
      const missingSpot = response.SpotId !== null && !availableSpots.some(spot => spot.Id === response.SpotId);
      spotSelect.value = response.SpotId !== null && !missingSpot ? String(response.SpotId) : '';
      updateDirectoryAppearance(spotSelect);
      for (const name of PARKING_TEXT_FIELDS) extraInputs[name].value = response[name];
      // Selecting a vehicle never copies historic Tips. An explicit Tips option changes only Tips.
      tipsInput.value = '';
      clearSuggestions();
      updateModeControls();
      parkingStatus.textContent = missingSpot ?
        'Дані перенесено. Попереднє паркомісце недоступне — виберіть місце або залиште порожнім.' :
        'Дані перенесено. Перевірте їх і натисніть «Зареєструвати».';
      parkingStatus.dataset.state = missingSpot ? 'error' : 'success';
      loadSuggestions(selectedPlate);
      plateInput.focus();
    }).withFailureHandler(failure).getParkingById(suggestion.parkingId);
  } catch (error: unknown) { failure(error); }
}

function cancelEditLoad(): void {
  ++editRequest;
  if (!editLoading) return;
  editLoading = false;
  journalStatus.textContent = '';
  journalStatus.dataset.state = 'idle';
}

function captureEditDraft(): EditDraft {
  return { Plate: plateInput.value, SpotId: spotSelect.value, Tips: tipsInput.value, FullName: fullNameInput.value,
    fields: Object.fromEntries(PARKING_TEXT_FIELDS.map(field => [field, extraInputs[field].value])) as ParkingTextFields };
}

function restoreEditDraft(draft: EditDraft): void {
  plateInput.value = draft.Plate;
  spotSelect.value = draft.SpotId;
  updateDirectoryAppearance(spotSelect);
  tipsInput.value = draft.Tips;
  fullNameInput.value = draft.FullName;
  for (const field of PARKING_TEXT_FIELDS) extraInputs[field].value = draft.fields[field];
}

function openParkingForEdit(id: string): void {
  if (mode !== 'search' || submitting || checkoutPending !== null) return;
  if (operation.kind === 'edit') {
    if (operation.id === id) { changeMode('registration'); return; }
    journalStatus.textContent = 'Уже відкрито інше паркування для редагування. Поверніться до форми та скасуйте редагування перед вибором іншого.';
    journalStatus.dataset.state = 'error';
    return;
  }
  if (spotsLoading) {
    journalStatus.textContent = 'Дочекайтеся завантаження довідника паркомісць і повторіть вибір.';
    journalStatus.dataset.state = 'error';
    return;
  }
  cancelSelection();
  const request = ++editRequest;
  editLoading = true;
  journalStatus.textContent = 'Завантажуємо паркування для редагування…';
  journalStatus.dataset.state = 'pending';
  const current = (): boolean => request === editRequest && mode === 'search' && operation.kind === 'create' && !submitting;
  const failure = (error: unknown): void => {
    if (!current()) return;
    editLoading = false;
    const missing = typeof error === 'object' && error !== null && 'message' in error &&
      typeof error.message === 'string' && error.message.replace(/^Error: /, '') === 'Запис паркування не знайдено.';
    journalStatus.textContent = missing ? 'Запис паркування не знайдено. Оновіть журнал.' :
      'Не вдалося відкрити паркування для редагування. Спробуйте ще раз.';
    journalStatus.dataset.state = 'error';
  };
  try {
    google.script.run.withSuccessHandler(response => {
      if (!current()) return;
      if (!isParkingPrefill(response) || !('Id' in response) || response.Id !== id || !('Tips' in response) ||
          !(response.Tips === null || (typeof response.Tips === 'number' && Number.isFinite(response.Tips) && response.Tips >= 0))) {
        failure(null); return;
      }
      const record = response as ParkingEditData;
      editLoading = false;
      ++editRequest;
      ++suggestionsRequest;
      invalidateJournalView();
      if (searchTimer !== undefined) { clearTimeout(searchTimer); searchTimer = undefined; }
      editSearchPlate = plateInput.value;
      selectedPlate = null;
      operation = { kind: 'edit', id: record.Id };
      editDraft = null;
      plateInput.value = record.Plate;
      fullNameInput.value = [record.LastName, record.FirstName, record.MiddleName].map(part => part.trim()).filter(Boolean).join(' ');
      tipsInput.value = record.Tips === null ? '' : String(record.Tips);
      const missingSpot = record.SpotId !== null && !availableSpots.some(spot => spot.Id === record.SpotId);
      if (missingSpot) {
        spotSelect.add(new Option('Паркомісце #' + record.SpotId + ' (відсутнє в довіднику)', String(record.SpotId)));
        spotSelect.disabled = false;
      }
      spotSelect.value = record.SpotId === null ? '' : String(record.SpotId);
      updateDirectoryAppearance(spotSelect);
      for (const field of PARKING_TEXT_FIELDS) extraInputs[field].value = record[field];
      mode = 'registration';
      suggestionsSuppressed = true;
      clearSuggestions();
      updateModeControls();
      parkingStatus.textContent = missingSpot ? 'Редагування паркування. Попереднє паркомісце відсутнє в довіднику.' :
        'Редагування паркування';
      parkingStatus.dataset.state = missingSpot ? 'error' : 'idle';
      plateInput.focus();
    }).withFailureHandler(failure).getParkingForEdit(id);
  } catch (error: unknown) { failure(error); }
}

function resetEditForm(): void {
  cancelEditLoad();
  cancelSelection();
  selectedPlate = null;
  operation = { kind: 'create' };
  editDraft = null;
  editSearchPlate = '';
  mode = 'registration';
  suggestionsSuppressed = false;
  plateInput.value = '';
  fullNameInput.value = '';
  tipsInput.value = '';
  spotSelect.replaceChildren(new Option('Паркомісце', ''));
  availableSpots.forEach(spot => spotSelect.add(new Option(spot.Name, String(spot.Id))));
  spotSelect.value = '';
  updateDirectoryAppearance(spotSelect);
  spotSelect.disabled = availableSpots.length === 0;
  Object.values(extraInputs).forEach(input => { input.value = ''; });
  updateModeControls();
}

cancelEditButton.addEventListener('click', () => {
  if (operation.kind !== 'edit' || submitting) return;
  resetEditForm();
  parkingStatus.textContent = 'Редагування скасовано. Можна створити нову реєстрацію.';
  parkingStatus.dataset.state = 'idle';
  loadJournal();
});

// Saving is explicit: an ordinary form submit cannot turn an edit into a creation.
saveEditButton.addEventListener('click', () => {
  if (mode !== 'registration' || operation.kind !== 'edit' || submitting) return;
  const Id = operation.id;
  const Plate = normalizePlate(plateInput.value);
  plateInput.value = Plate;
  if (!Plate) { parkingError('Введіть номер автомобіля.'); return; }
  const SpotId = spotSelect.value === '' ? null : Number(spotSelect.value);
  if (SpotId !== null && (!Number.isSafeInteger(SpotId) || !availableSpots.some(spot => spot.Id === SpotId))) {
    parkingError('Вибране паркомісце не знайдено. Виберіть місце зі списку або залиште порожнім.'); return;
  }
  const Tips = tipsInput.value.trim() === '' ? null : Number(tipsInput.value);
  if (tipsInput.validity.badInput || (Tips !== null && (!Number.isFinite(Tips) || Tips < 0))) {
    parkingError('Чайові мають бути невід’ємним числовим значенням.'); return;
  }
  const FullName = fullNameInput.value.trim();
  if (FullName && FullName.split(/\s+/u).length > 3) {
    parkingError('Введіть не більше трьох слів: прізвище, ім’я, по батькові.'); return;
  }
  const fields = Object.fromEntries(PARKING_TEXT_FIELDS.map(field => [field, extraInputs[field].value])) as ParkingTextFields;
  if (!Object.values(fields).every(value => typeof value === 'string')) {
    parkingError('Додаткові поля мають бути текстовими рядками.'); return;
  }
  const payload: UpdateParkingPayload = { Id, Plate, SpotId, Tips, FullName, ...fields };
  cancelEditLoad();
  cancelSelection();
  invalidateJournalView();
  ++suggestionsRequest;
  if (searchTimer !== undefined) { clearTimeout(searchTimer); searchTimer = undefined; }
  const request = ++saveRequest;
  const spotWasDisabled = spotSelect.disabled;
  submitting = true;
  plateInput.disabled = true;
  spotSelect.disabled = true;
  saveEditButton.setAttribute('aria-busy', 'true');
  updateModeControls();
  parkingStatus.textContent = 'Зберігаємо зміни…';
  parkingStatus.dataset.state = 'pending';
  const current = (): boolean => request === saveRequest && submitting && operation.kind === 'edit' && operation.id === Id;
  const finish = (): void => {
    ++saveRequest;
    submitting = false;
    plateInput.disabled = false;
    spotSelect.disabled = spotWasDisabled;
    saveEditButton.setAttribute('aria-busy', 'false');
    updateModeControls();
  };
  const failure = (error: unknown): void => {
    if (!current()) return;
    finish();
    const message = typeof error === 'object' && error !== null && 'message' in error &&
      typeof error.message === 'string' ? error.message.replace(/^Error: /, '') : '';
    const safeMessages = [
      'Введіть номер автомобіля.', 'Чайові мають бути невід’ємним числовим значенням.',
      'Введіть не більше трьох слів: прізвище, ім’я, по батькові.',
      'Оберіть коректне паркомісце зі списку.', 'Вибране паркомісце не знайдено. Оновіть список.',
      'Некоректний ідентифікатор паркування.', 'Запис паркування не знайдено.',
      'Ідентифікатор паркування дублюється. Оновлення скасовано.',
      'Оновлення зайняте іншим запитом. Спробуйте ще раз.',
      'Не вдалося підготувати оновлення паркування. Спробуйте пізніше.',
      'Не вдалося завершити оновлення. Частину полів могло бути змінено. Перевірте запис перед повторною спробою.'
    ];
    parkingError(safeMessages.includes(message) ? message :
      'Не вдалося підтвердити збереження. Зміни могли зберегтися. Перевірте запис у журналі перед повторною спробою.');
  };
  try {
    google.script.run.withSuccessHandler(response => {
      if (!current()) return;
      if (typeof response !== 'object' || response === null || !('Id' in response) || response.Id !== Id ||
          !('Updated' in response) || response.Updated !== true || !('Plate' in response) ||
          typeof response.Plate !== 'string' || !response.Plate.trim()) {
        failure(null); return;
      }
      finish();
      resetEditForm();
      clearSuggestions();
      parkingStatus.textContent = 'Зміни паркування збережено.';
      parkingStatus.dataset.state = 'success';
      plateInput.focus();
      loadJournal(true);
    }).withFailureHandler(failure).updateParking(payload);
  } catch (error: unknown) { failure(error); }
});

for (const input of [fullNameInput, tipsInput, spotSelect, select, ...Object.values(extraInputs)]) {
  const changed = (): void => { cancelEditLoad(); cancelSelection(); updateRoomAppearance(); updateDirectoryAppearance(select); updateDirectoryAppearance(spotSelect); };
  input.addEventListener('input', changed);
  input.addEventListener('change', changed);
}

plateInput.addEventListener('input', () => {
  if (mode === 'search') tipsTotal.hidden = true;
  selectedPlate = null;
  cancelEditLoad();
  cancelSelection();
  suggestionsSuppressed = operation.kind === 'edit';
  updateModeControls();
  if (searchTimer !== undefined) { clearTimeout(searchTimer); searchTimer = undefined; }
  // Invalidate immediately, including the 300 ms before the next RPC starts.
  invalidateJournalView();
  ++suggestionsRequest;
  if (mode === 'registration') {
    if (operation.kind === 'edit') { clearSuggestions(); return; }
    const query = normalizePlate(plateInput.value);
    clearSuggestions(query ? 'Очікуємо завершення введення…' : 'Введіть частину номера, щоб побачити історичні підказки.');
    if (query) {
      suggestionsStatus.dataset.state = 'pending';
      searchTimer = setTimeout(() => { searchTimer = undefined; loadJournal(); }, 300);
    }
    return;
  }
  clearSuggestions();
  if (!normalizePlate(plateInput.value)) { loadJournal(); return; }
  journalCards.replaceChildren();
  journalCards.setAttribute('aria-busy', 'true');
  journalStatus.textContent = 'Очікуємо завершення введення…';
  journalStatus.dataset.state = 'pending';
  refreshButton.disabled = false;
  refreshButton.setAttribute('aria-busy', 'false');
  searchTimer = setTimeout(() => { searchTimer = undefined; loadJournal(); }, 300);
});

function changeMode(next: ParkingMode): void {
  if (submitting || mode === next) return;
  plateKeyboard.close();
  cancelEditLoad();
  cancelSelection();
  if (operation.kind === 'edit' && mode === 'registration' && next === 'search') {
    editDraft = captureEditDraft();
    plateInput.value = editSearchPlate;
  } else if (operation.kind === 'edit' && mode === 'search' && next === 'registration') {
    editSearchPlate = plateInput.value;
    if (editDraft) restoreEditDraft(editDraft);
  }
  mode = next;
  if (selectedPlate !== normalizePlate(plateInput.value)) selectedPlate = null;
  suggestionsSuppressed = operation.kind === 'edit';
  updateModeControls();
  // Preserve input/selection and supersede outstanding responses and debounce timers.
  loadJournal();
}
searchModeButton.addEventListener('click', () => changeMode('search'));
registrationModeButton.addEventListener('click', () => changeMode('registration'));

checkInDateInput.addEventListener('change', () => { if (mode === 'search') loadJournal(); });
clearDateButton.addEventListener('click', () => {
  checkInDateInput.value = '';
  if (mode === 'search') loadJournal();
});
refreshButton.addEventListener('click', () => { if (!refreshButton.disabled) loadJournal(); });
loadJournal();
