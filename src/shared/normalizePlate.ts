/** Shared by registration and future searches; does not validate plate formats. */
export function normalizePlate(plate: string): string {
  const equivalents: Record<string, string> = {
    'А': 'A', 'В': 'B', 'Е': 'E', 'І': 'I', 'К': 'K', 'М': 'M',
    'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X'
  };
  return plate.replace(/\s+/gu, '').toUpperCase()
    .replace(/[АВЕІКМНОРСТХ]/gu, letter => equivalents[letter]);
}
