export const accountsTexts = {
  signIn: {
    title: 'Ingresa a tu cuenta',
    submit: 'Ingresar',
    submitting: 'Ingresando',
    question: '¿No tienes cuenta?',
    otherPage: 'Crear una cuenta',
  },
  register: {
    title: 'Crea tu cuenta',
    submit: 'Crear cuenta',
    submitting: 'Creando tu cuenta',
    question: '¿Ya tienes cuenta?',
    otherPage: 'Ingresar',
  },
  fields: {
    name: 'Nombre',
    email: 'Correo',
    password: 'Contraseña',
    passwordHint: 'Usa 12 caracteres o más.',
  },
  fieldProblems: {
    NAME_REQUIRED: 'Escribe tu nombre.',
    NAME_TOO_LONG: 'Usa 80 caracteres o menos.',
    NAME_HAS_INVALID_CHARACTERS: 'El nombre tiene caracteres que no se pueden guardar. Escríbelo de nuevo.',
    EMAIL_INVALID: 'Escribe el correo completo, como nombre@empresa.com.',
    PASSWORD_REQUIRED: 'Escribe tu contraseña.',
    PASSWORD_TOO_LONG: 'Usa 128 caracteres o menos.',
    PASSWORD_TOO_COMMON: 'Esa contraseña es muy conocida. Prueba con una frase que solo tú sepas.',
  },
  passwordTooShort: (missing: number) =>
    missing === 1 ? 'Le falta 1 carácter: usa 12 o más.' : `Le faltan ${missing} caracteres: usa 12 o más.`,
  unknownFieldProblem: 'Revisa lo que escribiste aquí.',
  notices: {
    expired: 'Tu sesión venció. Ingresa otra vez para seguir donde estabas.',
    invalidCredentials: 'El correo o la contraseña no coinciden. Revísalos y vuelve a intentar.',
    emailAlreadyRegistered: 'No se pudo crear la cuenta con esos datos. Si ya tienes una, ingresa.',
    tooManyAttempts: (minutes: number) =>
      `Hubo demasiados intentos. Vuelve a probar en ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}.`,
    canTryAgain: 'Ya puedes volver a probar.',
  },
  cityAlt: 'Bloques de distinta altura, uno por cada tarea',
  cityCaption: 'Cada bloque es una tarea. Mientras más alto, más tiempo tomó.',
  accountOf: 'Cuenta de',
  signOut: 'Cerrar sesión',
  signingOut: 'Cerrando sesión',
} as const;
