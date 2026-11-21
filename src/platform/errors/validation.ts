import { ValidationError, ValidationPipe } from '@nestjs/common';
import { CoreError } from './core-error';

interface FieldProblem {
  field: string;
  problems: string[];
}

/** Flattens nested class-validator errors into `field.path: problems`. */
export function fieldProblems(errors: ValidationError[], parent = ''): FieldProblem[] {
  return errors.flatMap((e) => {
    const field = parent ? `${parent}.${e.property}` : e.property;
    const own = e.constraints ? [{ field, problems: Object.values(e.constraints) }] : [];
    return [...own, ...fieldProblems(e.children ?? [], field)];
  });
}

/** Global validation: unknown fields are rejected, and every failure is validation_failed. */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors) =>
      new CoreError('validation_failed', undefined, { fields: fieldProblems(errors) }),
  });
}
