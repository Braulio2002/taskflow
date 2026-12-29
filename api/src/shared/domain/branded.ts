declare const brand: unique symbol;

/** Un valor con nombre propio: un `UserId` no se puede pasar donde va un `SessionId`, aunque los dos sean texto. */
export type Branded<Value, Name extends string> = Value & { readonly [brand]: Name };
