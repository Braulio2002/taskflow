type JsonValue = string | number | boolean | null | JsonObject | readonly JsonValue[];
export interface JsonObject {
  readonly [key: string]: JsonValue;
}

/** Un hecho que ya pasó y que el worker necesita saber. Su forma está en `contracts/events`. */
export interface NewEvent {
  readonly type: string;
  readonly taskId: string | null;
  readonly data: JsonObject;
  readonly occurredAt: Date;
}

export interface EventRecorder {
  /**
   * Le da el número siguiente de la persona y lo guarda en la misma transacción que el cambio (ADR 0002 y 0003).
   * Devuelve ese número.
   */
  record(event: NewEvent): Promise<number>;
}
