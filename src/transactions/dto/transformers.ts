import type { TransformFnParams } from 'class-transformer';

/** Trims surrounding whitespace without altering non-string values. */
export const trimString = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;
