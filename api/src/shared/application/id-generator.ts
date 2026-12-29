export interface IdGenerator {
  /** Un identificador que crece con el tiempo, para que el índice de la base se llene en orden. */
  next(): string;
}
