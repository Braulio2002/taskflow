/**
 * Con 12 caracteres o más, lo que la gente repite son patrones: una palabra conocida con números al final, la misma
 * palabra dos veces, el teclado en orden o una tecla sostenida. Por eso se buscan patrones y no una lista enorme.
 */
const COMMON_WORDS = [
  'password',
  // Es passw0rd: antes de comparar se quitan los números, y con ellos su cero.
  'passwrd',
  'contrasena',
  'clave',
  'qwerty',
  'qwertyuiop',
  'asdfgh',
  'asdfghjkl',
  'zxcvbn',
  'zxcvbnm',
  'admin',
  'administrador',
  'administrator',
  'usuario',
  'user',
  'root',
  'login',
  'welcome',
  'bienvenido',
  'bienvenida',
  'letmein',
  'secret',
  'secreto',
  'master',
  'dragon',
  'monkey',
  'football',
  'futbol',
  'baseball',
  'princess',
  'princesa',
  'sunshine',
  'iloveyou',
  'tequiero',
  'teamo',
  'teamomucho',
  'superman',
  'batman',
  'pokemon',
  'naruto',
  'peru',
  'lima',
  'alianza',
  'alianzalima',
  'universitario',
  'cristal',
  'barcelona',
  'realmadrid',
  'america',
  'taskflow',
  'abc',
  'abcdef',
  'test',
  'prueba',
  'changeme',
  'default',
  'trustno',
];

const SEQUENCES = [
  '01234567890123456789',
  'abcdefghijklmnopqrstuvwxyz',
  'qwertyuiopasdfghjklzxcvbnm',
  '1qaz2wsx3edc4rfv5tgb6yhn7ujm',
];

const MIN_DISTINCT_CHARACTERS = 5;

const reversed = (text: string): string => Array.from(text).reverse().join('');

/** «passwordpassword» → «password»: la pieza más corta que, repetida, forma todo el texto. */
function repeatedUnit(text: string): string {
  return text.slice(0, `${text}${text}`.indexOf(text, 1));
}

function isSequence(text: string): boolean {
  return SEQUENCES.some((sequence) => sequence.includes(text) || reversed(sequence).includes(text));
}

/** Sin tildes, sin mayúsculas y sin los números y símbolos que se agregan para completar el largo. */
function onlyLetters(text: string): string {
  return text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

export function isCommonPassword(password: string): boolean {
  const lowered = password.toLowerCase();
  if (new Set(lowered).size < MIN_DISTINCT_CHARACTERS || isSequence(repeatedUnit(lowered))) return true;

  const letters = repeatedUnit(onlyLetters(password));
  // Con letras de otro alfabeto o solo con números y símbolos no hay una palabra que buscar.
  return letters !== '' && (COMMON_WORDS.includes(letters) || (letters.length > 3 && isSequence(letters)));
}
