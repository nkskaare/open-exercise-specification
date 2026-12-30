// The shape of valid files. The JSON Schemas in schemas/ decide; keep these in step with them.

export interface Vocabulary {
  dimensions: Record<string, {
    adds_up: boolean;
    /** Accepted input units. stored = value * factor + offset. The first is the stored one. */
    units?: Record<string, { factor: number; offset?: number }>;
    /** Whether negative values are allowed. Default false. */
    signed?: boolean;
    /** What each whole number means, from 1. No other values are allowed. */
    steps?: string[];
    /** False when values are names, not numbers. Default true. */
    numeric?: boolean;
  }>;
  body_parts: Record<string, string[]>;
}

export type Effort = 1 | 2 | 3 | 4 | 5;
export type Side = "left" | "right" | "both";
export type Direction = "higher" | "lower" | "neutral";

export interface FieldObject {
  dimension: string;
  /** Required for level. */
  scale?: string;
  /** Required for label. */
  values?: string[];
  show_as?: string;
}
export type Field = string | FieldObject;

export interface Scale {
  description?: string;
  /** Easiest to hardest. */
  levels: string[];
  roughly?: { scale: string; map: Record<string, [string, string]> };
}

export interface Exercise {
  description?: string;
  link?: string;
  say?: { words?: string[]; in?: string[] };
  family?: string;
  /** Estimated share of body weight lifted, above 0 and up to 1. */
  bodyweight?: number;
  fields: Record<string, Field>;
  trains?: { primary: string[]; secondary?: string[] };
}

export interface Pack {
  pack: string;
  version: string;
  description?: string;
  scales?: Record<string, Scale>;
  exercises?: Record<string, Exercise>;
}

/** A number, a label, a level of the default scale, or a level of a stated scale. */
export type Value = number | string | { scale: string; level: string };

/** Field values by name. Two are reserved: `side` holds a Side, and `rest` the seconds of rest after the set. */
export type PerformedSet = Record<string, Value>;

export interface ExerciseEntry {
  exercise: string;
  heard?: string;
  tags?: string[];
  /** 1 active rest, 2 easy, 3 medium, 4 hard, 5 max. */
  effort?: Effort;
  notes?: string;
  sets: PerformedSet[];
}
export interface GroupEntry { group: Entry[] }
export type Entry = ExerciseEntry | GroupEntry;

export interface Sensor {
  dimension: string;
  source?: string;
  file?: string;
  average?: number;
  max?: number;
}

export interface Session {
  id: string;
  /** Date and time with a UTC offset, or only a date. */
  start: string;
  /** Seconds. */
  duration?: number;
  sport?: string;
  place?: string;
  /** 1 active rest, 2 easy, 3 medium, 4 hard, 5 max. */
  effort?: Effort;
  notes?: string;
  sensors?: Sensor[];
  entries?: Entry[];
}

export interface Measurement { at: string; dimension: string; value: number; source?: string }

export interface Log {
  version: string;
  packs?: string[];
  aliases?: Record<string, string>;
  measurements?: Measurement[];
  sessions?: Session[];
}

export interface Metric {
  exercise: string;
  weights: Record<string, number | Direction>;
  better?: Direction;
}

export interface Analytics {
  version: string;
  points?: Record<string, Record<string, number>>;
  metrics?: Record<string, Metric>;
  same_exercise?: string[][];
}
