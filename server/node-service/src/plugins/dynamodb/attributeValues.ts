/**
 * Between the plain JSON of a query and DynamoDB's attribute values.
 *
 * Writing: an array is a list and an object a map. A set, a binary or a number that JavaScript cannot hold is written as a
 * typed value: an object with the one member `SS`, `NS`, `BS`, `B` or `N`. Reading: a binary is base64 text, and a number
 * that would change in JavaScript is the text of its digits.
 *
 * Not covered: a number already rounded before the plugin got it, as a literal in the query's parameters is; and the
 * round trip of a set, which is read as a plain array and would be written back as a list.
 */
//@ts-ignore
import { AttributeValue as attr } from "dynamodb-data-types";
import _ from "lodash";
import { bytesToBase64, decodeBase64Strict } from "../../common/base64";
import { InvalidBase64Error, InvalidTypedValueError } from "../../common/error";
import { isDecimalText, toJsonSafeDecimal } from "../../common/jsonSafeNumbers";

export const ELEMENTS_MUST_BE_TEXT = "every element must be text";
export const ELEMENTS_MUST_BE_NUMBERS = "every element must be a number";
export const MUST_BE_A_NUMBER = "it must be a number written as text";

type Attribute = Record<string, any>;

const isTextArray = (value: unknown[]): value is string[] => value.every((element) => typeof element === "string");

function bytesAt(text: string, path: string): Buffer {
  try {
    return decodeBase64Strict(text, path);
  } catch (e) {
    throw e instanceof InvalidBase64Error ? new InvalidTypedValueError(path, e.reason) : e;
  }
}

function textElements(value: unknown[], path: string): string[] {
  if (!isTextArray(value)) {
    throw new InvalidTypedValueError(path, ELEMENTS_MUST_BE_TEXT);
  }
  return value;
}

/** The typed values: the JSON type each one holds, and what is sent for it. */
const TYPED_VALUES: Record<string, { holds: (value: unknown) => boolean; toAttribute: (value: any, path: string) => Attribute }> = {
  SS: { holds: Array.isArray, toAttribute: (value, path) => ({ SS: textElements(value, path) }) },
  NS: {
    holds: Array.isArray,
    toAttribute: (value: unknown[], path) => ({
      NS: value.map((element) => {
        const isNumber = typeof element === "number" ? Number.isFinite(element) : typeof element === "string" && isDecimalText(element);
        if (!isNumber) {
          throw new InvalidTypedValueError(path, ELEMENTS_MUST_BE_NUMBERS);
        }
        return String(element);
      }),
    }),
  },
  BS: { holds: Array.isArray, toAttribute: (value, path) => ({ BS: textElements(value, path).map((text) => bytesAt(text, path)) }) },
  B: { holds: _.isString, toAttribute: (value, path) => ({ B: bytesAt(value, path) }) },
  N: {
    holds: _.isString,
    toAttribute: (value: string, path) => {
      if (!isDecimalText(value)) {
        throw new InvalidTypedValueError(path, MUST_BE_A_NUMBER);
      }
      return { N: value };
    },
  },
};

/** The type and content of an object that is a typed value; `undefined` for any other object, which is a map. */
function typedValueOf(value: object): [string, unknown] | undefined {
  const entries = Object.entries(value);
  if (entries.length !== 1) {
    return undefined;
  }
  const [type, content] = entries[0];
  return Object.prototype.hasOwnProperty.call(TYPED_VALUES, type) && TYPED_VALUES[type].holds(content) ? [type, content] : undefined;
}

function toAttributeValue(value: unknown, path: string): Attribute | undefined {
  if (Array.isArray(value)) {
    return { L: value.map((element, index) => toAttributeValue(element, `${path}[${index}]`)).filter(Boolean) };
  }
  if (value !== null && typeof value === "object") {
    const typed = typedValueOf(value);
    return typed ? TYPED_VALUES[typed[0]].toAttribute(typed[1], path) : { M: toAttributeMap(value as Attribute, path) };
  }
  return attr.wrap1(value);
}

/** The attribute types a key member can be written in: a member holding one of them as text is already an attribute value. */
const KEY_ATTRIBUTE_TYPES = ["S", "N", "B"];

function isTypedKeyMember(value: unknown): boolean {
  if (!_.isPlainObject(value)) {
    return false;
  }
  const entries = Object.entries(value as object);
  return entries.length === 1 && KEY_ATTRIBUTE_TYPES.includes(entries[0][0]) && _.isString(entries[0][1]);
}

/**
 * A start key written plainly (`{ "id": 1 }`), typed (`{ "id": { "N": "1" } }`, the form `LastEvaluatedKey` answers) or both:
 * a member that is already a typed `S`, `N` or `B` value is kept as given, every other member is converted like an item's.
 */
export function toKeyAttributeMap(key: Record<string, unknown>, path = "ExclusiveStartKey"): Record<string, any> {
  return _.mapValues(key, (member, name) => (isTypedKeyMember(member) ? member : toAttributeMap({ [name]: member }, path)[name]));
}

export function toAttributeMap(item: Record<string, unknown>, path = ""): Record<string, any> {
  const result: Record<string, any> = {};
  for (const [name, value] of Object.entries(item)) {
    const attribute = toAttributeValue(value, path ? `${path}.${name}` : name);
    if (attribute !== undefined) {
      result[name] = attribute;
    }
  }
  return result;
}

function fromAttributeValue(attribute: Attribute): unknown {
  const [type, ...others] = Object.keys(attribute);
  const value = others.length ? undefined : attribute[type];
  switch (others.length ? undefined : type) {
    case "N":
      return toJsonSafeDecimal(value);
    case "NS":
      return value.map(toJsonSafeDecimal);
    case "B":
      return bytesToBase64(value);
    case "BS":
      return value.map(bytesToBase64);
    case "L":
      return value.map(fromAttributeValue);
    case "M":
      return fromAttributeMap(value);
    default:
      // text, string sets, booleans and null; refuses what is no attribute value
      return attr.unwrap1(attribute);
  }
}

export function fromAttributeMap(item: Record<string, any>): Record<string, unknown> {
  return _.mapValues(_.omitBy(item, _.isNil), fromAttributeValue);
}

/** `value` with `replace` applied wherever it answers, looking into plain objects and arrays only. */
function replaceDeep(value: unknown, replace: (candidate: unknown) => unknown): unknown {
  const replaced = replace(value);
  if (replaced !== undefined) {
    return replaced;
  }
  if (Array.isArray(value)) {
    return value.map((element) => replaceDeep(element, replace));
  }
  return _.isPlainObject(value) ? _.mapValues(value as object, (member) => replaceDeep(member, replace)) : value;
}

/**
 * The binaries of the parameters that are sent as given (`ExpressionAttributeValues` and the like) as bytes: the SDK
 * would otherwise encode their base64 text a second time. Used after the items are converted, when an object whose one
 * member `B` is text can only be a typed binary.
 */
export function typedBinariesToBytes<T>(request: T): T {
  return replaceDeep(request, (candidate) => {
    const typed = _.isPlainObject(candidate) ? typedValueOf(candidate as object) : undefined;
    const isBinary = typed && (typed[0] === "B" || (typed[0] === "BS" && isTextArray(typed[1] as unknown[])));
    return isBinary ? TYPED_VALUES[typed[0]].toAttribute(typed[1], typed[0]) : undefined;
  }) as T;
}

/** The byte arrays left in an answer, as base64 text. */
export function binariesToBase64<T>(answer: T): T {
  return replaceDeep(answer, (candidate) => (candidate instanceof Uint8Array ? bytesToBase64(candidate) : undefined)) as T;
}
