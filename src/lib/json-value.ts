export type JsonValue = null | boolean | number | string | Array<JsonValue> | JsonObject;
export interface JsonObject {
  [key: string]: JsonValue;
}
